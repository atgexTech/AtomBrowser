const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { zipSync, strToU8 } = require("fflate");
const ext = require("../src/extensions.cjs");
const manifest = { manifest_version: 3, name: "Test", version: "1.0" };
function archive(extra = {}) {
  return Buffer.from(
    zipSync({ "manifest.json": strToU8(JSON.stringify(manifest)), ...extra }),
  );
}
function variable(n) {
  const out = [];
  do {
    const b = n & 127;
    n = Math.floor(n / 128);
    out.push(b | (n ? 128 : 0));
  } while (n);
  return Buffer.from(out);
}
function field(n, bytes) {
  return Buffer.concat([variable(n * 8 + 2), variable(bytes.length), bytes]);
}
function signedCrx(zip) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const key = publicKey.export({ type: "spki", format: "der" });
  const hash = crypto.createHash("sha256").update(key).digest().subarray(0, 16);
  const signed = field(1, hash),
    size = Buffer.alloc(4);
  size.writeUInt32LE(signed.length);
  const signature = crypto.sign(
    "sha256",
    Buffer.concat([Buffer.from("CRX3 SignedData\0"), size, signed, zip]),
    privateKey,
  );
  const header = Buffer.concat([
    field(2, Buffer.concat([field(1, key), field(2, signature)])),
    field(10000, signed),
  ]);
  const prefix = Buffer.alloc(12);
  prefix.write("Cr24");
  prefix.writeUInt32LE(3, 4);
  prefix.writeUInt32LE(header.length, 8);
  return Buffer.concat([prefix, header, zip]);
}
test("signed CRX3 verifies developer key and detects tampering", () => {
  const bytes = signedCrx(archive()),
    bundle = ext.unpackCrx(bytes);
  assert.match(bundle.id, /^[a-p]{32}$/);
  assert.ok(bundle.key);
  assert.throws(() => ext.unpackCrx(bytes, "a".repeat(32)), /ID/);
  const tampered = Buffer.from(bytes);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => ext.unpackCrx(tampered), /Подпись/);
});
test("ZIP extraction rejects unsafe paths and loads a manifest", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atom-ext-test-"));
  try {
    ext.unpackZip(archive({ "file.js": strToU8("hello") }), dir);
    assert.equal(ext.readManifest(dir).name, "Test");
    assert.throws(
      () => ext.unpackZip(archive({ "../escape.js": strToU8("bad") }), dir),
      /путь/,
    );
    assert.throws(() => ext.safeName("CON.txt"));
    assert.throws(() => ext.safeName("a\\b"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("store identifiers and URLs are restricted", () => {
  const id = "a".repeat(32);
  assert.equal(
    ext.storeId("https://chromewebstore.google.com/detail/test/" + id),
    id,
  );
  assert.equal(ext.storeId(id), id);
  assert.throws(() => ext.storeId("https://evil.example/" + id));
  assert.throws(() =>
    ext.storeId("http://chromewebstore.google.com/detail/" + id),
  );
});
test("localized extension names and limited APIs are surfaced", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atom-ext-test-"));
  try {
    const locale = path.join(dir, "_locales", "en");
    fs.mkdirSync(locale, { recursive: true });
    fs.writeFileSync(
      path.join(locale, "messages.json"),
      JSON.stringify({ appName: { message: "Example" } }),
    );
    assert.equal(
      ext.extensionName(dir, { name: "__MSG_appName__", default_locale: "en" }),
      "Example",
    );
    assert.equal(
      ext.extensionName(dir, {
        name: "__MSG_appName__",
        default_locale: "../en",
      }),
      "__MSG_appName__",
    );
    assert.deepEqual(
      ext.compatibilityNotes({ permissions: ["storage", "contextMenus"] }),
      ["API contextMenus может работать ограниченно"],
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
