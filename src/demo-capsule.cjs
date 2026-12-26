const { randomUUID } = require("node:crypto");
const lens = require("./lens.cjs");
const {
  createSnapshotPreview,
  buildSnapshot,
} = require("./capsule-workflows.cjs");

function createDemoCapsule(workspaceId = randomUUID()) {
  const workspace = {
    id: workspaceId,
    name: "Демо · сравнение ноутбуков",
    color: "#5aa5e8",
    tabs: [],
    bookmarks: [],
    shortcuts: [],
    notes:
      "Демонстрационные значения вымышлены. Источники не загружались.\n\n" +
      "Откройте таблицу Lens, проверьте значения и измените их вручную. Затем сохраните собственную Capsule.",
    tasks: [
      {
        id: randomUUID(),
        text: "Добавить реальные источники в Lens",
        done: false,
      },
      { id: randomUUID(), text: "Выбрать вариант по бюджету", done: false },
    ],
    lensTables: [],
    lensEvidence: [],
  };
  const table = lens.createTable(workspace, "Ноутбуки · синтетические данные");
  const manufacturer = lens.addColumn(workspace, table.id, {
    name: "Производитель",
    type: "text",
  });
  const price = lens.addColumn(workspace, table.id, {
    name: "Цена",
    type: "currency",
    currencyCode: "USD",
  });
  const weight = lens.addColumn(workspace, table.id, {
    name: "Вес, кг",
    type: "number",
  });
  const battery = lens.addColumn(workspace, table.id, {
    name: "Автономность, ч",
    type: "number",
  });
  for (const [name, maker, cost, kg, hours] of [
    ["Atlas 14", "Atgex Demo", 999, 1.25, 12],
    ["Boreal Air", "Example Works", 1249, 1.08, 15],
    ["Cedar Pro", "Sample Systems", 1499, 1.42, 10],
  ]) {
    const row = lens.addRow(workspace, table.id, name);
    lens.setManualValue(workspace, table.id, row.id, manufacturer.id, maker);
    lens.setManualValue(workspace, table.id, row.id, price.id, cost);
    lens.setManualValue(workspace, table.id, row.id, weight.id, kg);
    lens.setManualValue(workspace, table.id, row.id, battery.id, hours);
  }
  const preview = createSnapshotPreview(workspace, []);
  return buildSnapshot(
    preview,
    preview.items.map((item) => item.id),
    {
      title: "Демо · сравнение ноутбуков",
      description:
        "Локальная демо-капсула Atgex. Все значения синтетические, внешних страниц нет.",
      nextStep: "Замените примеры собственными фактами и источниками.",
    },
  );
}

module.exports = { createDemoCapsule };
