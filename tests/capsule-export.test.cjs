const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const {
  createSnapshotPreview,
  buildSnapshot,
} = require("../src/capsule-workflows.cjs");
const { addEvidence, addRow, createTable } = require("../src/lens.cjs");
const {
  capsuleExportSecurity,
  renderCapsuleReport,
  sanitizeTransferCapsule,
  validateEditedCapsule,
} = require("../src/capsule-export.cjs");

test("Capsule HTML export is readable, offline, escaped and removes secret URL parts", () => {
  const workspace = {
    id: randomUUID(),
    name: "Laptop study",
    tabs: [],
    bookmarks: [],
    shortcuts: [],
    notes: "Contact person@example.com",
    tasks: [{ id: randomUUID(), text: "Compare offers", done: false }],
    lensTables: [],
    lensEvidence: [],
  };
  const table = createTable(workspace, "Offers");
  const row = addRow(workspace, table.id, "Model <A>");
  const column = table.columns[0];
  addEvidence(workspace, {
    tableId: table.id,
    rowId: row.id,
    columnId: column.id,
    url: "https://shop.example.com/item?token=private#offer",
    pageTitle: "Offer",
    quote: "59 900 ₽",
    value: "59 900 ₽",
  });
  const preview = createSnapshotPreview(workspace);
  const capsule = buildSnapshot(
    preview,
    preview.items.filter((item) => item.defaultSelected).map((item) => item.id),
    { title: "Laptop study", description: "Short list" },
  );
  const findings = capsuleExportSecurity(capsule);
  assert.ok(findings.some((item) => item.category === "personal-data"));
  assert.equal(JSON.stringify(findings).includes("person@example.com"), false);

  const html = renderCapsuleReport(capsule);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /<table>/);
  assert.match(html, /Model &lt;A&gt;/);
  assert.match(html, /Compare offers/);
  assert.match(html, /href="https:\/\/shop\.example\.com\/item"/);
  assert.doesNotMatch(html, /token=private|#offer|<script\b|<iframe\b/i);
});

test("Capsule export draft permits edits and removals, scrubs URLs, and rejects new or internal data", () => {
  const workspace = {
    id: randomUUID(),
    name: "Research",
    tabs: [
      {
        id: randomUUID(),
        url: "https://shop.example.com/",
        order: 0,
        pinned: false,
      },
    ],
    bookmarks: [],
    shortcuts: [],
    notes: "Draft note",
    tasks: [],
    lensTables: [],
    lensEvidence: [],
  };
  const preview = createSnapshotPreview(workspace);
  const base = buildSnapshot(
    preview,
    preview.items.map((item) => item.id),
    {
      title: "Research",
    },
  );
  const edited = structuredClone(base);
  edited.workspace.notes[0].text = "Edited note";
  edited.workspace.tabs[0].url =
    "https://shop.example.com/item?campaign=summer#price";
  const accepted = validateEditedCapsule(base, JSON.stringify(edited));
  assert.equal(accepted.workspace.notes[0].text, "Edited note");
  assert.equal(accepted.workspace.tabs[0].url, "https://shop.example.com/item");

  const removed = structuredClone(base);
  removed.workspace.notes = [];
  assert.deepEqual(
    validateEditedCapsule(base, JSON.stringify(removed)).workspace.notes,
    [],
  );

  const appended = structuredClone(base);
  appended.workspace.notes.push({ id: randomUUID(), text: "New item" });
  assert.throws(
    () => validateEditedCapsule(base, JSON.stringify(appended)),
    /не может добавлять новые элементы/i,
  );
  const internal = structuredClone(base);
  internal.workspace.tabs[0].url = "http://127.0.0.1/admin";
  assert.throws(
    () => validateEditedCapsule(base, JSON.stringify(internal)),
    /локальный или внутренний адрес/i,
  );
});

test("Capsule transfer excludes internal Lens sources and cleans their cell references", () => {
  const workspace = {
    id: randomUUID(),
    name: "Research",
    tabs: [],
    bookmarks: [],
    shortcuts: [],
    notes: "",
    tasks: [],
    lensTables: [],
    lensEvidence: [],
  };
  const table = createTable(workspace, "Offers");
  const row = addRow(workspace, table.id, "Model A");
  const column = table.columns[0];
  addEvidence(workspace, {
    tableId: table.id,
    rowId: row.id,
    columnId: column.id,
    url: "http://127.0.0.1:8080/admin",
    quote: "Local source",
    value: "A",
  });
  const preview = createSnapshotPreview(workspace);
  const capsule = buildSnapshot(preview, [table.id], { title: "Research" });
  const transfer = sanitizeTransferCapsule(capsule);
  assert.equal(transfer.excludedEvidence, 1);
  assert.equal(transfer.capsule.lens.evidence.length, 0);
  assert.deepEqual(
    transfer.capsule.lens.tables[0].rows[0].cells[column.id].evidenceIds,
    [],
  );
});
