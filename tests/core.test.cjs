const test = require("node:test");
const assert = require("node:assert/strict");
const { normalize, initial } = require("../src/core.cjs");
test("navigation permits web URLs and search", () => {
  assert.equal(normalize("example.com"), "https://example.com/");
  assert.equal(normalize("localhost:3000"), "http://localhost:3000/");
  assert.equal(normalize("127.0.0.1:3000"), "http://127.0.0.1:3000/");
  assert.equal(normalize("example.com:8080"), "https://example.com:8080/");
  assert.match(normalize("hello world"), /search\?q=hello%20world/);
  assert.throws(() => normalize("javascript:alert(1)"));
  assert.throws(() => normalize("https://user:pass@example.com"));
});
test("initial workspace has a selected tab", () => {
  const s = initial();
  assert.ok(s.workspaces[0].tabs.some((t) => t.id === s.workspaces[0].active));
  assert.equal(s.workspaces[0].tabs[0].url, "atom://new");
  assert.equal(normalize("atom://react"), "atom://new");
});
test("search uses the selected provider", () => {
  assert.equal(
    normalize("hello world", "bing"),
    "https://www.bing.com/search?q=hello%20world",
  );
  assert.equal(
    normalize("hello world", "yandex"),
    "https://yandex.ru/search/?text=hello%20world",
  );
  assert.match(normalize("hello", "unknown"), /^https:\/\/www\.google\.com/);
});
