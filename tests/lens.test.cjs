const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const {
  addColumn,
  addEvidence,
  addRow,
  createTable,
  deleteColumn,
  deleteRow,
  deleteTable,
  renameRow,
  renameTable,
  selectEvidence,
  setManualValue,
  updateColumn,
  validateWorkspaceLens,
} = require("../src/lens.cjs");

function emptyWorkspace() {
  return { id: randomUUID(), name: "Исследование", color: "#27c9e8" };
}

test("Lens CRUD keeps typed values valid and does not change captured quotes on manual edits", () => {
  const workspace = emptyWorkspace();
  const table = createTable(workspace, "Ноутбуки");
  const price = addColumn(workspace, table.id, {
    name: "Цена",
    type: "currency",
    currencyCode: "RUB",
  });
  const row = addRow(workspace, table.id, "Модель A");
  const first = addEvidence(workspace, {
    tableId: table.id,
    rowId: row.id,
    columnId: price.id,
    url: "https://shop.example/item?campaign=summer",
    pageTitle: "Карточка товара",
    quote: "  59 900 ₽  ",
    capturedAt: "2026-12-25T10:00:00.000Z",
    value: "59900",
    comment: "Цена без доставки",
  });
  const second = addEvidence(workspace, {
    tableId: table.id,
    rowId: row.id,
    columnId: price.id,
    url: "https://another.example/price",
    pageTitle: "Второй магазин",
    quote: "60 100 ₽",
    capturedAt: "2026-12-25T11:00:00.000Z",
    value: "60100",
  });
  assert.equal(first.evidence.quote, "  59 900 ₽  ");
  assert.equal(first.evidence.url, "https://shop.example/item?campaign=summer");
  assert.equal(second.evidence.previousEvidenceId, first.evidence.id);
  assert.equal(second.cell.selectedEvidenceId, second.evidence.id);
  assert.equal(second.cell.value, 60100);
  assert.equal(second.cell.provenance, "captured");

  setManualValue(
    workspace,
    table.id,
    row.id,
    price.id,
    "62500",
    "Уточнил вручную",
  );
  const edited = row.cells[price.id];
  assert.equal(edited.value, 62500);
  assert.equal(edited.provenance, "manual");
  assert.equal(edited.selectedEvidenceId, second.evidence.id);
  assert.deepEqual(
    workspace.lensEvidence.map((item) => item.quote),
    ["  59 900 ₽  ", "60 100 ₽"],
  );
  assert.throws(
    () => setManualValue(workspace, table.id, row.id, price.id, "bad"),
    /корректное число/,
  );
  assert.throws(
    () =>
      updateColumn(workspace, table.id, price.id, {
        name: "Цена",
        type: "date",
      }),
    /очистите значения/i,
  );
  selectEvidence(workspace, table.id, row.id, price.id, first.evidence.id);
  assert.equal(row.cells[price.id].selectedEvidenceId, first.evidence.id);
  assert.equal(validateWorkspaceLens(workspace), workspace);
});

test("Lens columns and rows delete their evidence without dangling references", () => {
  const workspace = emptyWorkspace();
  const table = createTable(workspace, "Сравнение");
  const amount = addColumn(workspace, table.id, {
    name: "Стоимость",
    type: "currency",
    currencyCode: "EUR",
  });
  const model = addColumn(workspace, table.id, {
    name: "Модель",
    type: "text",
  });
  const row = addRow(workspace, table.id, "Вариант B");
  addEvidence(workspace, {
    tableId: table.id,
    rowId: row.id,
    columnId: amount.id,
    url: "https://example.com/",
    quote: "€ 999",
    value: "999",
  });
  deleteColumn(workspace, table.id, amount.id);
  assert.equal(workspace.lensEvidence.length, 0);
  deleteColumn(workspace, table.id, model.id);
  assert.equal(table.columns.length, 1);
  assert.throws(
    () => deleteColumn(workspace, table.id, table.columns[0].id),
    /хотя бы одно поле/,
  );
  deleteRow(workspace, table.id, row.id);
  assert.equal(table.rows.length, 0);
  assert.equal(workspace.lensEvidence.length, 0);
  const nextRow = addRow(workspace, table.id, "Вариант C");
  renameRow(workspace, table.id, nextRow.id, "Вариант C · обновлённый");
  renameTable(workspace, table.id, "Итог");
  assert.equal(table.name, "Итог");
  assert.equal(nextRow.label, "Вариант C · обновлённый");
  deleteTable(workspace, table.id);
  assert.equal(workspace.lensTables.length, 0);
  assert.equal(validateWorkspaceLens(workspace), workspace);
});

test("Lens validates date, URL, boolean and currency values without treating empty as zero", () => {
  const workspace = emptyWorkspace();
  const table = createTable(workspace, "Типы данных");
  const row = addRow(workspace, table.id, "Запись");
  const date = addColumn(workspace, table.id, { name: "Дата", type: "date" });
  const url = addColumn(workspace, table.id, { name: "Источник", type: "url" });
  const flag = addColumn(workspace, table.id, {
    name: "Доступно",
    type: "boolean",
  });
  const price = addColumn(workspace, table.id, {
    name: "Стоимость",
    type: "currency",
    currencyCode: "EUR",
  });
  assert.equal(
    setManualValue(workspace, table.id, row.id, date.id, "2026-12-25").value,
    "2026-12-25",
  );
  assert.equal(
    setManualValue(workspace, table.id, row.id, url.id, "https://example.com/")
      .value,
    "https://example.com/",
  );
  assert.equal(
    setManualValue(workspace, table.id, row.id, flag.id, "false").value,
    false,
  );
  assert.equal(
    setManualValue(workspace, table.id, row.id, price.id, "").value,
    null,
  );
  assert.throws(
    () => setManualValue(workspace, table.id, row.id, date.id, "2026-02-30"),
    /существующую дату/,
  );
  assert.throws(
    () =>
      addColumn(workspace, table.id, {
        name: "Плохая валюта",
        type: "currency",
        currencyCode: "EURO",
      }),
    /трёхбуквенный код/,
  );
  assert.equal(validateWorkspaceLens(workspace), workspace);
});
