const { randomUUID } = require("node:crypto");
const { validateCapsule, webUrl } = require("./capsule-format.cjs");

const COLUMN_TYPES = new Set([
  "text",
  "number",
  "currency",
  "date",
  "url",
  "boolean",
]);

function ensureLens(workspace) {
  if (!workspace || typeof workspace.id !== "string")
    throw Error("Рабочее пространство недоступно");
  workspace.lensTables ??= [];
  workspace.lensEvidence ??= [];
  if (
    !Array.isArray(workspace.lensTables) ||
    !Array.isArray(workspace.lensEvidence)
  )
    throw Error("Данные Lens повреждены");
  return workspace;
}

function validateWorkspaceLens(workspace) {
  ensureLens(workspace);
  const capsule = {
    format: "atom-capsule",
    schemaVersion: 2,
    id: randomUUID(),
    title: "Проверка Lens",
    createdAt: new Date().toISOString(),
    workspace: {
      id: workspace.id,
      name: String(workspace.name || "Проект").slice(0, 40) || "Проект",
      tabs: [],
      groups: [],
      bookmarks: [],
      shortcuts: [],
      notes: [],
      tasks: [],
      knowledge: [],
    },
    lens: {
      tables: workspace.lensTables,
      evidence: workspace.lensEvidence,
    },
  };
  if (/^#[0-9a-f]{6}$/i.test(workspace.color || ""))
    capsule.workspace.color = workspace.color;
  validateCapsule(capsule);
  return workspace;
}

function tableFor(workspace, tableId) {
  const table = workspace.lensTables.find((item) => item.id === tableId);
  if (!table) throw Error("Таблица Lens не найдена");
  return table;
}

function rowFor(table, rowId) {
  const row = table.rows.find((item) => item.id === rowId);
  if (!row) throw Error("Объект Lens не найден");
  return row;
}

function columnFor(table, columnId) {
  const column = table.columns.find((item) => item.id === columnId);
  if (!column) throw Error("Поле Lens не найдено");
  return column;
}

function cleanName(value, kind, max = 120) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > max)
    throw Error(`${kind}: введите от 1 до ${max} символов`);
  return name;
}

function createTable(workspace, name) {
  ensureLens(workspace);
  if (workspace.lensTables.length >= 100)
    throw Error("Можно создать до 100 таблиц Lens");
  const table = {
    id: randomUUID(),
    workspaceId: workspace.id,
    name: cleanName(name, "Название таблицы"),
    columns: [{ id: randomUUID(), name: "Значение", type: "text", order: 0 }],
    rows: [],
  };
  workspace.lensTables.push(table);
  validateWorkspaceLens(workspace);
  return table;
}

function renameTable(workspace, tableId, name) {
  const table = tableFor(ensureLens(workspace), tableId);
  table.name = cleanName(name, "Название таблицы");
  validateWorkspaceLens(workspace);
  return table;
}

function deleteTable(workspace, tableId) {
  ensureLens(workspace);
  tableFor(workspace, tableId);
  workspace.lensTables = workspace.lensTables.filter(
    (item) => item.id !== tableId,
  );
  workspace.lensEvidence = workspace.lensEvidence.filter(
    (item) => item.tableId !== tableId,
  );
  validateWorkspaceLens(workspace);
  return true;
}

function addColumn(workspace, tableId, input) {
  const table = tableFor(ensureLens(workspace), tableId);
  if (table.columns.length >= 50)
    throw Error("В таблице может быть до 50 полей");
  const name = cleanName(input?.name, "Название поля");
  const type = input?.type;
  if (!COLUMN_TYPES.has(type)) throw Error("Неизвестный тип поля");
  const column = {
    id: randomUUID(),
    name,
    type,
    order: table.columns.length,
    ...(type === "currency"
      ? { currencyCode: cleanCurrency(input.currencyCode) }
      : {}),
  };
  table.columns.push(column);
  validateWorkspaceLens(workspace);
  return column;
}

function cleanCurrency(value) {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!/^[A-Z]{3}$/.test(code))
    throw Error("Укажите трёхбуквенный код валюты, например RUB");
  return code;
}

function updateColumn(workspace, tableId, columnId, input) {
  const table = tableFor(ensureLens(workspace), tableId);
  const column = columnFor(table, columnId);
  const name = cleanName(input?.name, "Название поля");
  const type = input?.type;
  if (!COLUMN_TYPES.has(type)) throw Error("Неизвестный тип поля");
  if (
    type !== column.type &&
    table.rows.some(
      (row) =>
        row.cells[columnId]?.value !== undefined &&
        row.cells[columnId]?.value !== null,
    )
  )
    throw Error("Сначала очистите значения поля, затем измените его тип");
  if (
    type === "currency" &&
    column.type === "currency" &&
    cleanCurrency(input.currencyCode) !== column.currencyCode &&
    table.rows.some(
      (row) =>
        row.cells[columnId]?.value !== undefined &&
        row.cells[columnId]?.value !== null,
    )
  )
    throw Error(
      "Для смены валюты добавьте новое поле или очистите текущие значения",
    );
  column.name = name;
  column.type = type;
  if (type === "currency")
    column.currencyCode = cleanCurrency(input.currencyCode);
  else delete column.currencyCode;
  validateWorkspaceLens(workspace);
  return column;
}

function deleteColumn(workspace, tableId, columnId) {
  const table = tableFor(ensureLens(workspace), tableId);
  columnFor(table, columnId);
  if (table.columns.length <= 1)
    throw Error("В таблице должно остаться хотя бы одно поле");
  table.columns = table.columns
    .filter((item) => item.id !== columnId)
    .map((item, index) => ({ ...item, order: index }));
  for (const row of table.rows) delete row.cells[columnId];
  workspace.lensEvidence = workspace.lensEvidence.filter(
    (item) => !(item.tableId === tableId && item.columnId === columnId),
  );
  validateWorkspaceLens(workspace);
  return true;
}

function addRow(workspace, tableId, label) {
  const table = tableFor(ensureLens(workspace), tableId);
  if (table.rows.length >= 1000)
    throw Error("В таблице может быть до 1000 объектов");
  const row = {
    id: randomUUID(),
    label: cleanName(label, "Название объекта", 500),
    order: table.rows.length,
    cells: {},
  };
  table.rows.push(row);
  validateWorkspaceLens(workspace);
  return row;
}

function renameRow(workspace, tableId, rowId, label) {
  const table = tableFor(ensureLens(workspace), tableId);
  const row = rowFor(table, rowId);
  row.label = cleanName(label, "Название объекта", 500);
  validateWorkspaceLens(workspace);
  return row;
}

function deleteRow(workspace, tableId, rowId) {
  const table = tableFor(ensureLens(workspace), tableId);
  rowFor(table, rowId);
  table.rows = table.rows
    .filter((item) => item.id !== rowId)
    .map((item, index) => ({ ...item, order: index }));
  workspace.lensEvidence = workspace.lensEvidence.filter(
    (item) => !(item.tableId === tableId && item.rowId === rowId),
  );
  validateWorkspaceLens(workspace);
  return true;
}

function parseValue(column, value) {
  if (value === undefined || value === null || value === "") return null;
  if (column.type === "text") {
    if (typeof value !== "string" || value.length > 10000)
      throw Error("Текстовое значение должно быть не длиннее 10 000 символов");
    return value;
  }
  if (column.type === "number" || column.type === "currency") {
    const number =
      typeof value === "number" ? value : Number(String(value).trim());
    if (!Number.isFinite(number)) throw Error("Введите корректное число");
    return number;
  }
  if (column.type === "date") {
    const date = String(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw Error("Дата должна быть в формате ГГГГ-ММ-ДД");
    const parsed = new Date(`${date}T00:00:00.000Z`);
    if (
      Number.isNaN(parsed.valueOf()) ||
      parsed.toISOString().slice(0, 10) !== date
    )
      throw Error("Введите существующую дату");
    return date;
  }
  if (column.type === "url") return webUrl(String(value));
  if (column.type === "boolean") {
    if (value === true || value === "true") return true;
    if (value === false || value === "false") return false;
    throw Error("Выберите логическое значение");
  }
  throw Error("Неизвестный тип поля");
}

function cellFor(row, columnId) {
  return (
    row.cells[columnId] || {
      value: null,
      provenance: "manual",
      evidenceIds: [],
      selectedEvidenceId: null,
      comment: "",
    }
  );
}

function setManualValue(
  workspace,
  tableId,
  rowId,
  columnId,
  value,
  comment = "",
) {
  const table = tableFor(ensureLens(workspace), tableId);
  const column = columnFor(table, columnId);
  const row = rowFor(table, rowId);
  const cell = cellFor(row, columnId);
  cell.value = parseValue(column, value);
  cell.provenance = "manual";
  cell.comment = cleanComment(comment);
  row.cells[columnId] = cell;
  validateWorkspaceLens(workspace);
  return cell;
}

function cleanComment(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > 5000)
    throw Error("Комментарий должен быть не длиннее 5 000 символов");
  return value;
}

function addEvidence(workspace, input) {
  ensureLens(workspace);
  const table = tableFor(workspace, input.tableId);
  const column = columnFor(table, input.columnId);
  const row = rowFor(table, input.rowId);
  if (
    typeof input.quote !== "string" ||
    !input.quote.trim() ||
    input.quote.length > 10000
  )
    throw Error("Цитата должна содержать от 1 до 10 000 символов");
  if (workspace.lensEvidence.length >= 10000)
    throw Error("Достигнут лимит источников Lens");
  const url = webUrl(input.url);
  const cell = cellFor(row, column.id);
  if (cell.evidenceIds.length >= 100)
    throw Error("Для одного значения можно сохранить до 100 источников");
  const evidence = {
    id: randomUUID(),
    tableId: table.id,
    rowId: row.id,
    columnId: column.id,
    url,
    pageTitle: String(input.pageTitle || "Без названия").slice(0, 500),
    quote: input.quote,
    capturedAt: new Date(input.capturedAt || Date.now()).toISOString(),
    previousEvidenceId: cell.selectedEvidenceId,
  };
  cell.value = parseValue(column, input.value);
  cell.provenance = "captured";
  cell.evidenceIds = [...cell.evidenceIds, evidence.id];
  cell.selectedEvidenceId = evidence.id;
  cell.comment = cleanComment(input.comment);
  row.cells[column.id] = cell;
  workspace.lensEvidence.push(evidence);
  validateWorkspaceLens(workspace);
  return { evidence, cell };
}

function selectEvidence(workspace, tableId, rowId, columnId, evidenceId) {
  const table = tableFor(ensureLens(workspace), tableId);
  const row = rowFor(table, rowId);
  columnFor(table, columnId);
  const cell = cellFor(row, columnId);
  if (!cell.evidenceIds.includes(evidenceId))
    throw Error("Источник не относится к этому значению");
  cell.selectedEvidenceId = evidenceId;
  row.cells[columnId] = cell;
  validateWorkspaceLens(workspace);
  return cell;
}

function setComment(workspace, tableId, rowId, columnId, comment) {
  const table = tableFor(ensureLens(workspace), tableId);
  columnFor(table, columnId);
  const row = rowFor(table, rowId);
  const cell = cellFor(row, columnId);
  cell.comment = cleanComment(comment);
  row.cells[columnId] = cell;
  validateWorkspaceLens(workspace);
  return cell;
}

module.exports = {
  addColumn,
  addEvidence,
  addRow,
  createTable,
  deleteColumn,
  deleteRow,
  deleteTable,
  ensureLens,
  renameRow,
  renameTable,
  selectEvidence,
  setComment,
  setManualValue,
  updateColumn,
  validateWorkspaceLens,
};
