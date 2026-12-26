const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { addEvidence, addRow, createTable } = require("../src/lens.cjs");
const {
  cleanRecords,
  recordsForTable,
  renderLensCsv,
  renderLensMarkdown,
} = require("../src/lens-export.cjs");

test("Lens export previews one row for each evidence and reports sensitive fields without hiding them", () => {
  const workspace = { id: randomUUID(), name: "Research" };
  const table = createTable(workspace, "Offers");
  const row = addRow(workspace, table.id, "Laptop A");
  const column = table.columns[0];
  addEvidence(workspace, {
    tableId: table.id,
    rowId: row.id,
    columnId: column.id,
    url: "https://shop.example.com/item?campaign=summer#price",
    pageTitle: "Offer",
    quote: "api_key=canary-secret",
    capturedAt: "2026-12-25T10:00:00.000Z",
    value: "59900",
  });
  addEvidence(workspace, {
    tableId: table.id,
    rowId: row.id,
    columnId: column.id,
    url: "https://other.example.com/item",
    quote: "59 900 ₽",
    value: "60100",
  });
  const preview = recordsForTable(workspace, table.id);
  assert.equal(preview.records.length, 2);
  assert.equal(preview.records[0].source, "https://shop.example.com/item");
  assert.equal(preview.records[0].quote, "api_key=canary-secret");
  assert.equal(preview.warnings.findings.length, 1);
  assert.equal(preview.warnings.findings[0].field, "quote");

  const edited = preview.records.map((item, index) => ({
    ...item,
    include: index === 1,
    quote: index === 0 ? "Removed" : item.quote,
    value: index === 1 ? "=1+1" : item.value,
  }));
  const clean = cleanRecords(
    edited,
    new Set(preview.records.map((item) => item.id)),
  );
  assert.equal(clean.length, 1);
  assert.equal(clean[0].value, "=1+1");
  const csv = renderLensCsv(clean);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /'=1\+1/);
  assert.match(csv, /other\.example\.com/);
  const markdown = renderLensMarkdown("Offer | comparison", clean);
  assert.match(markdown, /Offer \\\| comparison/);
  assert.match(markdown, /Laptop A/);
});

test("Lens export rejects renderer-added records and unsafe edited URLs", () => {
  const workspace = { id: randomUUID() };
  const table = createTable(workspace, "Offers");
  const row = addRow(workspace, table.id, "Model");
  const preview = recordsForTable(workspace, table.id);
  const allowed = new Set(preview.records.map((item) => item.id));
  assert.throws(
    () => cleanRecords([{ ...preview.records[0], id: randomUUID() }], allowed),
    /устарел или изменён/,
  );
  assert.throws(
    () =>
      cleanRecords(
        [
          {
            ...preview.records[0],
            source: "javascript:alert(1)",
          },
        ],
        allowed,
      ),
    /HTTP\(S\)|URL/i,
  );
  assert.equal(row.label, "Model");
});
