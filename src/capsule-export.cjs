const { validateCapsule } = require("./capsule-format.cjs");
const {
  inspectSensitiveText,
  renderStaticHtml,
  sanitizeExportUrl,
} = require("./export-security.cjs");

function valueText(value, column) {
  if (value === undefined || value === null || value === "")
    return "Не указано";
  if (column.type === "currency") {
    try {
      return new Intl.NumberFormat("ru-RU", {
        style: "currency",
        currency: column.currencyCode,
        maximumFractionDigits: 2,
      }).format(value);
    } catch {
      return `${value} ${column.currencyCode || ""}`.trim();
    }
  }
  if (column.type === "boolean") return value ? "Да" : "Нет";
  return String(value);
}

function capsuleExportSecurity(capsule) {
  validateCapsule(capsule);
  const values = [capsule.title, capsule.description, capsule.nextStep];
  const workspace = capsule.workspace;
  for (const item of [
    ...(workspace.tabs || []),
    ...(workspace.bookmarks || []),
    ...(workspace.shortcuts || []),
  ])
    values.push(item.title, item.name, item.url);
  for (const item of workspace.notes || []) values.push(item.title, item.text);
  for (const item of workspace.tasks || []) values.push(item.text);
  for (const item of workspace.knowledge || [])
    values.push(item.name, item.source, item.text);
  for (const table of capsule.lens.tables || []) {
    values.push(table.name);
    const columns = new Map(table.columns.map((column) => [column.id, column]));
    for (const column of table.columns) values.push(column.name);
    for (const row of table.rows) {
      values.push(row.label);
      for (const [columnId, cell] of Object.entries(row.cells)) {
        values.push(String(cell.value ?? ""), cell.comment);
        const column = columns.get(columnId);
        if (column?.currencyCode) values.push(column.currencyCode);
      }
    }
  }
  for (const evidence of capsule.lens.evidence || [])
    values.push(evidence.url, evidence.pageTitle, evidence.quote);
  const findings = new Map();
  for (const value of values) {
    if (typeof value !== "string") continue;
    for (const item of inspectSensitiveText(value).findings)
      findings.set(
        item.category,
        (findings.get(item.category) || 0) + item.count,
      );
  }
  return [...findings].map(([category, count]) => ({ category, count }));
}

function validateEditedCapsule(base, draftText) {
  if (
    typeof draftText !== "string" ||
    Buffer.byteLength(draftText, "utf8") > 10 * 1024 * 1024
  )
    throw Error("Черновик Capsule превышает лимит 10 MiB");
  let capsule;
  try {
    capsule = JSON.parse(draftText);
  } catch {
    throw Error("Исправьте синтаксис JSON перед экспортом");
  }
  validateCapsule(capsule);
  if (!base || capsule.workspace.id !== base.workspace.id)
    throw Error("Нельзя изменить рабочее пространство источника");
  const assertSubset = (candidate, original, label) => {
    const allowed = new Set(original.map((item) => item.id));
    if (candidate.some((item) => !allowed.has(item.id)))
      throw Error(`Экспорт не может добавлять новые элементы: ${label}`);
  };
  for (const field of [
    "tabs",
    "groups",
    "bookmarks",
    "shortcuts",
    "notes",
    "tasks",
    "knowledge",
  ])
    assertSubset(capsule.workspace[field], base.workspace[field], field);
  assertSubset(capsule.lens.tables, base.lens.tables, "Lens tables");
  assertSubset(capsule.lens.evidence, base.lens.evidence, "Lens evidence");
  const baseTables = new Map(
    base.lens.tables.map((table) => [table.id, table]),
  );
  for (const table of capsule.lens.tables) {
    const original = baseTables.get(table.id);
    assertSubset(table.columns, original.columns, "Lens columns");
    assertSubset(table.rows, original.rows, "Lens rows");
  }
  for (const item of [
    ...capsule.workspace.tabs,
    ...capsule.workspace.bookmarks,
    ...capsule.workspace.shortcuts,
  ])
    item.url = sanitizeExportUrl(item.url).url;
  for (const document of capsule.workspace.knowledge)
    if (document.source)
      document.source = sanitizeExportUrl(document.source).url;
  for (const evidence of capsule.lens.evidence)
    evidence.url = sanitizeExportUrl(evidence.url).url;
  validateCapsule(capsule);
  return capsule;
}

function sanitizeTransferCapsule(capsule) {
  validateCapsule(capsule);
  for (const item of [
    ...capsule.workspace.tabs,
    ...capsule.workspace.bookmarks,
    ...capsule.workspace.shortcuts,
  ])
    item.url = sanitizeExportUrl(item.url).url;
  for (const document of capsule.workspace.knowledge)
    if (document.source)
      document.source = sanitizeExportUrl(document.source).url;
  const keptEvidence = [];
  let excludedEvidence = 0;
  for (const evidence of capsule.lens.evidence) {
    try {
      keptEvidence.push({
        ...evidence,
        url: sanitizeExportUrl(evidence.url).url,
      });
    } catch {
      excludedEvidence += 1;
    }
  }
  capsule.lens.evidence = keptEvidence;
  const keptEvidenceIds = new Set(keptEvidence.map((item) => item.id));
  for (const table of capsule.lens.tables)
    for (const row of table.rows)
      for (const cell of Object.values(row.cells)) {
        cell.evidenceIds = cell.evidenceIds.filter((id) =>
          keptEvidenceIds.has(id),
        );
        if (
          cell.selectedEvidenceId &&
          !keptEvidenceIds.has(cell.selectedEvidenceId)
        )
          cell.selectedEvidenceId = null;
      }
  validateCapsule(capsule);
  return { capsule, excludedEvidence };
}

function renderCapsuleReport(capsule) {
  validateCapsule(capsule);
  const workspace = capsule.workspace;
  const sections = [];
  if (workspace.notes.length)
    sections.push({
      heading: "Заметки",
      text: workspace.notes
        .map((note) => `${note.title ? `${note.title}\n` : ""}${note.text}`)
        .join("\n\n"),
    });
  if (workspace.tasks.length)
    sections.push({
      heading: "Задачи",
      text: workspace.tasks
        .map((task) => `${task.done ? "✓" : "□"} ${task.text}`)
        .join("\n"),
    });
  for (const document of workspace.knowledge)
    sections.push({ heading: document.name, text: document.text });
  for (const table of capsule.lens.tables) {
    const columns = ["Объект", ...table.columns.map((column) => column.name)];
    const rows = table.rows.map((row) => [
      row.label,
      ...table.columns.map((column) =>
        valueText(row.cells[column.id]?.value, column),
      ),
    ]);
    sections.push({ heading: table.name, text: "", table: { columns, rows } });
  }
  if (workspace.tabs.length)
    sections.push({
      heading: "Вкладки проекта",
      table: {
        columns: ["Название", "Адрес"],
        rows: workspace.tabs.map((item) => [item.title || item.url, item.url]),
      },
    });
  const sources = [];
  for (const evidence of capsule.lens.evidence) {
    try {
      const { url } = sanitizeExportUrl(evidence.url);
      const table = capsule.lens.tables.find(
        (item) => item.id === evidence.tableId,
      );
      const row = table?.rows.find((item) => item.id === evidence.rowId);
      const column = table?.columns.find(
        (item) => item.id === evidence.columnId,
      );
      sources.push({
        url,
        label: [row?.label, column?.name, evidence.pageTitle, evidence.quote]
          .filter(Boolean)
          .join(" · "),
      });
    } catch {
      // Local and otherwise non-exportable URLs are left out of the report.
    }
  }
  return renderStaticHtml({
    title: capsule.title,
    description: [
      capsule.description,
      capsule.nextStep ? `Следующий шаг: ${capsule.nextStep}` : "",
      `Создано: ${capsule.createdAt}`,
    ]
      .filter(Boolean)
      .join("\n"),
    sections,
    sources,
  });
}

module.exports = {
  capsuleExportSecurity,
  renderCapsuleReport,
  sanitizeTransferCapsule,
  validateEditedCapsule,
};
