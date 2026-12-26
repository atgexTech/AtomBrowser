const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { createDemoCapsule } = require("../src/demo-capsule.cjs");
const { validateCapsule, CapsuleStore } = require("../src/capsule-format.cjs");
const { restoreSnapshot } = require("../src/capsule-workflows.cjs");
const { tab } = require("../src/core.cjs");

test("demo Capsule contains synthetic Lens data and restores without web requests", () => {
  const capsule = createDemoCapsule(randomUUID());
  validateCapsule(capsule);
  assert.match(capsule.description, /синтетические/);
  assert.equal(capsule.workspace.tabs.length, 0);
  assert.equal(capsule.lens.tables.length, 1);
  assert.equal(capsule.lens.tables[0].rows.length, 3);
  assert.equal(capsule.lens.evidence.length, 0);
  assert.equal(capsule.workspace.tasks.length, 2);
  assert.equal(capsule.workspace.notes.length, 1);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atom-demo-capsule-"));
  try {
    const store = new CapsuleStore(dir);
    store.write(capsule);
    const restored = restoreSnapshot(store.get(capsule.id), "Демо-проект", {
      tabFactory: tab,
    });
    assert.equal(restored.tabs.length, 1);
    assert.equal(restored.tabs[0].url, "atom://new");
    assert.equal(restored.lensTables[0].rows.length, 3);
    assert.equal(restored.lensEvidence.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
