const { randomUUID } = require("node:crypto");
const {
  inspectSensitiveText,
  markdownCell,
  sanitizeExportUrl,
  toCsv,
} = require("./export-security.cjs");

const fields = [
  ["object", "Объект"],
  ["field", "Поле"],
  ["value", "Значение"],
  ["unit", "Единица"],
  ["source", "Источник"],
  ["date", "Дата"],
  ["comment", "Комментарий"],
  ["quote", "Цитата"],
];

function displayValue(value, column) {
  if (value === null || value === undefined || value === "") return "";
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

function findTable(workspace, tableId) {
  const table = workspace?.lensTables?.find((item) => item.id === tableId);
  if (!table) throw Error("Таблица Lens не найдена");
  return table;
}

function recordsForTable(workspace, tableId) {
  const table = findTable(workspace, tableId);
  const evidenceById = new Map(
    (workspace.lensEvidence || []).map((item) => [item.id, item]),
  );
  const records = [];
  const urlWarnings = [];
  for (const row of table.rows) {
    for (const column of table.columns) {
      const cell = row.cells[column.id];
      const evidences = (cell?.evidenceIds || [])
        .map((id) => evidenceById.get(id))
        .filter(Boolean);
      for (const evidence of evidences.length ? evidences : [null]) {
        let source = "";
        if (evidence?.url) {
          try {
            source = sanitizeExportUrl(evidence.url).url;
          } catch {
            urlWarnings.push({ record: `${row.label} · ${column.name}` });
          }
        }
        records.push({
          id: randomUUID(),
          include: true,
          object: row.label,
          field: column.name,
          value: displayValue(cell?.value, column),
          unit: column.type === "currency" ? column.currencyCode : "",
          source,
          date: evidence?.capturedAt || "",
          comment: cell?.comment || "",
          quote: evidence?.quote || "",
        });
      }
    }
  }
  if (records.length > 10000) throw Error("Экспорт превышает 10 000 строк");
  const findings = [];
  for (const record of records) {
    for (const key of fields.map(([name]) => name)) {
      const inspection = inspectSensitiveText(record[key]);
      for (const finding of inspection.findings)
        findings.push({ recordId: record.id, field: key, ...finding });
    }
  }
  return {
    records,
    warnings: {
      findings,
      excludedSources: urlWarnings.length,
    },
  };
}

function cleanRecords(records, allowedIds) {
  if (!Array.isArray(records) || records.length > 10000)
    throw Error("Некорректный список строк экспорта");
  const seen = new Set();
  const output = [];
  for (const item of records) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !allowedIds.has(item.id) ||
      seen.has(item.id) ||
      typeof item.include !== "boolean"
    )
      throw Error("Предпросмотр экспорта устарел или изменён");
    seen.add(item.id);
    if (!item.include) continue;
    const record = { id: item.id };
    for (const [key] of fields) {
      const value = item[key];
      if (typeof value !== "string" || value.length > 10000)
        throw Error(
          "Проверьте текстовые поля экспорта (лимит 10 000 символов)",
        );
      record[key] = value;
    }
    if (record.source) record.source = sanitizeExportUrl(record.source).url;
    output.push(record);
  }
  if (seen.size !== allowedIds.size)
    throw Error("Не все строки предпросмотра учтены");
  return output;
}

function renderLensCsv(records) {
  const rows = [fields.map(([, label]) => label)];
  for (const record of records) rows.push(fields.map(([key]) => record[key]));
  return `\uFEFF${toCsv(rows)}`;
}

function renderLensMarkdown(title, records) {
  const columns = fields.map(([, label]) => label);
  const lines = [
    `# ${markdownCell(title)}`,
    "",
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    ...records.map(
      (record) =>
        `| ${fields.map(([key]) => markdownCell(record[key])).join(" | ")} |`,
    ),
    "",
  ];
  return lines.join("\n");
}

module.exports = {
  cleanRecords,
  recordsForTable,
  renderLensCsv,
  renderLensMarkdown,
};
