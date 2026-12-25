const esbuild = require("esbuild");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
execFileSync(
  process.env.CARGO || "cargo",
  ["build", "--locked", "--release", "-p", "atom-auth-client"],
  {
    cwd: root,
    stdio: "inherit",
  },
);
const executable =
  "atom-auth-client" + (process.platform === "win32" ? ".exe" : "");
const target = path.join(root, "target", "release", executable);
const nativeDir = path.join(root, "release", "native");
fs.mkdirSync(nativeDir, { recursive: true });
fs.copyFileSync(target, path.join(nativeDir, executable));
fs.mkdirSync("dist", { recursive: true });
esbuild.buildSync({
  entryPoints: ["src/ui.jsx"],
  bundle: true,
  outfile: "dist/ui.js",
  platform: "browser",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
fs.copyFileSync("src/index.html", "dist/index.html");
for (const name of ["atom-logo.png", "atom-logo.ico"])
  fs.copyFileSync("src/assets/" + name, "dist/" + name);
