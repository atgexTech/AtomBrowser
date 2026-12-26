const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const {
  createSnapshotPreview,
  buildSnapshot,
  restoreSnapshot,
} = require("../src/capsule-workflows.cjs");
const { validateCapsule } = require("../src/capsule-format.cjs");
const { addEvidence, addRow, createTable } = require("../src/lens.cjs");

function workspace() {
  return {
    id: randomUUID(),
    name: "Исследование",
    color: "#27c9e8",
    tabs: [
      {
        id: randomUUID(),
        url: "https://example.com/item?session=secret#part",
        title: "Товар",
        group: "Кандидаты",
        pinned: true,
      },
      { id: randomUUID(), url: "atom://history", title: "История" },
      { id: randomUUID(), url: "https://private.example/", private: true },
    ],
    bookmarks: [
      {
        url: "https://example.org/guide?tracking=1",
        title: "Руководство",
        folderPath: ["Проект", "Источники"],
      },
    ],
    shortcuts: [{ url: "https://example.net", name: "Сайт" }],
    importedNotes: [{ id: randomUUID(), title: "Решение", text: "Выбираем A" }],
    tasks: [{ id: randomUUID(), text: "Проверить цену", done: false }],
  };
}

test("snapshot preview excludes private/internal pages and requires item selection", () => {
  const source = workspace();
  const preview = createSnapshotPreview(source, [
    {
      name: "Локальная заметка",
      source: "https://example.com/doc",
      parts: ["Критерии выбора"],
    },
  ]);
  assert.equal(
    preview.items.some((item) => item.title.includes("private.example")),
    false,
  );
  assert.equal(
    preview.items.some((item) => item.title === "История"),
    false,
  );
  assert.ok(
    preview.exclusions.some((item) => /приватные вкладки/i.test(item.reason)),
  );
  const tab = preview.items.find((item) => item.type === "tab");
  assert.equal(tab.url, "https://example.com/item");
  assert.ok(preview.items.some((item) => item.type === "knowledge"));

  const capsule = buildSnapshot(preview, [tab.id], {
    title: "Снимок выбора",
    description: "Первичная проверка",
    nextStep: "Сравнить доставку",
  });
  assert.equal(validateCapsule(capsule), capsule);
  assert.equal(capsule.workspace.tabs.length, 1);
  assert.equal(capsule.workspace.bookmarks.length, 0);
  assert.equal(capsule.workspace.notes.length, 0);
  assert.equal(capsule.workspace.tabs[0].pinned, true);
  assert.equal(capsule.workspace.groups[0].name, "Кандидаты");
});

test("snapshot preserves selected content and restores into a fresh deferred workspace", () => {
  const preview = createSnapshotPreview(workspace(), [
    {
      name: "Локальная заметка",
      source: "https://example.com/doc",
      parts: ["Критерии выбора"],
    },
  ]);
  const chosen = preview.items.filter((item) =>
    ["tab", "bookmark", "shortcut", "note", "task", "knowledge"].includes(
      item.type,
    ),
  );
  const capsule = buildSnapshot(
    preview,
    chosen.map((item) => item.id),
    {
      title: "Полный снимок",
      description: "Сравнение",
      nextStep: "Завершить выбор",
    },
  );
  const tableId = randomUUID();
  capsule.lens.tables.push({
    id: tableId,
    workspaceId: capsule.workspace.id,
    name: "Цены",
    columns: [{ id: randomUUID(), name: "Модель", type: "text", order: 0 }],
    rows: [],
  });
  validateCapsule(capsule);
  const restored = restoreSnapshot(capsule, "Копия", {
    tabFactory: (url) => ({ id: randomUUID(), url, title: "" }),
  });
  assert.notEqual(restored.id, capsule.workspace.id);
  assert.equal(restored.capsuleId, capsule.id);
  assert.equal(restored.tabs[0].url, "atom://new");
  assert.equal(restored.tabs[1].deferred, true);
  assert.equal(restored.tabs[1].group, "Кандидаты");
  assert.equal(restored.tabs[1].pinned, true);
  assert.equal(restored.bookmarks[0].folderPath.join("/"), "Проект/Источники");
  assert.equal(restored.importedNotes[0].text, "Выбираем A");
  assert.equal(restored.tasks[0].text, "Проверить цену");
  assert.equal(restored.lensTables[0].id, tableId);
  assert.equal(restored.lensTables[0].workspaceId, restored.id);
  assert.deepEqual(restored.lensEvidence, []);
});

test("over-limit content is unchecked and cannot be selected into a snapshot", () => {
  const source = workspace();
  source.importedNotes = [{ title: "Большая", text: "x".repeat(200001) }];
  const preview = createSnapshotPreview(source, []);
  const large = preview.items.find((item) => item.type === "note");
  assert.equal(large.defaultSelected, false);
  assert.equal(large.overLimit, true);
  assert.throws(
    () => buildSnapshot(preview, [large.id], { title: "Снимок" }),
    /превышают лимиты/i,
  );
  assert.throws(
    () => buildSnapshot(preview, [randomUUID()], { title: "Снимок" }),
    /текущего предпросмотра/i,
  );
});

test("Capsule preview includes Lens only when its table is selected and keeps evidence links", () => {
  const source = workspace();
  const table = createTable(source, "Сравнение цен");
  const row = addRow(source, table.id, "Модель A");
  const column = table.columns[0];
  addEvidence(source, {
    tableId: table.id,
    rowId: row.id,
    columnId: column.id,
    url: "https://shop.example/item?campaign=summer",
    pageTitle: "Карточка товара",
    quote: "59 900 ₽",
    capturedAt: "2026-12-25T10:00:00.000Z",
    value: "59 900 ₽",
  });
  const preview = createSnapshotPreview(source, []);
  const item = preview.items.find(
    (candidate) => candidate.type === "lensTable",
  );
  assert.equal(item.evidenceCount, 1);
  const snapshot = buildSnapshot(preview, [item.id], {
    title: "Lens snapshot",
  });
  assert.equal(validateCapsule(snapshot), snapshot);
  assert.equal(snapshot.workspace.id, source.id);
  assert.equal(snapshot.lens.tables.length, 1);
  assert.equal(snapshot.lens.evidence.length, 1);
  assert.equal(snapshot.lens.evidence[0].quote, "59 900 ₽");
  assert.equal(
    snapshot.lens.tables[0].rows[0].cells[column.id].evidenceIds.length,
    1,
  );

  const noLens = buildSnapshot(
    preview,
    preview.items
      .filter(
        (candidate) =>
          candidate.type !== "lensTable" && candidate.defaultSelected,
      )
      .map((candidate) => candidate.id),
    { title: "Without Lens" },
  );
  assert.deepEqual(noLens.lens, { tables: [], evidence: [] });
});
