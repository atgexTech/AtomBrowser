const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { zipSync, strToU8 } = require("fflate");
test(
  "Windows helper swaps a validated package and rejects traversal",
  { skip: process.platform !== "win32" },
  () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "atom-helper-test-"));
    const install = path.join(root, "Browser"),
      updates = path.join(root, "updates"),
      archive = path.join(updates, "package.zip");
    fs.mkdirSync(install);
    fs.mkdirSync(updates);
    fs.writeFileSync(path.join(install, "Atom Browser.exe"), "old");
    fs.writeFileSync(
      path.join(install, "Uninstall Atom Browser.exe"),
      "uninstaller",
    );
    const files = {
      "Atom Browser.exe": strToU8("new"),
      "resources/app/package.json": strToU8(
        JSON.stringify({ name: "atom-browser", version: "0.6.1" }),
      ),
      "resources/app/src/main.cjs": strToU8("main"),
      "resources/app/dist/index.html": strToU8("html"),
    };
    function run(content) {
      const bytes = Buffer.from(zipSync(content));
      fs.writeFileSync(archive, bytes);
      fs.writeFileSync(path.join(updates, "pending.json"), "{}");
      const sha = crypto.createHash("sha256").update(bytes).digest("hex");
      return spawnSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          path.resolve(__dirname, "../src/update-helper.ps1"),
          "-InstallDir",
          install,
          "-Archive",
          archive,
          "-Sha256",
          sha,
          "-Version",
          "0.6.1",
          "-UpdatesDir",
          updates,
          "-ParentPid",
          "0",
          "-NoRestart",
        ],
        { encoding: "utf8", timeout: 60000 },
      );
    }
    try {
      const bad = run({ ...files, "../escape.txt": strToU8("bad") });
      assert.notEqual(bad.status, 0);
      assert.equal(
        fs.readFileSync(path.join(install, "Atom Browser.exe"), "utf8"),
        "old",
      );
      assert.equal(fs.existsSync(path.join(root, "escape.txt")), false);
      const good = run(files);
      assert.equal(
        good.status,
        0,
        good.stderr ||
          (fs.existsSync(path.join(updates, "failure.json"))
            ? fs.readFileSync(path.join(updates, "failure.json"), "utf8")
            : ""),
      );
      assert.equal(
        fs.readFileSync(path.join(install, "Atom Browser.exe"), "utf8"),
        "new",
      );
      const applied = JSON.parse(
        fs.readFileSync(path.join(updates, "applied.json"), "utf8"),
      );
      assert.equal(
        fs.readFileSync(
          path.join(install, "Uninstall Atom Browser.exe"),
          "utf8",
        ),
        "uninstaller",
      );
      assert.equal(
        fs.readFileSync(path.join(applied.backup, "Atom Browser.exe"), "utf8"),
        "old",
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);

test(
  "Windows helper applies a differential package while preserving unchanged files",
  { skip: process.platform !== "win32" },
  () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "atom-delta-test-"));
    const install = path.join(root, "Browser");
    const updates = path.join(root, "updates");
    const archive = path.join(updates, "package.zip");
    const baseVersion = "1.1.1";
    const targetVersion = "1.1.2";
    const changedFiles = {
      "resources/app/package.json": JSON.stringify({
        name: "atom-browser",
        version: targetVersion,
      }),
      "resources/app/src/main.cjs": "updated-main",
      "resources/app/src/new.cjs": "new-file",
    };
    const manifestFiles = Object.entries(changedFiles).map(([file, value]) => {
      const bytes = Buffer.from(value);
      return {
        path: file,
        size: bytes.length,
        sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
      };
    });
    const packageFiles = Object.fromEntries(
      Object.entries(changedFiles).map(([file, value]) => [
        file,
        strToU8(value),
      ]),
    );
    const bytes = Buffer.from(
      zipSync({
        "atom-update.json": strToU8(
          JSON.stringify({
            format: 1,
            baseVersion,
            targetVersion,
            files: manifestFiles,
            deleted: ["resources/app/src/remove.cjs"],
          }),
        ),
        ...packageFiles,
      }),
    );
    fs.mkdirSync(path.join(install, "resources/app/src"), { recursive: true });
    fs.mkdirSync(path.join(install, "resources/app/dist"), { recursive: true });
    fs.mkdirSync(updates, { recursive: true });
    fs.writeFileSync(path.join(install, "Atom Browser.exe"), "stable-electron");
    fs.writeFileSync(
      path.join(install, "Uninstall Atom Browser.exe"),
      "uninstaller",
    );
    fs.writeFileSync(
      path.join(install, "resources/app/package.json"),
      JSON.stringify({ name: "atom-browser", version: baseVersion }),
    );
    fs.writeFileSync(
      path.join(install, "resources/app/src/main.cjs"),
      "old-main",
    );
    fs.writeFileSync(
      path.join(install, "resources/app/src/remove.cjs"),
      "remove-me",
    );
    fs.writeFileSync(
      path.join(install, "resources/app/dist/index.html"),
      "html",
    );
    fs.writeFileSync(
      path.join(install, "resources/app/src/unchanged.cjs"),
      "keep-me",
    );
    fs.mkdirSync(updates, { recursive: true });
    fs.writeFileSync(archive, bytes);
    const sha = crypto.createHash("sha256").update(bytes).digest("hex");
    try {
      const result = spawnSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          path.resolve(__dirname, "../src/update-helper.ps1"),
          "-InstallDir",
          install,
          "-Archive",
          archive,
          "-Sha256",
          sha,
          "-Version",
          targetVersion,
          "-BaseVersion",
          baseVersion,
          "-UpdatesDir",
          updates,
          "-ParentPid",
          "0",
          "-NoRestart",
        ],
        { encoding: "utf8", timeout: 60000 },
      );
      assert.equal(
        result.status,
        0,
        result.stderr ||
          (fs.existsSync(path.join(updates, "failure.json"))
            ? fs.readFileSync(path.join(updates, "failure.json"), "utf8")
            : result.stdout),
      );
      assert.equal(
        fs.readFileSync(path.join(install, "Atom Browser.exe"), "utf8"),
        "stable-electron",
      );
      assert.equal(
        fs.readFileSync(
          path.join(install, "resources/app/src/main.cjs"),
          "utf8",
        ),
        "updated-main",
      );
      assert.equal(
        fs.readFileSync(
          path.join(install, "resources/app/src/unchanged.cjs"),
          "utf8",
        ),
        "keep-me",
      );
      assert.equal(
        fs.readFileSync(
          path.join(install, "resources/app/src/new.cjs"),
          "utf8",
        ),
        "new-file",
      );
      assert.equal(
        fs.existsSync(path.join(install, "resources/app/src/remove.cjs")),
        false,
      );
      assert.equal(
        fs.readFileSync(
          path.join(install, "Uninstall Atom Browser.exe"),
          "utf8",
        ),
        "uninstaller",
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
