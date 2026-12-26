const { randomUUID } = require("node:crypto");
const { adaptWorkspaceV1, validateCapsule } = require("./capsule-format.cjs");

function safeText(value, fallback = "", max = 200000) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string")
    throw Error("Текст Capsule имеет неверный формат");
  if (value.length > max) throw Error(`Текст Capsule превышает лимит ${max}`);
  return value;
}

function snapshotInput(workspace, knowledge = []) {
  const tabs = Array.isArray(workspace.tabs) ? workspace.tabs : [];
  const visibleTabs = tabs.filter((item) => !item.private);
  const documents = Array.isArray(knowledge)
    ? knowledge.map((item, index) => ({
        name:
          typeof item?.name === "string" ? item.name : `Документ ${index + 1}`,
        source: typeof item?.source === "string" ? item.source : "",
        text: (Array.isArray(item?.parts) ? item.parts.join("\n") : "").slice(
          0,
          50000,
        ),
      }))
    : [];
  return {
    format: "atom-workspace-1",
    name: String(workspace.name || "Проект"),
    ...(typeof workspace.color === "string" ? { color: workspace.color } : {}),
    tabs: visibleTabs.map((item) => ({
      url: item.url,
      ...(typeof item.title === "string" ? { title: item.title } : {}),
      ...(typeof item.group === "string" ? { group: item.group } : {}),
      pinned: item.pinned === true,
    })),
    bookmarks: Array.isArray(workspace.bookmarks)
      ? workspace.bookmarks.map((item) => ({
          url: item.url,
          ...(typeof item.title === "string" ? { title: item.title } : {}),
          ...(Array.isArray(item.folderPath)
            ? { folderPath: item.folderPath }
            : {}),
        }))
      : [],
    shortcuts: Array.isArray(workspace.shortcuts)
      ? workspace.shortcuts.map((item) => ({
          url: item.url,
          title: item.name || item.title || "",
        }))
      : [],
    notes: "",
    tasks: Array.isArray(workspace.tasks) ? workspace.tasks : [],
    knowledge: documents,
  };
}

function createSnapshotPreview(
  workspace,
  knowledge = [],
  { now = new Date() } = {},
) {
  if (!workspace || typeof workspace.id !== "string")
    throw Error("Рабочее пространство недоступно");
  const input = snapshotInput(workspace, knowledge);
  const converted = adaptWorkspaceV1(input, { now });
  const capsule = converted.capsule;
  capsule.workspace.id = workspace.id;
  capsule.workspace.tasks = structuredClone(converted.candidates.tasks);
  capsule.workspace.knowledge = structuredClone(converted.candidates.knowledge);
  capsule.lens.tables = Array.isArray(workspace.lensTables)
    ? structuredClone(workspace.lensTables).map((table) => ({
        ...table,
        workspaceId: workspace.id,
      }))
    : [];
  capsule.lens.evidence = Array.isArray(workspace.lensEvidence)
    ? structuredClone(workspace.lensEvidence)
    : [];
  const items = [];
  const push = (type, list, label, opts = {}) => {
    for (const [index, item] of list.entries()) {
      const overLimit = !!opts.overLimit?.(item, index);
      items.push({
        id: item.id,
        type,
        label,
        title:
          type === "note"
            ? item.title || `Заметка ${index + 1}`
            : item.title || item.name || item.text?.slice(0, 100) || "",
        url: item.url || "",
        order: item.order ?? index,
        defaultSelected: !overLimit,
        overLimit,
      });
    }
  };
  push("tab", converted.candidates.tabs, "Вкладка", {
    overLimit: (_item, index) => index >= 1000,
  });
  push("bookmark", converted.candidates.bookmarks, "Закладка", {
    overLimit: (_item, index) => index >= 1000,
  });
  push("shortcut", converted.candidates.shortcuts, "Быстрая ссылка", {
    overLimit: (_item, index) => index >= 40,
  });
  const noteItems =
    Array.isArray(workspace.importedNotes) &&
    workspace.importedNotes.some(
      (item) => item && typeof item.text === "string",
    )
      ? workspace.importedNotes
          .filter((item) => item && typeof item.text === "string")
          .map((item) => ({
            id: randomUUID(),
            title: typeof item.title === "string" ? item.title : "",
            text: item.text,
            ...(item.createdAt ? { createdAt: item.createdAt } : {}),
            ...(item.updatedAt ? { updatedAt: item.updatedAt } : {}),
          }))
      : typeof workspace.notes === "string" && workspace.notes.trim()
        ? [{ id: randomUUID(), title: "", text: workspace.notes }]
        : [];
  capsule.workspace.notes = noteItems.map((item) => ({
    id: item.id,
    ...(item.title ? { title: item.title.slice(0, 120) } : {}),
    text: item.text,
    ...(item.createdAt ? { createdAt: item.createdAt } : {}),
    ...(item.updatedAt ? { updatedAt: item.updatedAt } : {}),
  }));
  push("note", noteItems, "Заметка", {
    overLimit: (item, index) => item.text.length > 200000 || index >= 200,
  });
  push("task", converted.candidates.tasks, "Задача", {
    overLimit: (item, index) => item.text.length > 2000 || index >= 1000,
  });
  push("knowledge", converted.candidates.knowledge, "Документ базы знаний", {
    overLimit: (_item, index) =>
      (Array.isArray(knowledge[index]?.parts)
        ? knowledge[index].parts.join("\n").length
        : 0) > 50000 || index >= 100,
  });
  for (const [index, table] of capsule.lens.tables.entries())
    items.push({
      id: table.id,
      type: "lensTable",
      label: "Таблица Lens",
      title: table.name,
      evidenceCount: capsule.lens.evidence.filter(
        (evidence) => evidence.tableId === table.id,
      ).length,
      defaultSelected: index < 100 && table.rows.length <= 1000,
      overLimit: index >= 100 || table.rows.length > 1000,
    });
  const exclusions = converted.exclusions.map((item) => ({
    type: item.kind,
    index: item.index,
    reason: item.reason,
  }));
  const privateTabs = (workspace.tabs || []).filter(
    (item) => item.private,
  ).length;
  if (privateTabs)
    exclusions.push({
      type: "tab",
      index: -1,
      reason: `Приватные вкладки исключены: ${privateTabs}`,
    });
  return {
    sourceWorkspaceId: workspace.id,
    capsule,
    items,
    exclusions,
    defaultName: `${String(workspace.name || "Проект").slice(0, 100)} — снимок`,
  };
}

function buildSnapshot(preview, selectedIds, metadata = {}) {
  if (!preview?.capsule || !Array.isArray(preview.items))
    throw Error("Предпросмотр снимка устарел");
  if (
    !Array.isArray(selectedIds) ||
    selectedIds.length > 20000 ||
    selectedIds.some((id) => typeof id !== "string") ||
    new Set(selectedIds).size !== selectedIds.length
  )
    throw Error("Некорректный выбор элементов снимка");
  const selected = new Set(selectedIds);
  const items = preview.items.filter((item) => selected.has(item.id));
  if (!items.length || items.length !== selected.size)
    throw Error("Выберите элементы из текущего предпросмотра");
  if (items.some((item) => item.overLimit))
    throw Error("Снимите выбор с элементов, которые превышают лимиты");
  const title = safeText(metadata.title, "", 120).trim();
  if (!title) throw Error("Название снимка обязательно");
  const description = safeText(metadata.description, "", 5000);
  const nextStep = safeText(metadata.nextStep, "", 2000);
  const capsule = structuredClone(preview.capsule);
  const idsFor = (type) =>
    new Set(items.filter((item) => item.type === type).map((item) => item.id));
  for (const [type, field] of [
    ["tab", "tabs"],
    ["bookmark", "bookmarks"],
    ["shortcut", "shortcuts"],
    ["note", "notes"],
    ["task", "tasks"],
    ["knowledge", "knowledge"],
  ])
    capsule.workspace[field] = capsule.workspace[field].filter((item) =>
      idsFor(type).has(item.id),
    );
  const selectedTableIds = idsFor("lensTable");
  capsule.lens.tables = capsule.lens.tables.filter((table) =>
    selectedTableIds.has(table.id),
  );
  capsule.lens.evidence = capsule.lens.evidence.filter((evidence) =>
    selectedTableIds.has(evidence.tableId),
  );
  const keptEvidenceIds = new Set(capsule.lens.evidence.map((item) => item.id));
  for (const table of capsule.lens.tables)
    for (const row of table.rows)
      for (const cell of Object.values(row.cells)) {
        cell.evidenceIds = cell.evidenceIds.filter((id) =>
          keptEvidenceIds.has(id),
        );
        if (
          cell.selectedEvidenceId !== null &&
          !keptEvidenceIds.has(cell.selectedEvidenceId)
        )
          cell.selectedEvidenceId = null;
      }
  const groupIds = new Set(
    capsule.workspace.tabs.map((item) => item.groupId).filter(Boolean),
  );
  capsule.workspace.groups = capsule.workspace.groups.filter((group) =>
    groupIds.has(group.id),
  );
  capsule.title = title;
  capsule.description = description;
  capsule.nextStep = nextStep;
  validateCapsule(capsule);
  return capsule;
}

function restoreSnapshot(
  capsule,
  name,
  { tabFactory, workspaceId = randomUUID() } = {},
) {
  validateCapsule(capsule);
  if (typeof tabFactory !== "function")
    throw Error("Не задан фабричный метод вкладки");
  const cleanName = safeText(name, "", 40).trim();
  if (!cleanName) throw Error("Название пространства обязательно");
  const groups = new Map(
    capsule.workspace.groups.map((group) => [group.id, group.name]),
  );
  const landing = tabFactory("atom://new");
  const tabs = [
    landing,
    ...capsule.workspace.tabs.map((saved) => {
      const restored = tabFactory(saved.url);
      restored.title = saved.title;
      restored.group = saved.groupId ? groups.get(saved.groupId) || "" : "";
      restored.pinned = saved.pinned;
      restored.deferred = true;
      return restored;
    }),
  ];
  const notes = capsule.workspace.notes.map((item) => ({
    id: item.id,
    title: item.title || "",
    text: item.text,
    ...(item.createdAt ? { createdAt: item.createdAt } : {}),
    ...(item.updatedAt ? { updatedAt: item.updatedAt } : {}),
  }));
  return {
    id: workspaceId,
    name: cleanName,
    color: capsule.workspace.color || "#27c9e8",
    capsuleId: capsule.id,
    tabs,
    active: landing.id,
    bookmarks: capsule.workspace.bookmarks.map((item) => ({
      url: item.url,
      title: item.title,
      folderPath: item.folderPath,
      order: item.order,
    })),
    shortcuts: capsule.workspace.shortcuts.map((item) => ({
      url: item.url,
      name: item.title.slice(0, 40),
    })),
    shortcutsSeedVersion: 1,
    notes: notes
      .map((item) => (item.title ? `${item.title}\n${item.text}` : item.text))
      .join("\n\n"),
    importedNotes: notes,
    tasks: capsule.workspace.tasks.map((item) => ({
      id: randomUUID(),
      text: item.text,
      done: item.done,
    })),
    lensTables: capsule.lens.tables.map((table) => ({
      ...structuredClone(table),
      workspaceId,
    })),
    lensEvidence: structuredClone(capsule.lens.evidence),
  };
}

module.exports = { createSnapshotPreview, buildSnapshot, restoreSnapshot };
