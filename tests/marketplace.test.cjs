const test = require("node:test");
const assert = require("node:assert/strict");
const {
  storeListingId,
  storeId,
  storeListing,
  storeSearch,
} = require("../src/store-links.cjs");
const { normalize, tab } = require("../src/core.cjs");
const catalog = require("../src/marketplace-catalog.json");
test("marketplace is a local navigable page", () => {
  assert.equal(normalize("atom://marketplace"), "atom://marketplace");
  assert.equal(tab("atom://marketplace").title, "Магазин расширений");
});
test("store links recognize real detail pages and reject spoofed URLs", () => {
  const id = "a".repeat(32);
  assert.equal(storeListingId(storeListing(id)), id);
  assert.equal(
    storeListingId("https://chrome.google.com/webstore/detail/example/" + id),
    id,
  );
  assert.equal(
    storeListingId("https://chromewebstore.google.com/search/" + id),
    "",
  );
  assert.equal(
    storeListingId(
      "https://chromewebstore.google.com.evil.example/detail/" + id,
    ),
    "",
  );
  assert.equal(
    storeListingId("https://user@chromewebstore.google.com/detail/" + id),
    "",
  );
  assert.equal(storeId(id), id);
  assert.match(storeSearch("React tools"), /search\/React%20tools$/);
});
test("catalog contains unique valid store IDs and local icons", () => {
  assert.ok(catalog.length >= 5);
  assert.equal(new Set(catalog.map((x) => x.id)).size, catalog.length);
  for (const x of catalog) {
    assert.match(x.id, /^[a-p]{32}$/);
    assert.match(x.icon, /^data:image\/png;base64,/);
    assert.ok(x.name && x.category && x.description);
  }
});
