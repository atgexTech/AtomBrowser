const test = require("node:test");
const assert = require("node:assert/strict");
const security = require("../src/site-security.cjs");
const downloads = require("../src/downloads.cjs");
const { normalize } = require("../src/core.cjs");

test("certificate exceptions require an allowed error, exact origin and certificate", () => {
  const fingerprint = security.certificateFingerprint({ data: "test certificate" });
  const grant = { origin: "https://dev.example:8443", fingerprint };
  assert.equal(security.canOverride("ERR_CERT_AUTHORITY_INVALID", grant.origin, fingerprint), true);
  assert.equal(security.canOverride("ERR_CERT_REVOKED", grant.origin, fingerprint), false);
  assert.equal(security.canOverride("ERR_CERT_AUTHORITY_INVALID", "http://dev.example", fingerprint), false);
  assert.equal(security.matchesGrant(grant, grant.origin + "/page", fingerprint), true);
  assert.equal(security.matchesGrant(grant, "https://dev.example/", fingerprint), false);
  assert.equal(security.matchesGrant(grant, grant.origin, "different"), false);
  assert.equal(security.certificateFingerprint({}), "");
});

test("development addresses and explicit HTTP alternatives", () => {
  assert.equal(normalize("localhost:3000"), "http://localhost:3000/");
  assert.equal(normalize("app.local:8080"), "http://app.local:8080/");
  assert.equal(normalize("192.168.1.10:3000"), "http://192.168.1.10:3000/");
  assert.equal(normalize("[::1]:3000"), "http://[::1]:3000/");
  assert.equal(normalize("example.com"), "https://example.com/");
  assert.equal(security.httpAlternative("https://example.com:8443/a?q=1"), "http://example.com:8443/a?q=1");
  assert.equal(security.httpAlternative("https://user@example.com"), "");
});

test("download formatting handles unknown sizes and bounds progress", () => {
  assert.equal(downloads.progressPercent(100, 0), null);
  assert.equal(downloads.progressPercent(50, 100), 50);
  assert.equal(downloads.progressPercent(200, 100), 100);
  assert.equal(downloads.formatBytes(1024), "1 КБ");
  assert.equal(downloads.downloadStatus("completed"), "Завершено");
});
