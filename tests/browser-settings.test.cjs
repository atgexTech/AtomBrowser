const test = require("node:test");
const assert = require("node:assert/strict");
const {
  defaults,
  browserPatch,
  webHome,
  networkDecision,
} = require("../src/browser-settings.cjs");

test("browser settings validate values and clamp dimensions", () => {
  assert.equal(defaults.sidebarMode, "full");
  assert.equal(defaults.aiNetworkMode, "local");
  assert.deepEqual(
    browserPatch({
      sidebarMode: "compact",
      sidebarWidth: 999,
      defaultZoom: 0.1,
      doNotTrack: true,
      aiNetworkMode: "external",
      unknown: true,
    }),
    {
      sidebarMode: "compact",
      sidebarWidth: 380,
      defaultZoom: 0.5,
      doNotTrack: true,
      aiNetworkMode: "external",
    },
  );
  assert.equal(webHome("https://example.com"), "https://example.com/");
  assert.throws(() => webHome("file:///tmp/test"));
  assert.throws(() => webHome("https://user:pass@example.com"));
});

test("network privacy settings block known trackers and upgrade public HTTP", () => {
  const settings = { blockTrackers: true, httpsOnly: true };
  assert.deepEqual(
    networkDecision(
      { url: "https://a.doubleclick.net/x", resourceType: "script" },
      settings,
    ),
    { cancel: true },
  );
  assert.deepEqual(
    networkDecision(
      { url: "https://doubleclick.net/", resourceType: "mainFrame" },
      settings,
    ),
    {},
  );
  assert.deepEqual(networkDecision({ url: "http://example.com/" }, settings), {
    redirectURL: "https://example.com/",
  });
  for (const host of ["localhost", "127.0.0.1", "192.168.1.1", "[::1]"])
    assert.deepEqual(networkDecision({ url: `http://${host}/` }, settings), {});
});
