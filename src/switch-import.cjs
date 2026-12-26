const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  CapsuleFormatError,
  MAX_FILE_BYTES,
  parseAtomBytes,
  validateCapsule,
} = require("./capsule-format.cjs");
const { sanitizeExportUrl } = require("./export-security.cjs");

const MAX_PREVIEW_ITEMS = 20000;

function decodeHtml(value) {
  return String(value).replace(
    /&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi,
    (all, entity) => {
      const lower = entity.toLowerCase();
      const named = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" };
      if (lower in named) return named[lower];
      const codePoint = lower.startsWith("#x")
        ? Number.parseInt(lower.slice(2), 16)
        : Number.parseInt(lower.slice(1), 10);
      return Number.isInteger(codePoint) &&
        codePoint >= 0 &&
        codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : all;
    },
  );
}

function textFromHtml(value) {
  return decodeHtml(
    String(value)
      .replace(/<[^>]*>/g, "")
      .trim(),
  );
}

function lineAt(source, index) {
  return source.slice(0, index).split(/\r\n|\r|\n/).length;
}

function decodeUtf8(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new CapsuleFormatError("INVALID_INPUT", "Файл должен быть в UTF-8");
  }
}

function safeTitle(value, fallback, maxLength = 500) {
  const title =
    typeof value === "string" && value.trim() ? value.trim() : fallback;
  if (title.length > maxLength)
    throw new CapsuleFormatError(
      "LIMIT_EXCEEDED",
      "Название длиннее допустимого",
    );
  return title;
}

function finishItems(items, exclusions, extra = {}) {
  const firstByUrl = new Map();
  let duplicateCount = 0;
  let queryRemovedCount = 0;
  let fragmentRemovedCount = 0;
  const prepared = items.slice(0, MAX_PREVIEW_ITEMS).map((item, index) => {
    const duplicateOf = item.url ? firstByUrl.get(item.url) || null : null;
    if (item.url && !duplicateOf) firstByUrl.set(item.url, item.id);
    if (duplicateOf) duplicateCount += 1;
    if (item.queryRemoved) queryRemovedCount += 1;
    if (item.fragmentRemoved) fragmentRemovedCount += 1;
    return {
      ...item,
      ...(item.type === "bookmark" && item.order === undefined
        ? { order: index }
        : {}),
      duplicateOf,
      defaultSelected: !duplicateOf && !item.overLimit,
    };
  });
  const groups = new Set();
  for (const item of prepared) {
    if (item.type === "tab" && item.group) groups.add("tab:" + item.group);
    if (item.type === "bookmark" && item.folderPath?.length)
      for (let depth = 1; depth <= item.folderPath.length; depth += 1)
        groups.add("folder:" + item.folderPath.slice(0, depth).join("/"));
  }
  const links = prepared.filter((item) => item.url).length;
  return {
    items: prepared,
    exclusions,
    summary: {
      ...extra.summary,
      items: prepared.length,
      links,
      groups: groups.size,
      duplicates: duplicateCount,
      excluded: exclusions.length + Math.max(0, items.length - prepared.length),
      queryRemoved: queryRemovedCount + (extra.summary?.queryRemoved || 0),
      fragmentRemoved:
        fragmentRemovedCount + (extra.summary?.fragmentRemoved || 0),
    },
    limitsExceeded: extra.limitsExceeded || [],
    capsule: extra.capsule || null,
    format: extra.format || "url-list",
    defaultName:
      typeof extra.defaultName === "string" && extra.defaultName.trim()
        ? extra.defaultName.trim().slice(0, 40)
        : "Импортированное пространство",
  };
}

function urlItem(
  rawUrl,
  {
    title,
    type = "bookmark",
    line,
    folderPath = [],
    group,
    pinned = false,
  } = {},
) {
  const sanitized = sanitizeExportUrl(rawUrl);
  if (
    !Array.isArray(folderPath) ||
    folderPath.length > 20 ||
    folderPath.some(
      (folder) =>
        typeof folder !== "string" || !folder.trim() || folder.length > 120,
    )
  )
    throw new CapsuleFormatError(
      "LIMIT_EXCEEDED",
      "Путь папки закладок превышает лимит",
    );
  return {
    id: randomUUID(),
    type,
    title: safeTitle(title, new URL(sanitized.url).hostname),
    url: sanitized.url,
    ...(line ? { line } : {}),
    ...(folderPath.length ? { folderPath } : {}),
    ...(group ? { group } : {}),
    ...(pinned ? { pinned: true } : {}),
    queryRemoved: sanitized.queryRemoved,
    fragmentRemoved: sanitized.fragmentRemoved,
  };
}

function parseUrlList(source, { defaultName } = {}) {
  if (typeof source !== "string")
    throw new CapsuleFormatError(
      "INVALID_INPUT",
      "Ожидается текстовый список URL",
    );
  const items = [];
  const exclusions = [];
  const lines = source.split(/\r\n|\r|\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index].trim();
    if (!raw) continue;
    if (items.length >= MAX_PREVIEW_ITEMS) {
      exclusions.push({
        line: index + 1,
        kind: "url",
        reason: "Превышен лимит preview",
      });
      continue;
    }
    try {
      const item = urlItem(raw, { line: index + 1 });
      item.title = new URL(item.url).hostname;
      items.push(item);
    } catch (error) {
      exclusions.push({
        line: index + 1,
        kind: "url",
        reason:
          error instanceof CapsuleFormatError && error.code === "LIMIT_EXCEEDED"
            ? error.message
            : "Разрешены только доступные HTTP(S) URL без учётных данных",
      });
    }
  }
  return finishItems(items, exclusions, { format: "url-list", defaultName });
}

function parseBookmarkHtml(source, { defaultName } = {}) {
  if (typeof source !== "string")
    throw new CapsuleFormatError(
      "INVALID_INPUT",
      "Ожидается HTML-файл закладок",
    );
  const safeSource = source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const tokenPattern =
    /<\/?dl\b[^>]*>|<h3\b[^>]*>[\s\S]*?<\/h3\s*>|<a\b[^>]*>[\s\S]*?<\/a\s*>/gi;
  const items = [];
  const exclusions = [];
  const folders = [];
  let pendingFolder = null;
  for (const match of safeSource.matchAll(tokenPattern)) {
    const token = match[0];
    if (/^<\/dl\b/i.test(token)) {
      if (folders.length) folders.pop();
      pendingFolder = null;
      continue;
    }
    if (/^<dl\b/i.test(token)) {
      if (pendingFolder) folders.push(pendingFolder);
      pendingFolder = null;
      continue;
    }
    if (/^<h3\b/i.test(token)) {
      pendingFolder = textFromHtml(
        token.replace(/^<h3\b[^>]*>/i, "").replace(/<\/h3\s*>$/i, ""),
      );
      if (!pendingFolder) pendingFolder = null;
      continue;
    }
    const href = token.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const line = lineAt(safeSource, match.index);
    if (!href) {
      exclusions.push({
        line,
        kind: "bookmark",
        reason: "В ссылке отсутствует адрес",
      });
      continue;
    }
    try {
      if (folders.length > 20)
        throw new CapsuleFormatError(
          "LIMIT_EXCEEDED",
          "Вложенность папок больше 20",
        );
      const item = urlItem(decodeHtml(href[1] || href[2] || href[3] || ""), {
        line,
        folderPath: folders.slice(),
        title: textFromHtml(
          token.replace(/^<a\b[^>]*>/i, "").replace(/<\/a\s*>$/i, ""),
        ),
      });
      if (items.length >= MAX_PREVIEW_ITEMS) {
        exclusions.push({
          line,
          kind: "bookmark",
          reason: "Превышен лимит preview",
        });
        continue;
      }
      items.push(item);
    } catch (error) {
      exclusions.push({
        line,
        kind: "bookmark",
        reason:
          error instanceof CapsuleFormatError && error.code === "LIMIT_EXCEEDED"
            ? error.message
            : "Адрес исключён политикой безопасности",
      });
    }
  }
  return finishItems(items, exclusions, {
    format: "bookmark-html",
    defaultName,
  });
}

function addContentItem(items, exclusions, type, value, options = {}) {
  if (items.length >= MAX_PREVIEW_ITEMS) {
    exclusions.push({ kind: type, reason: "Превышен лимит preview" });
    return;
  }
  const item = { id: randomUUID(), type, ...value };
  if (options.overLimit) {
    item.overLimit = true;
    item.limitMessage = options.overLimit;
  }
  items.push(item);
}

function legacyPreview(converted, defaultName) {
  const items = [];
  const exclusions = [...converted.exclusions];
  const limitsExceeded = [...converted.limitsExceeded];
  const groups = new Map(
    converted.capsule.workspace.groups.map((group) => [group.id, group.name]),
  );

  for (const tab of converted.candidates.tabs) {
    addContentItem(
      items,
      exclusions,
      "tab",
      {
        title: tab.title,
        url: tab.url,
        group: tab.groupName || groups.get(tab.groupId) || "",
        pinned: tab.pinned,
        order: tab.order,
        queryRemoved: tab.queryRemoved,
        fragmentRemoved: tab.fragmentRemoved,
      },
      {
        overLimit:
          tab.titleLength > 500 ? "Название вкладки больше 500 символов" : null,
      },
    );
  }
  for (const bookmark of converted.candidates.bookmarks)
    addContentItem(
      items,
      exclusions,
      "bookmark",
      {
        title: bookmark.title,
        url: bookmark.url,
        folderPath: bookmark.folderPath,
        order: bookmark.order,
        queryRemoved: bookmark.queryRemoved,
        fragmentRemoved: bookmark.fragmentRemoved,
      },
      {
        overLimit:
          bookmark.titleLength > 500
            ? "Название закладки больше 500 символов"
            : null,
      },
    );
  for (const shortcut of converted.candidates.shortcuts)
    addContentItem(
      items,
      exclusions,
      "shortcut",
      {
        title: shortcut.title,
        url: shortcut.url,
        queryRemoved: shortcut.queryRemoved,
        fragmentRemoved: shortcut.fragmentRemoved,
      },
      {
        overLimit:
          shortcut.titleLength > 40
            ? "Название быстрой ссылки больше 40 символов"
            : null,
      },
    );
  for (const note of converted.candidates.notes)
    addContentItem(
      items,
      exclusions,
      "note",
      { text: note.text },
      {
        overLimit:
          note.text.length > 200000 ? "Заметка больше 200 000 символов" : null,
      },
    );
  for (const task of converted.candidates.tasks)
    addContentItem(items, exclusions, "task", task, {
      overLimit:
        task.text.length > 2000 ? "Задача больше 2 000 символов" : null,
    });
  for (const document of converted.candidates.knowledge)
    addContentItem(items, exclusions, "knowledge", document, {
      overLimit:
        document.text.length > 50000 ? "Документ больше 50 000 символов" : null,
    });
  const itemCounts = {};
  for (const item of items)
    itemCounts[item.type] = (itemCounts[item.type] || 0) + 1;
  for (const [type, count, limit] of [
    ["tab", itemCounts.tab || 0, 1000],
    ["bookmark", itemCounts.bookmark || 0, 1000],
    ["shortcut", itemCounts.shortcut || 0, 40],
    ["note", itemCounts.note || 0, 200],
    ["task", itemCounts.task || 0, 1000],
    ["knowledge", itemCounts.knowledge || 0, 100],
  ])
    if (count > limit) limitsExceeded.push({ kind: type, count, limit });
  for (const [type, values, limit] of [
    ["tabTitle", converted.candidates.tabs, 500],
    ["bookmarkTitle", converted.candidates.bookmarks, 500],
    ["shortcutTitle", converted.candidates.shortcuts, 40],
  ]) {
    const count = values.filter((item) => item.titleLength > limit).length;
    if (count) limitsExceeded.push({ kind: type, count, limit });
  }
  return finishItems(items, exclusions, {
    format: "workspace-v1",
    defaultName: safeTitle(
      converted.capsule.workspace.name,
      defaultName || "Импортированное пространство",
      40,
    ),
    limitsExceeded,
  });
}

function sanitizeCapsule(capsule, defaultName) {
  const next = structuredClone(capsule);
  const exclusions = [];
  const items = [];
  const removedEvidence = new Set();
  const originalEvidence = new Map(
    next.lens.evidence.map((evidence) => [evidence.id, evidence]),
  );
  let evidenceQueryRemoved = 0;
  let evidenceFragmentRemoved = 0;
  const groups = new Map(
    next.workspace.groups.map((group) => [group.id, group.name]),
  );
  const keepUrls = (collection, kind, mapItem) => {
    const kept = [];
    for (let index = 0; index < collection.length; index += 1) {
      const item = collection[index];
      try {
        const sanitized = sanitizeExportUrl(item.url);
        const safe = { ...item, url: sanitized.url };
        kept.push(safe);
        items.push({
          id: randomUUID(),
          type: kind,
          ...mapItem(safe),
          ...(kind === "shortcut" && safe.title.length > 40
            ? {
                overLimit: true,
                limitMessage: "Название быстрой ссылки больше 40 символов",
              }
            : {}),
          queryRemoved: sanitized.queryRemoved,
          fragmentRemoved: sanitized.fragmentRemoved,
          capsuleItemId: item.id,
        });
      } catch {
        exclusions.push({
          kind,
          index,
          reason: "Адрес исключён политикой безопасности",
        });
      }
    }
    return kept;
  };
  next.workspace.tabs = keepUrls(next.workspace.tabs, "tab", (tab) => ({
    title: tab.title,
    url: tab.url,
    group: groups.get(tab.groupId) || "",
    pinned: tab.pinned,
    order: tab.order,
  }));
  next.workspace.bookmarks = keepUrls(
    next.workspace.bookmarks,
    "bookmark",
    (item) => ({
      title: item.title,
      url: item.url,
      folderPath: item.folderPath,
      order: item.order,
    }),
  );
  next.workspace.shortcuts = keepUrls(
    next.workspace.shortcuts,
    "shortcut",
    (item) => ({
      title: item.title,
      url: item.url,
    }),
  );
  const usedGroups = new Set(
    next.workspace.tabs.map((item) => item.groupId).filter(Boolean),
  );
  next.workspace.groups = next.workspace.groups.filter((group) =>
    usedGroups.has(group.id),
  );

  for (const document of next.workspace.knowledge) {
    if (document.source) {
      try {
        document.source = sanitizeExportUrl(document.source).url;
      } catch {
        delete document.source;
        exclusions.push({
          kind: "knowledgeSource",
          reason: "Источник исключён политикой безопасности",
        });
      }
    }
    items.push({
      id: randomUUID(),
      type: "knowledge",
      capsuleItemId: document.id,
      ...document,
    });
  }
  if (next.description || next.nextStep)
    items.push({
      id: randomUUID(),
      type: "capsuleDetails",
      capsuleItemId: next.id,
      title: "Описание и следующий шаг",
      description: next.description || "",
      nextStep: next.nextStep || "",
    });
  for (const evidence of next.lens.evidence) {
    try {
      const sanitized = sanitizeExportUrl(evidence.url);
      evidence.url = sanitized.url;
      if (sanitized.queryRemoved) evidenceQueryRemoved += 1;
      if (sanitized.fragmentRemoved) evidenceFragmentRemoved += 1;
    } catch {
      removedEvidence.add(evidence.id);
      exclusions.push({
        kind: "evidence",
        reason: "Источник исключён политикой безопасности",
      });
    }
  }
  next.lens.evidence = next.lens.evidence.filter(
    (evidence) => !removedEvidence.has(evidence.id),
  );
  for (const evidence of next.lens.evidence) {
    let previous = evidence.previousEvidenceId;
    while (previous && removedEvidence.has(previous))
      previous = originalEvidence.get(previous)?.previousEvidenceId || null;
    evidence.previousEvidenceId = previous;
  }
  for (const table of next.lens.tables) {
    for (const row of table.rows)
      for (const cell of Object.values(row.cells)) {
        cell.evidenceIds = cell.evidenceIds.filter(
          (id) => !removedEvidence.has(id),
        );
        if (removedEvidence.has(cell.selectedEvidenceId))
          cell.selectedEvidenceId = null;
      }
    items.push({
      id: randomUUID(),
      type: "lensTable",
      capsuleItemId: table.id,
      tableId: table.id,
      title: table.name,
      evidenceCount: next.lens.evidence.filter(
        (evidence) => evidence.tableId === table.id,
      ).length,
    });
  }
  next.workspace.tabs.forEach((item) =>
    items.push({
      id: randomUUID(),
      type: "tab",
      capsuleItemId: item.id,
      title: item.title,
      url: item.url,
      group: groups.get(item.groupId) || "",
      pinned: item.pinned,
      order: item.order,
    }),
  );
  next.workspace.bookmarks.forEach((item) =>
    items.push({
      id: randomUUID(),
      type: "bookmark",
      capsuleItemId: item.id,
      title: item.title,
      url: item.url,
      folderPath: item.folderPath,
      order: item.order,
    }),
  );
  next.workspace.shortcuts.forEach((item) =>
    items.push({
      id: randomUUID(),
      type: "shortcut",
      capsuleItemId: item.id,
      title: item.title,
      url: item.url,
    }),
  );
  next.workspace.notes.forEach((item) =>
    items.push({
      id: randomUUID(),
      type: "note",
      capsuleItemId: item.id,
      ...item,
    }),
  );
  next.workspace.tasks.forEach((item) =>
    items.push({
      id: randomUUID(),
      type: "task",
      capsuleItemId: item.id,
      ...item,
    }),
  );
  validateCapsule(next);
  return finishItems(items, exclusions, {
    format: "capsule-v2",
    defaultName: safeTitle(
      capsule.title.slice(0, 40),
      defaultName || "Импортированная Capsule",
      40,
    ),
    capsule: next,
    summary: {
      lensTables: next.lens.tables.length,
      evidence: next.lens.evidence.length,
      queryRemoved: evidenceQueryRemoved,
      fragmentRemoved: evidenceFragmentRemoved,
    },
  });
}

function buildSelectedCapsule(preview, selectedIds, name) {
  if (
    preview?.format !== "capsule-v2" ||
    !preview.capsule ||
    !Array.isArray(selectedIds) ||
    selectedIds.some((id) => typeof id !== "string")
  )
    throw new CapsuleFormatError("INVALID_INPUT", "Некорректный выбор Capsule");
  const selected = new Set(selectedIds);
  if (selected.size !== selectedIds.length)
    throw new CapsuleFormatError(
      "INVALID_INPUT",
      "Элемент выбран несколько раз",
    );
  const known = new Set(preview.items.map((item) => item.id));
  if ([...selected].some((id) => !known.has(id)))
    throw new CapsuleFormatError("CONFLICT", "Предпросмотр импорта устарел");
  const selectedItems = preview.items.filter((item) => selected.has(item.id));
  const chosen = (type) => selectedItems.filter((item) => item.type === type);
  const capsule = structuredClone(preview.capsule);
  const originalIds = (type) =>
    new Set(chosen(type).map((item) => item.capsuleItemId));
  capsule.workspace.tabs = capsule.workspace.tabs.filter((item) =>
    originalIds("tab").has(item.id),
  );
  capsule.workspace.bookmarks = capsule.workspace.bookmarks.filter((item) =>
    originalIds("bookmark").has(item.id),
  );
  capsule.workspace.shortcuts = capsule.workspace.shortcuts.filter((item) =>
    originalIds("shortcut").has(item.id),
  );
  capsule.workspace.notes = capsule.workspace.notes.filter((item) =>
    originalIds("note").has(item.id),
  );
  capsule.workspace.tasks = capsule.workspace.tasks.filter((item) =>
    originalIds("task").has(item.id),
  );
  capsule.workspace.knowledge = capsule.workspace.knowledge.filter((item) =>
    originalIds("knowledge").has(item.id),
  );
  if (!chosen("capsuleDetails").length) {
    capsule.description = "";
    capsule.nextStep = "";
  }
  const tableIds = originalIds("lensTable");
  capsule.lens.tables = capsule.lens.tables.filter((table) =>
    tableIds.has(table.id),
  );
  capsule.lens.evidence = capsule.lens.evidence.filter((evidence) =>
    tableIds.has(evidence.tableId),
  );
  const evidenceIds = new Set(
    capsule.lens.evidence.map((evidence) => evidence.id),
  );
  for (const table of capsule.lens.tables)
    for (const row of table.rows)
      for (const cell of Object.values(row.cells)) {
        cell.evidenceIds = cell.evidenceIds.filter((id) => evidenceIds.has(id));
        if (
          cell.selectedEvidenceId &&
          !evidenceIds.has(cell.selectedEvidenceId)
        )
          cell.selectedEvidenceId = null;
      }
  const groupIds = new Set(
    capsule.workspace.tabs.map((tab) => tab.groupId).filter(Boolean),
  );
  capsule.workspace.groups = capsule.workspace.groups.filter((group) =>
    groupIds.has(group.id),
  );
  capsule.id = randomUUID();
  capsule.workspace.id = randomUUID();
  capsule.title = safeTitle(name, capsule.title, 120);
  capsule.workspace.name = safeTitle(name, capsule.workspace.name, 40);
  for (const table of capsule.lens.tables)
    table.workspaceId = capsule.workspace.id;
  validateCapsule(capsule);
  return capsule;
}

function readImportFile(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, "r");
    const stat = fs.fstatSync(fd);
    if (!stat.isFile())
      throw new CapsuleFormatError("INVALID_INPUT", "Выберите обычный файл");
    if (stat.size > MAX_FILE_BYTES)
      throw new CapsuleFormatError("LIMIT_EXCEEDED", "Файл больше 10 MiB");
    const bytes = Buffer.allocUnsafe(MAX_FILE_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (count === 0) break;
      length += count;
    }
    if (length > MAX_FILE_BYTES)
      throw new CapsuleFormatError("LIMIT_EXCEEDED", "Файл больше 10 MiB");
    const content = bytes.subarray(0, length);
    const name = path.basename(filePath, path.extname(filePath));
    const extension = path.extname(filePath).toLowerCase();
    if ([".html", ".htm"].includes(extension)) {
      const source = decodeUtf8(content);
      if (!/<(?:!doctype\b|html\b|meta\b|title\b|dl\b|h3\b|a\b)/i.test(source))
        throw new CapsuleFormatError(
          "INVALID_INPUT",
          "Это не HTML-файл закладок",
        );
      return parseBookmarkHtml(source, { defaultName: name });
    }
    if ([".txt", ".urls", ".list"].includes(extension)) {
      const source = decodeUtf8(content);
      if (/<(?:!doctype\b|html\b|script\b|a\b|dl\b)/i.test(source))
        throw new CapsuleFormatError(
          "INVALID_INPUT",
          "Для HTML выберите файл .html",
        );
      return parseUrlList(source, { defaultName: name });
    }
    if ([".atom", ".json"].includes(extension)) {
      const parsed = parseAtomBytes(content);
      return parsed.kind === "workspace-v1"
        ? legacyPreview(parsed, name)
        : sanitizeCapsule(parsed.capsule, name);
    }
    throw new CapsuleFormatError(
      "UNSUPPORTED_VERSION",
      "Формат файла не поддерживается",
    );
  } catch (error) {
    if (error instanceof CapsuleFormatError) throw error;
    throw new CapsuleFormatError(
      "IO_ERROR",
      "Не удалось прочитать файл импорта",
    );
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

module.exports = {
  MAX_PREVIEW_ITEMS,
  buildSelectedCapsule,
  parseBookmarkHtml,
  parseUrlList,
  readImportFile,
};
