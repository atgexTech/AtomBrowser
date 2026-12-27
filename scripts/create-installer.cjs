const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { releaseRoot } = require("./package-windows.cjs");
const root = path.resolve(__dirname, "..");
const { version } = require("../package.json");
const outputRoot = releaseRoot(root);
const app = path.join(outputRoot, `AtomBrowser-${version}-win-x64`);
if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("Windows x64 required");
if (!fs.existsSync(path.join(app, "Atom Browser.exe")))
  throw Error("Run npm run package:win first");
const cli = path.join(
  path.dirname(require.resolve("electron-builder/package.json")),
  "cli.js",
);
let configPath = path.join(root, "electron-builder.yml");
if (outputRoot !== path.join(root, "release")) {
  const relativeInstallers = path
    .relative(root, path.join(outputRoot, "installers"))
    .replaceAll("\\", "/");
  const customConfig = fs
    .readFileSync(configPath, "utf8")
    .replace(
      /^directories:\r?\n  output: release\/installers$/m,
      `directories:\n  output: ${relativeInstallers}`,
    );
  if (!customConfig.includes(`output: ${relativeInstallers}`))
    throw Error("Could not set isolated installer output directory");
  fs.mkdirSync(outputRoot, { recursive: true });
  configPath = path.join(outputRoot, "electron-builder.yml");
  fs.writeFileSync(configPath, customConfig);
}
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
    configPath,
    "--publish",
    "never",
  ],
  { cwd: root, stdio: "inherit" },
);
async function writeChecksum() {
  const installer = path.join(
    outputRoot,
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
