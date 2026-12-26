const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  GitHubUpdater,
  versionOf,
  compareVersions,
  repository,
  releaseInfo,
  allowedDownload,
  hashFile,
  launchHelper,
} = require("../src/github-updater.cjs");
const repo = "atgexTech/AtomBrowser";
function release(bytes, version = "0.6.1") {
  const name = `AtomBrowser-${version}-win-x64.zip`;
  const url = `https://github.com/${repo}/releases/download/v${version}/${name}`;
  const digest = crypto.createHash("sha256").update(bytes).digest("hex");
  return {
    tag_name: "v" + version,
    draft: false,
    prerelease: false,
    assets: [
      {
        name,
        browser_download_url: url,
        state: "uploaded",
        size: bytes.length,
        digest: "sha256:" + digest,
      },
      {
        name: name + ".sha256",
        browser_download_url: url + ".sha256",
        state: "uploaded",
        size: 64 + 2 + name.length + 1,
      },
    ],
  };
}
test("release selection accepts only newer stable official assets", () => {
  assert.equal(versionOf("v1.2.3"), "1.2.3");
  assert.equal(versionOf("v1.2.3-beta"), "");
  assert.equal(compareVersions("0.10.0", "0.9.9"), 1);
  assert.equal(
    repository("https://github.com/atgexTech/AtomBrowser.git"),
    repo,
  );
  assert.throws(() => repository("https://evil.example/owner/repo"));
  const r = release(Buffer.from("zip"));
  assert.equal(releaseInfo(r, repo, "0.6.0").version, "0.6.1");
  assert.equal(releaseInfo(r, repo, "0.6.1"), null);
  assert.equal(releaseInfo({ ...r, prerelease: true }, repo, "0.6.0"), null);
  r.assets[0].browser_download_url = "https://evil.example/package.zip";
  assert.throws(() => releaseInfo(r, repo, "0.6.0"));
  assert.equal(
    allowedDownload(
      new URL("https://release-assets.githubusercontent.com/file"),
    ),
    true,
  );
  assert.equal(
    allowedDownload(new URL("https://github.com.evil.example/file")),
    false,
  );
});
test("download, persist, recheck and apply only a verified package", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atom-update-test-"));
  const bytes = Buffer.from("test update archive"),
    r = release(bytes);
  const sum = crypto.createHash("sha256").update(bytes).digest("hex");
  const states = [];
  let launched;
  const fetcher = async (url) => {
    if (url.startsWith("https://api.github.com/")) return Response.json(r);
    if (url.endsWith(".sha256"))
      return new Response(sum + "  " + r.assets[0].name + "\n");
    return new Response(bytes);
  };
  try {
    const helper = path.join(dir, "source.ps1");
    fs.writeFileSync(helper, "test");
    const u = new GitHubUpdater({
      repo,
      current: "0.6.0",
      dir,
      canInstall: true,
      installDir: "C:\\Atom",
      helperSource: helper,
      fetcher,
      onChange: (s) => states.push(s.state),
      launch: async (args) => {
        launched = args;
      },
    });
    assert.equal(u.status().auto, false);
    u.setAuto(true);
    await u.check();
    assert.equal(u.status().state, "ready");
    assert.ok(states.includes("checking") && states.includes("downloading"));
    assert.equal(await hashFile(u.archive), sum);
    assert.equal((await u.pending()).version, "0.6.1");
    assert.equal(await u.applyOnStartup(), true);
    assert.equal(launched.sha256, sum);
    fs.writeFileSync(u.archive, "tampered");
    assert.equal(await u.pending(), null);
    await assert.rejects(() => u.applyPending());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("invalid checksum and failed installs never become ready automatically", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atom-update-test-"));
  const bytes = Buffer.from("zip"),
    r = release(bytes);
  try {
    const u = new GitHubUpdater({
      repo,
      current: "0.6.0",
      dir,
      canInstall: true,
      fetcher: async (url) =>
        url.startsWith("https://api.github.com/")
          ? Response.json(r)
          : new Response(url.endsWith(".sha256") ? "0".repeat(64) : bytes),
    });
    await u.check();
    assert.equal(u.status().state, "error");
    assert.equal(await u.pending(), null);
    fs.writeFileSync(u.failureFile, JSON.stringify({ version: "0.6.1" }));
    await u.check();
    assert.match(u.status().message, /Предыдущая/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("legacy updater preferences do not silently enable unsigned auto-install", () => {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), "atom-update-policy-test-"),
  );
  try {
    fs.writeFileSync(
      path.join(dir, "settings.json"),
      JSON.stringify({ auto: true }),
    );
    const u = new GitHubUpdater({
      repo,
      current: "1.0.0",
      dir,
      canInstall: true,
    });
    assert.equal(u.status().auto, false);
    assert.equal(u.status().channel, "controlled-beta");
    assert.equal(u.status().publisherSignatureVerified, false);
    u.setAuto(true);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(dir, "settings.json"))),
      {
        policyVersion: 2,
        auto: true,
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test(
  "update helper handoff survives an immediate PowerShell exit",
  { skip: process.platform !== "win32" },
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atom-launch-test-"));
    const params = `param(
  [string]$InstallDir,
  [string]$Archive,
  [string]$Sha256,
  [string]$Version,
  [string]$UpdatesDir,
  [int]$ParentPid,
  [string]$Handshake
)
`;
    const args = {
      installDir: "C:\\Atom",
      archive: path.join(dir, "package.zip"),
      sha256: "a".repeat(64),
      version: "1.0.1",
      updatesDir: dir,
      pid: 0,
    };
    try {
      const handoff = path.join(dir, "handoff.ps1");
      fs.writeFileSync(
        handoff,
        params +
          "[System.IO.File]::WriteAllText($Handshake, 'ready')\nexit 0\n",
      );
      await assert.doesNotReject(() =>
        launchHelper({ ...args, helper: handoff }),
      );

      const noHandoff = path.join(dir, "no-handoff.ps1");
      fs.writeFileSync(noHandoff, params + "exit 0\n");
      await assert.rejects(
        () => launchHelper({ ...args, helper: noHandoff }),
        /до подтверждения запуска/,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);
