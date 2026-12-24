const test = require("node:test");
const assert = require("node:assert/strict");
const { originOf, loadFavicon } = require("../src/favicon.cjs");

test("favicon origins exclude non-web URLs", () => {
  assert.equal(originOf("https://example.com/path"), "https://example.com");
  assert.equal(originOf("file:///etc/passwd"), "");
});
test("favicon loader bounds data and rejects non-image responses", async () => {
  const session = {
    fetch: async (url) =>
      new Response(url.endsWith(".png") ? Buffer.from([1, 2, 3]) : "bad", {
        headers: {
          "content-type": url.endsWith(".png") ? "image/png" : "text/html",
        },
      }),
  };
  assert.equal(
    await loadFavicon(
      session,
      ["https://example.com/a.html", "https://example.com/a.png"],
      "https://example.com",
    ),
    "data:image/png;base64,AQID",
  );
  assert.equal(await loadFavicon(session, ["file:///tmp/icon.png"]), "");
});
