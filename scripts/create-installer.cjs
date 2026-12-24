const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const root = path.resolve(__dirname, "..");
const { version } = require("../package.json");
const app = path.join(root, "release", `AtomBrowser-${version}-win-x64`);
if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("Windows x64 required");
if (!fs.existsSync(path.join(app, "Atom Browser.exe")))
  throw Error("Run npm run package:win first");
const cli = path.join(
  path.dirname(require.resolve("electron-builder/package.json")),
  "cli.js",
);
execFileSync(
  process.execPath,
  [
    cli,
    "--win",
    "nsis",
    "--x64",
    "--prepackaged",
    app,
    "--config",
    path.join(root, "electron-builder.yml"),
    "--publish",
    "never",
  ],
  { cwd: root, stdio: "inherit" },
);
async function writeChecksum() {
  const installer = path.join(
    root,
    "release",
    "installers",
    `AtomBrowser-${version}-win-x64-Setup.exe`,
  );
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(installer)) hash.update(chunk);
  fs.writeFileSync(
    installer + ".sha256",
    hash.digest("hex") + "  " + path.basename(installer) + "\n",
  );
  console.log("Готово: " + installer);
}
writeChecksum().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
