const test = require("node:test");
const assert = require("node:assert/strict");
const {
  historyCutoff,
  filterHistory,
  groupHistory,
} = require("../src/history.cjs");
const {
  defaults,
  seedShortcuts,
  sanitizeShortcuts,
} = require("../src/shortcuts.cjs");
const { normalize, tab } = require("../src/core.cjs");
test("history groups visits by local day and searches titles and URLs", () => {
  const now = new Date(2026, 11, 24, 12);
  const entries = [
    {
      url: "https://example.com/a",
      title: "Документ",
      at: new Date(2026, 11, 24, 10).getTime(),
    },
    {
      url: "https://example.com/b",
      title: "Другое",
      at: new Date(2026, 11, 23, 10).getTime(),
    },
    { url: "javascript:alert(1)", at: now.getTime() },
  ];
  assert.equal(filterHistory(entries, "документ").length, 1);
  assert.equal(filterHistory(entries, "example.com").length, 2);
  assert.deepEqual(
    groupHistory(filterHistory(entries), now).map((g) => g.label),
    ["Сегодня", "Вчера"],
  );
  assert.equal(historyCutoff("hour", 7200000), 3600000);
  assert.equal(historyCutoff("all"), -Infinity);
  assert.throws(() => historyCutoff("unknown"));
  assert.equal(normalize("atom://history"), "atom://history");
  assert.equal(tab("atom://history").title, "История");
});
test("default shortcuts migrate once and preserve custom links", () => {
  const w = {
    shortcuts: [
      { name: "Custom", url: "https://example.com/" },
      { name: "My Instagram", url: "https://instagram.com/" },
    ],
  };
  seedShortcuts(w);
  assert.equal(w.shortcuts.length, defaults.length + 1);
  assert.equal(w.shortcuts[1].name, "My Instagram");
  w.shortcuts = [];
  seedShortcuts(w);
  assert.equal(w.shortcuts.length, 0);
  assert.deepEqual(
    sanitizeShortcuts([
      { url: "javascript:bad" },
      { name: "A", url: "https://example.com" },
      { url: "https://example.com/" },
    ]),
    [{ name: "A", url: "https://example.com/" }],
  );
});
