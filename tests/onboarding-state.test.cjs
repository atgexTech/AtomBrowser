const test = require("node:test");
const assert = require("node:assert/strict");
const { initialOnboardingStatus } = require("../src/onboarding-state.cjs");

test("only a clean first profile gets onboarding and smoke stays unobstructed", () => {
  assert.equal(initialOnboardingStatus({ hasStateFile: false }), "needed");
  assert.equal(initialOnboardingStatus({ hasStateFile: true }), "complete");
  assert.equal(
    initialOnboardingStatus({ hasStateFile: true, savedStatus: "needed" }),
    "needed",
  );
  assert.equal(
    initialOnboardingStatus({ hasStateFile: false, savedStatus: "complete" }),
    "complete",
  );
  assert.equal(
    initialOnboardingStatus({ hasStateFile: false, smoke: true }),
    "complete",
  );
});
