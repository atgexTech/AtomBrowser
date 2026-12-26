const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  EVENT_NAMES,
  LocalMetrics,
  cleanData,
} = require("../src/local-metrics.cjs");

test("local metrics are opt-in, allowlisted, bounded, and aggregate only event durations", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atom-metrics-test-"));
  let now = 1000;
  try {
    const metrics = new LocalMetrics(dir, { now: () => now });
    assert.equal(metrics.status().enabled, false);
    assert.equal(metrics.record("saved_capsule"), false);
    metrics.setEnabled(true);
    now += 500;
    assert.equal(metrics.record("first_project"), true);
    assert.equal(metrics.record("first_project"), false);
    assert.equal(metrics.record("site_url:https://private.example"), false);
    now += 250;
    assert.equal(metrics.record("saved_capsule"), true);
    assert.equal(metrics.status().events.first_project.totalDurationMs, 500);
    assert.equal(metrics.status().events.saved_capsule.totalDurationMs, 750);

    const report = metrics.report();
    assert.equal(report.format, "atgex-atom-local-metrics");
    assert.deepEqual(Object.keys(report.events), [...EVENT_NAMES]);
    assert.equal(JSON.stringify(report).includes("private.example"), false);
    assert.equal(JSON.stringify(report).includes("timestamp"), false);

    metrics.setEnabled(false);
    const saved = JSON.parse(
      fs.readFileSync(path.join(dir, "atom-local-metrics.json"), "utf8"),
    );
    assert.deepEqual(Object.keys(saved), [
      "version",
      "enabled",
      "elapsedMs",
      "events",
    ]);
    assert.equal(saved.enabled, false);
    assert.equal(metrics.record("resumed_capsule"), false);
    metrics.clear();
    assert.equal(metrics.status().totalEvents, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("invalid metrics files are reduced to the known schema", () => {
  const clean = cleanData({
    version: 400,
    enabled: true,
    elapsedMs: 42,
    events: {
      first_project: { count: 2, totalDurationMs: 55, title: "private" },
      arbitrary: { count: 50 },
    },
    url: "https://private.example",
  });
  assert.equal(clean.version, 1);
  assert.equal(clean.events.first_project.count, 2);
  assert.equal(Object.hasOwn(clean, "url"), false);
  assert.equal(Object.hasOwn(clean.events, "arbitrary"), false);
});
