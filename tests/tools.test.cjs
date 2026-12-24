const test = require("node:test");
const assert = require("node:assert/strict");
const { validateStep, parsePlan } = require("../src/agent-tools.cjs");
const { requestHttp } = require("../src/http-client.cjs");
const { importBookmarks, exportBookmarks } = require("../src/bookmarks.cjs");

test("agent plans accept only registered tools and valid arguments", () => {
  const steps = parsePlan(
    '{"steps":[{"tool":"open_url","args":{"url":"https://example.com"}},{"tool":"list_tabs","args":{}}]}',
  );
  assert.equal(steps[0].args.url, "https://example.com/");
  assert.equal(steps[1].tool, "list_tabs");
  assert.throws(() => validateStep({ tool: "run_command", args: {} }));
  assert.throws(() =>
    validateStep({ tool: "open_url", args: { url: "file:///etc/passwd" } }),
  );
  assert.throws(() => parsePlan('{"steps":[]}'));
});
test("bookmark HTML round-trips safely and ignores non-web links", () => {
  const links = [{ url: "https://example.com/?a=1&b=2", title: 'A & "B"' }];
  assert.deepEqual(importBookmarks(exportBookmarks(links)), links);
  assert.equal(
    importBookmarks('<a href="javascript:alert(1)">bad</a>').length,
    0,
  );
});
test("HTTP client validates URLs and does not follow redirects", async () => {
  const original = global.fetch;
  try {
    let options;
    global.fetch = async (_, opts) => {
      options = opts;
      return new Response("ok", { status: 200 });
    };
    const result = await requestHttp({
      url: "https://example.com",
      method: "POST",
      headers: '{"Content-Type":"text/plain"}',
      body: "hello",
    });
    assert.equal(result.body, "ok");
    assert.equal(options.redirect, "manual");
    assert.equal(options.body, "hello");
    await assert.rejects(() => requestHttp({ url: "file:///tmp/test" }));
  } finally {
    global.fetch = original;
  }
});
