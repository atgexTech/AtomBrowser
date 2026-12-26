const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { randomUUID } = require("node:crypto");
const Ajv2020 = require("ajv/dist/2020").default;
const addFormats = require("ajv-formats");
const schema = require("./atom-capsule-v2.schema.json");

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TREE_DEPTH = 20;
const MAX_TREE_NODES = 200000;
const MAX_LEGACY_ITEMS = 20000;
const CAPSULE_FORMAT = "atom-capsule";
const CAPSULE_VERSION = 2;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class CapsuleFormatError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CapsuleFormatError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new CapsuleFormatError(code, message);
}

function jsonTree(value) {
  const seen = new Set();
  let nodes = 0;
  function visit(item, depth) {
    nodes += 1;
    if (nodes > MAX_TREE_NODES || depth > MAX_TREE_DEPTH)
      fail("LIMIT_EXCEEDED", "Структура файла слишком сложная");
    if (
      item === null ||
      typeof item === "string" ||
      typeof item === "boolean" ||
      (typeof item === "number" && Number.isFinite(item))
    )
      return;
    if (!item || typeof item !== "object")
      fail("INVALID_INPUT", "Файл содержит неподдерживаемые данные");
    if (seen.has(item))
      fail("INVALID_INPUT", "Файл содержит циклическую структуру");
    seen.add(item);
    const array = Array.isArray(item);
    if (!array) {
      const prototype = Object.getPrototypeOf(item);
      if (prototype !== Object.prototype && prototype !== null)
        fail("INVALID_INPUT", "Файл содержит неподдерживаемые объекты");
    }
    const ownKeys = Reflect.ownKeys(item);
    if (
      array &&
      ownKeys.filter((key) => key !== "length").length !== item.length
    )
      fail("INVALID_INPUT", "Файл содержит разреженный список");
    for (const key of ownKeys) {
      if (array && key === "length") continue;
      if (typeof key !== "string" || (array && !/^(0|[1-9]\d*)$/.test(key)))
        fail("INVALID_INPUT", "Файл содержит неподдерживаемые свойства");
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (!descriptor || !Object.hasOwn(descriptor, "value"))
        fail("INVALID_INPUT", "Файл содержит вычисляемые свойства");
      visit(descriptor.value, depth + 1);
    }
    seen.delete(item);
  }
  visit(value, 0);
}

function webUrl(value) {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > 4096 ||
    value.trim() !== value
  )
    fail("INVALID_INPUT", "Разрешены только HTTP(S) URL без пробелов по краям");
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    fail("INVALID_INPUT", "Некорректный URL");
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password
  )
    fail("POLICY_BLOCKED", "Разрешены только HTTP(S) URL без учётных данных");
  const host = parsed.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || host === ".") fail("INVALID_INPUT", "Некорректный host URL");
  return parsed.href;
}

function internalHost(hostname) {
  const host = String(hostname || "")
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const [a, b] = host.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (ipVersion === 6)
    return (
      host === "::" ||
      host === "::1" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe8") ||
      host.startsWith("fe9") ||
      host.startsWith("fea") ||
      host.startsWith("feb") ||
      host.startsWith("ff") ||
      host.startsWith("::ffff:")
    );
  return (
    !host.includes(".") ||
    [
      "localhost",
      "local",
      "internal",
      "lan",
      "intranet",
      "home.arpa",
      "test",
      "example",
      "invalid",
    ].some((suffix) => host === suffix || host.endsWith("." + suffix))
  );
}

function sensitiveQueryKey(name) {
  const words = name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean);
  return words.some((word) =>
    [
      "auth",
      "authorization",
      "token",
      "key",
      "secret",
      "password",
      "passwd",
      "session",
      "signature",
      "sig",
      "jwt",
      "credential",
      "credentials",
      "bearer",
      "cookie",
    ].includes(word),
  );
}

function safeTransferUrl(value, { includeQueryKeys = [] } = {}) {
  const parsed = new URL(webUrl(value));
  if (internalHost(parsed.hostname))
    fail(
      "POLICY_BLOCKED",
      "Локальный или внутренний адрес нельзя передать в Capsule",
    );
  if (
    !Array.isArray(includeQueryKeys) ||
    includeQueryKeys.length > 50 ||
    includeQueryKeys.some(
      (key) => typeof key !== "string" || !key || key.length > 100,
    )
  )
    fail("INVALID_INPUT", "Некорректный список параметров URL");
  if (includeQueryKeys.some(sensitiveQueryKey))
    fail("POLICY_BLOCKED", "Секретные параметры URL нельзя переносить");
  const selected = new Set(includeQueryKeys);
  const queryEntries = [...parsed.searchParams.entries()];
  const kept = queryEntries.filter(([key]) => selected.has(key));
  const queryRemoved = queryEntries.length > kept.length;
  const fragmentRemoved = !!parsed.hash;
  parsed.search = "";
  for (const [key, entryValue] of kept)
    parsed.searchParams.append(key, entryValue);
  parsed.hash = "";
  return {
    url: parsed.href,
    queryRemoved,
    fragmentRemoved,
  };
}

function uniqueIds(items, label) {
  const ids = new Set();
  for (const item of items) {
    if (ids.has(item.id))
      fail("INVALID_INPUT", `В файле повторяется идентификатор ${label}`);
    ids.add(item.id);
  }
  return ids;
}

function uniqueOrders(items, label) {
  const orders = new Set();
  for (const item of items) {
    if (orders.has(item.order))
      fail("INVALID_INPUT", `В файле повторяется порядок ${label}`);
    orders.add(item.order);
  }
}

function dateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const time = Date.parse(value + "T00:00:00.000Z");
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}

function validateRelations(capsule) {
  const workspace = capsule.workspace;
  const groupIds = uniqueIds(workspace.groups, "группы");
  uniqueIds(workspace.tabs, "вкладки");
  uniqueIds(workspace.bookmarks, "закладки");
  uniqueIds(workspace.shortcuts, "быстрые ссылки");
  uniqueIds(workspace.notes, "заметки");
  uniqueIds(workspace.tasks, "задачи");
  uniqueIds(workspace.knowledge, "документы базы знаний");
  uniqueOrders(workspace.tabs, "вкладок");
  uniqueOrders(workspace.groups, "групп");
  uniqueOrders(workspace.bookmarks, "закладок");
  uniqueOrders(workspace.tasks, "задач");
  for (const tab of workspace.tabs) {
    webUrl(tab.url);
    if (
      tab.groupId !== undefined &&
      tab.groupId !== null &&
      !groupIds.has(tab.groupId)
    )
      fail("INVALID_INPUT", "Вкладка ссылается на отсутствующую группу");
  }
  for (const bookmark of workspace.bookmarks) webUrl(bookmark.url);
  for (const shortcut of workspace.shortcuts) webUrl(shortcut.url);
  for (const document of workspace.knowledge)
    if (document.source !== undefined && document.source !== null)
      webUrl(document.source);

  const tableIds = uniqueIds(capsule.lens.tables, "таблицы");
  const evidenceIds = uniqueIds(capsule.lens.evidence, "доказательства");
  const rowsById = new Map();
  const columnsById = new Map();
  const cellsByKey = new Map();
  for (const table of capsule.lens.tables) {
    if (table.workspaceId !== workspace.id)
      fail("INVALID_INPUT", "Таблица ссылается на другое пространство");
    const columnIds = uniqueIds(table.columns, "колонки");
    uniqueOrders(table.columns, "колонок");
    columnsById.set(table.id, columnIds);
    const rowIds = uniqueIds(table.rows, "строки");
    uniqueOrders(table.rows, "строк");
    rowsById.set(table.id, rowIds);
    const columns = new Map(table.columns.map((column) => [column.id, column]));
    for (const row of table.rows) {
      for (const [columnId, cell] of Object.entries(row.cells)) {
        const column = columns.get(columnId);
        if (!column)
          fail("INVALID_INPUT", "Ячейка ссылается на отсутствующую колонку");
        cellsByKey.set(`${table.id}/${row.id}/${columnId}`, cell);
        if (cell.value !== null) {
          const validValue =
            column.type === "text"
              ? typeof cell.value === "string"
              : column.type === "number" || column.type === "currency"
                ? typeof cell.value === "number" && Number.isFinite(cell.value)
                : column.type === "date"
                  ? dateOnly(cell.value)
                  : column.type === "url"
                    ? typeof cell.value === "string" && !!webUrl(cell.value)
                    : column.type === "boolean"
                      ? typeof cell.value === "boolean"
                      : false;
          if (!validValue)
            fail("INVALID_INPUT", "Значение не соответствует типу колонки");
        }
        if (
          cell.selectedEvidenceId !== null &&
          !cell.evidenceIds.includes(cell.selectedEvidenceId)
        )
          fail(
            "INVALID_INPUT",
            "Выбранное доказательство отсутствует в ячейке",
          );
      }
    }
  }
  const evidenceById = new Map(
    capsule.lens.evidence.map((item) => [item.id, item]),
  );
  for (const evidence of capsule.lens.evidence) {
    webUrl(evidence.url);
    if (!tableIds.has(evidence.tableId))
      fail(
        "INVALID_INPUT",
        "Доказательство ссылается на отсутствующую таблицу",
      );
    if (
      !rowsById.get(evidence.tableId)?.has(evidence.rowId) ||
      !columnsById.get(evidence.tableId)?.has(evidence.columnId)
    )
      fail("INVALID_INPUT", "Доказательство ссылается на отсутствующую ячейку");
    if (
      evidence.previousEvidenceId !== null &&
      !evidenceById.has(evidence.previousEvidenceId)
    )
      fail("INVALID_INPUT", "Предыдущее доказательство не найдено");
    if (evidence.previousEvidenceId !== null) {
      const previous = evidenceById.get(evidence.previousEvidenceId);
      if (
        previous.tableId !== evidence.tableId ||
        previous.rowId !== evidence.rowId ||
        previous.columnId !== evidence.columnId
      )
        fail(
          "INVALID_INPUT",
          "Версия доказательства относится к другой ячейке",
        );
    }
    if (
      !cellsByKey
        .get(`${evidence.tableId}/${evidence.rowId}/${evidence.columnId}`)
        ?.evidenceIds.includes(evidence.id)
    )
      fail("INVALID_INPUT", "Доказательство не привязано к ячейке");
  }
  for (const table of capsule.lens.tables)
    for (const row of table.rows)
      for (const [columnId, cell] of Object.entries(row.cells))
        for (const id of cell.evidenceIds) {
          const evidence = evidenceById.get(id);
          if (
            !evidence ||
            evidence.tableId !== table.id ||
            evidence.rowId !== row.id ||
            evidence.columnId !== columnId
          )
            fail("INVALID_INPUT", "Доказательство привязано к другой ячейке");
        }
  const evidenceVisit = new Map();
  for (const evidence of capsule.lens.evidence) {
    if (evidenceVisit.get(evidence.id) === 2) continue;
    const path = [];
    let current = evidence;
    while (current && evidenceVisit.get(current.id) !== 2) {
      if (evidenceVisit.get(current.id) === 1)
        fail("INVALID_INPUT", "Цепочка версий доказательства зациклена");
      evidenceVisit.set(current.id, 1);
      path.push(current.id);
      current = current.previousEvidenceId
        ? evidenceById.get(current.previousEvidenceId)
        : null;
    }
    for (const id of path) evidenceVisit.set(id, 2);
  }
}

const validator = (() => {
  const ajv = new Ajv2020({ allErrors: false, strict: true });
  addFormats(ajv, { mode: "full" });
  return ajv.compile(schema);
})();

function validateCapsule(capsule) {
  jsonTree(capsule);
  let serialized;
  try {
    serialized = JSON.stringify(capsule);
  } catch {
    fail("INVALID_INPUT", "Не удалось прочитать Capsule");
  }
  if (Buffer.byteLength(serialized, "utf8") > MAX_FILE_BYTES)
    fail("LIMIT_EXCEEDED", "Capsule больше 10 MiB");
  if (!validator(capsule))
    fail("INVALID_INPUT", "Файл не соответствует формату Capsule v2");
  validateRelations(capsule);
  return capsule;
}

function cleanTitle(value, fallback, max = 500) {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, max)
    : fallback;
}

function legacyCount(value, kind) {
  if (value === undefined) return [];
  if (!Array.isArray(value))
    fail("INVALID_INPUT", `Список ${kind} в Atom workspace v1 повреждён`);
  if (value.length > MAX_LEGACY_ITEMS)
    fail("LIMIT_EXCEEDED", `Слишком много элементов в списке ${kind}`);
  return value;
}

function adaptWorkspaceV1(data, { now = new Date() } = {}) {
  jsonTree(data);
  if (!data || data.format !== "atom-workspace-1")
    fail("UNSUPPORTED_VERSION", "Неизвестный формат. Обновите Atom.");
  if (!Array.isArray(data.tabs))
    fail("INVALID_INPUT", "В Atom workspace v1 отсутствует список вкладок");
  if (data.tabs.length > MAX_LEGACY_ITEMS)
    fail(
      "LIMIT_EXCEEDED",
      "Слишком много вкладок для предварительного просмотра",
    );

  const exclusions = [];
  const addExclusion = (kind, index, reason) =>
    exclusions.push({ kind, index, reason });
  const workspaceId = randomUUID();
  const capsule = {
    format: CAPSULE_FORMAT,
    schemaVersion: CAPSULE_VERSION,
    id: randomUUID(),
    title: cleanTitle(data.name, "Импортированное пространство", 120),
    description: "",
    createdAt: now.toISOString(),
    nextStep: "",
    workspace: {
      id: workspaceId,
      name: cleanTitle(data.name, "Импорт", 40),
      color: /^#[0-9a-f]{6}$/i.test(data.color || "")
        ? data.color.toLowerCase()
        : "#27c9e8",
      tabs: [],
      groups: [],
      bookmarks: [],
      shortcuts: [],
      notes: [],
      tasks: [],
      knowledge: [],
    },
    lens: { tables: [], evidence: [] },
  };

  const groups = new Map();
  const candidateTabs = [];
  for (let index = 0; index < data.tabs.length; index += 1) {
    const item = data.tabs[index];
    try {
      if (!item || typeof item !== "object") throw Error();
      if (item.private === true) {
        addExclusion("tab", index, "Приватная вкладка исключена");
        continue;
      }
      const originalUrl = webUrl(item.url);
      const transfer = safeTransferUrl(originalUrl);
      const groupName =
        typeof item.group === "string" ? item.group.trim().slice(0, 80) : "";
      let groupId = null;
      if (groupName) {
        if (!groups.has(groupName)) {
          if (groups.size >= 1000) {
            addExclusion("tab", index, "Превышен лимит групп");
            continue;
          }
          const group = {
            id: randomUUID(),
            name: groupName,
            order: groups.size,
          };
          groups.set(groupName, group);
          capsule.workspace.groups.push(group);
        }
        groupId = groups.get(groupName).id;
      }
      const candidate = {
        id: randomUUID(),
        url: transfer.url,
        originalUrl,
        sourceIndex: index,
        queryRemoved: transfer.queryRemoved,
        fragmentRemoved: transfer.fragmentRemoved,
        title: cleanTitle(item.title, transfer.url),
        titleLength:
          typeof item.title === "string" ? item.title.trim().length : 0,
        order: candidateTabs.length,
        ...(groupName ? { groupName } : {}),
        ...(groupId ? { groupId } : {}),
        pinned: item.pinned === true,
      };
      candidateTabs.push(candidate);
      const {
        originalUrl: _originalUrl,
        sourceIndex: _sourceIndex,
        queryRemoved: _queryRemoved,
        fragmentRemoved: _fragmentRemoved,
        titleLength: _titleLength,
        groupName: _groupName,
        ...safeTab
      } = candidate;
      capsule.workspace.tabs.push(safeTab);
    } catch (error) {
      addExclusion(
        "tab",
        index,
        error instanceof CapsuleFormatError
          ? error.message
          : "Некорректная запись",
      );
    }
  }

  const bookmarks = legacyCount(data.bookmarks, "закладок");
  const candidateBookmarks = [];
  for (let index = 0; index < bookmarks.length; index += 1) {
    const item = bookmarks[index];
    try {
      const originalUrl = webUrl(item?.url);
      const transfer = safeTransferUrl(originalUrl);
      const candidate = {
        id: randomUUID(),
        title: cleanTitle(item?.title, transfer.url),
        url: transfer.url,
        originalUrl,
        sourceIndex: index,
        queryRemoved: transfer.queryRemoved,
        fragmentRemoved: transfer.fragmentRemoved,
        order: candidateBookmarks.length,
        titleLength:
          typeof item?.title === "string" ? item.title.trim().length : 0,
        folderPath: Array.isArray(item?.folderPath)
          ? item.folderPath
              .filter((folder) => typeof folder === "string" && folder.trim())
              .slice(0, 20)
              .map((folder) => folder.trim().slice(0, 120))
          : [],
      };
      candidateBookmarks.push(candidate);
      const {
        originalUrl: _originalUrl,
        sourceIndex: _sourceIndex,
        queryRemoved: _queryRemoved,
        fragmentRemoved: _fragmentRemoved,
        titleLength: _titleLength,
        ...safeBookmark
      } = candidate;
      capsule.workspace.bookmarks.push(safeBookmark);
    } catch (error) {
      addExclusion(
        "bookmark",
        index,
        error instanceof CapsuleFormatError
          ? error.message
          : "Некорректная запись",
      );
    }
  }

  const shortcuts = legacyCount(data.shortcuts, "быстрых ссылок");
  const candidateShortcuts = [];
  for (let index = 0; index < shortcuts.length; index += 1) {
    const item = shortcuts[index];
    try {
      const originalUrl = webUrl(item?.url);
      const transfer = safeTransferUrl(originalUrl);
      candidateShortcuts.push({
        id: randomUUID(),
        title: cleanTitle(item?.title, transfer.url, 120),
        url: transfer.url,
        originalUrl,
        sourceIndex: index,
        queryRemoved: transfer.queryRemoved,
        fragmentRemoved: transfer.fragmentRemoved,
        titleLength:
          typeof item?.title === "string" ? item.title.trim().length : 0,
      });
    } catch (error) {
      addExclusion(
        "shortcut",
        index,
        error instanceof CapsuleFormatError
          ? error.message
          : "Некорректная запись",
      );
    }
  }
  capsule.workspace.shortcuts = candidateShortcuts.slice(0, 40);

  const candidateNotes = [];
  if (typeof data.notes === "string" && data.notes.trim())
    candidateNotes.push({ id: randomUUID(), text: data.notes });
  else if (data.notes !== undefined && typeof data.notes !== "string")
    addExclusion("note", 0, "Некорректная запись");

  const candidateTasks = [];
  const tasks = legacyCount(data.tasks, "задач");
  for (let index = 0; index < tasks.length; index += 1) {
    const item = tasks[index];
    if (!item || typeof item.text !== "string" || !item.text.trim()) {
      addExclusion("task", index, "Некорректная запись");
      continue;
    }
    candidateTasks.push({
      id: randomUUID(),
      text: item.text,
      done: item.done === true,
      order: index,
    });
  }

  const candidateKnowledge = [];
  const documents = legacyCount(data.knowledge, "документов базы знаний");
  for (let index = 0; index < documents.length; index += 1) {
    const item = documents[index];
    if (!item || typeof item.text !== "string") {
      addExclusion("knowledge", index, "Некорректная запись");
      continue;
    }
    let source = null;
    if (item.source) {
      try {
        source = safeTransferUrl(item.source).url;
      } catch {
        addExclusion(
          "knowledgeSource",
          index,
          "Источник исключён: разрешены только HTTP(S) URL",
        );
      }
    }
    candidateKnowledge.push({
      id: randomUUID(),
      name: cleanTitle(item.name, `Документ ${index + 1}`, 200),
      ...(source ? { source } : {}),
      text: item.text,
    });
  }

  const limitsExceeded = [];
  for (const [kind, count, limit] of [
    ["tabs", capsule.workspace.tabs.length, 1000],
    ["bookmarks", capsule.workspace.bookmarks.length, 1000],
    ["shortcuts", candidateShortcuts.length, 40],
    ["tasks", candidateTasks.length, 1000],
    ["knowledge", candidateKnowledge.length, 100],
  ])
    if (count > limit) limitsExceeded.push({ kind, count, limit });

  if (candidateNotes.some((item) => item.text.length > 200000))
    limitsExceeded.push({
      kind: "noteCharacters",
      count: candidateNotes[0].text.length,
      limit: 200000,
    });
  for (const task of candidateTasks)
    if (task.text.length > 2000)
      limitsExceeded.push({
        kind: "taskCharacters",
        count: task.text.length,
        limit: 2000,
      });
  for (const document of candidateKnowledge)
    if (document.text.length > 50000)
      limitsExceeded.push({
        kind: "knowledgeCharacters",
        count: document.text.length,
        limit: 50000,
      });

  capsule.workspace.tabs = capsule.workspace.tabs.slice(0, 1000);
  capsule.workspace.bookmarks = capsule.workspace.bookmarks.slice(0, 1000);
  capsule.workspace.shortcuts = candidateShortcuts
    .slice(0, 40)
    .map(
      ({
        originalUrl: _originalUrl,
        sourceIndex: _sourceIndex,
        queryRemoved: _queryRemoved,
        fragmentRemoved: _fragmentRemoved,
        titleLength: _titleLength,
        ...item
      }) => item,
    );
  capsule.workspace.groups = capsule.workspace.groups.filter((group) =>
    capsule.workspace.tabs.some((item) => item.groupId === group.id),
  );
  validateCapsule(capsule);
  return {
    kind: "workspace-v1",
    capsule,
    candidates: {
      tabs: candidateTabs,
      bookmarks: candidateBookmarks,
      shortcuts: candidateShortcuts,
      notes: candidateNotes,
      tasks: candidateTasks,
      knowledge: candidateKnowledge,
    },
    exclusions,
    limitsExceeded,
  };
}

function parseAtomBytes(input, options = {}) {
  const bytes = Buffer.isBuffer(input)
    ? input
    : input instanceof Uint8Array
      ? Buffer.from(input)
      : typeof input === "string"
        ? Buffer.from(input, "utf8")
        : null;
  if (!bytes) fail("INVALID_INPUT", "Не удалось прочитать файл Atom");
  if (bytes.byteLength > MAX_FILE_BYTES)
    fail("LIMIT_EXCEEDED", "Файл больше 10 MiB");
  let data;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    data = JSON.parse(text);
  } catch {
    fail("INVALID_INPUT", "Файл содержит некорректный JSON");
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    fail("INVALID_INPUT", "Ожидается объект Atom");
  if (data.format === CAPSULE_FORMAT) {
    if (data.schemaVersion !== CAPSULE_VERSION)
      fail(
        "UNSUPPORTED_VERSION",
        "Версия Capsule не поддерживается. Обновите Atom.",
      );
    validateCapsule(data);
    return { kind: "capsule-v2", capsule: data };
  }
  if (data.format === "atom-workspace-1")
    return adaptWorkspaceV1(data, options);
  if (typeof data.format === "string")
    fail(
      "UNSUPPORTED_VERSION",
      "Формат Atom не поддерживается. Обновите Atom.",
    );
  fail("INVALID_INPUT", "Неизвестный файл Atom");
}

function readAtomFile(filePath, options = {}) {
  let fd;
  try {
    fd = fs.openSync(filePath, "r");
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) fail("INVALID_INPUT", "Выберите обычный файл");
    if (stat.size > MAX_FILE_BYTES)
      fail("LIMIT_EXCEEDED", "Файл больше 10 MiB");
    const bytes = Buffer.allocUnsafe(MAX_FILE_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (read === 0) break;
      length += read;
    }
    if (length > MAX_FILE_BYTES) fail("LIMIT_EXCEEDED", "Файл больше 10 MiB");
    return parseAtomBytes(bytes.subarray(0, length), options);
  } catch (error) {
    if (error instanceof CapsuleFormatError) throw error;
    fail("IO_ERROR", "Не удалось прочитать файл Atom");
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function atomicWrite(filePath, bytes) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = filePath + ".tmp-" + randomUUID();
  let fd;
  try {
    fd = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, filePath);
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
    try {
      fs.rmSync(temporary, { force: true });
    } catch {}
    fail("IO_ERROR", "Не удалось сохранить Capsule");
  }
}

class CapsuleStore {
  constructor(userDataPath) {
    this.directory = path.join(userDataPath, "capsules");
  }

  fileFor(id) {
    if (typeof id !== "string" || !UUID_PATTERN.test(id))
      fail("INVALID_INPUT", "Некорректный идентификатор Capsule");
    return path.join(this.directory, id + ".atom");
  }

  list() {
    if (!fs.existsSync(this.directory)) return [];
    let files;
    try {
      files = fs
        .readdirSync(this.directory)
        .filter((name) => /^[0-9a-f-]{36}\.atom$/i.test(name));
    } catch {
      fail("IO_ERROR", "Не удалось прочитать список Capsule");
    }
    const entries = [];
    for (const name of files) {
      const id = name.slice(0, -5);
      try {
        const parsed = readAtomFile(path.join(this.directory, name));
        if (
          parsed.kind !== "capsule-v2" ||
          parsed.capsule.id.toLowerCase() !== id.toLowerCase()
        )
          fail("INVALID_INPUT", "Файл Capsule повреждён");
        entries.push({ capsule: parsed.capsule, error: null });
      } catch (error) {
        entries.push({
          id,
          capsule: null,
          error: error.code || "INVALID_INPUT",
        });
      }
    }
    return entries.sort((a, b) =>
      String(b.capsule?.createdAt || "").localeCompare(
        String(a.capsule?.createdAt || ""),
      ),
    );
  }

  get(id) {
    const file = this.fileFor(id);
    if (!fs.existsSync(file)) return null;
    const parsed = readAtomFile(file);
    if (parsed.kind !== "capsule-v2")
      fail(
        "UNSUPPORTED_VERSION",
        "Версия Capsule не поддерживается. Обновите Atom.",
      );
    return parsed.capsule;
  }

  write(capsule) {
    validateCapsule(capsule);
    const bytes = Buffer.from(JSON.stringify(capsule, null, 2) + "\n", "utf8");
    if (bytes.byteLength > MAX_FILE_BYTES)
      fail("LIMIT_EXCEEDED", "Capsule больше 10 MiB");
    atomicWrite(this.fileFor(capsule.id), bytes);
    return capsule;
  }

  updateMetadata(id, patch) {
    const capsule = this.get(id);
    if (!capsule) return null;
    if (patch && Object.hasOwn(patch, "title")) {
      if (typeof patch.title !== "string")
        fail("INVALID_INPUT", "Название Capsule имеет неверный формат");
      capsule.title = patch.title;
    }
    if (patch && Object.hasOwn(patch, "description")) {
      if (typeof patch.description !== "string")
        fail("INVALID_INPUT", "Описание Capsule имеет неверный формат");
      capsule.description = patch.description;
    }
    if (patch && Object.hasOwn(patch, "nextStep")) {
      if (typeof patch.nextStep !== "string")
        fail("INVALID_INPUT", "Следующий шаг Capsule имеет неверный формат");
      capsule.nextStep = patch.nextStep;
    }
    return this.write(capsule);
  }

  remove(id) {
    const file = this.fileFor(id);
    try {
      fs.rmSync(file, { force: true });
      return true;
    } catch {
      fail("IO_ERROR", "Не удалось удалить Capsule");
    }
  }
}

module.exports = {
  CAPSULE_FORMAT,
  CAPSULE_VERSION,
  MAX_FILE_BYTES,
  CapsuleFormatError,
  CapsuleStore,
  adaptWorkspaceV1,
  parseAtomBytes,
  readAtomFile,
  validateCapsule,
  webUrl,
  safeTransferUrl,
};
