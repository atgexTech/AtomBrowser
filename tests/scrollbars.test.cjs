const test = require("node:test");
const assert = require("node:assert/strict");
const { scrollbarCss } = require("../src/scrollbars.cjs");
test("scrollbars follow the theme and reject invalid CSS colors", () => {
  const dark = scrollbarCss({ accentColor: "#abcdef" }, true);
  const light = scrollbarCss({ accentColor: "#abcdef" }, false);
  assert.match(dark, /#abcdef/);
  assert.match(dark, /#526174/);
  assert.match(light, /#b5c3d1/);
  assert.match(dark, /forced-colors: none/);
  assert.doesNotMatch(
    scrollbarCss({ accentColor: "red; } * { display:none" }),
    /display:none/,
  );
});
