const esbuild = require("esbuild");
const fs = require("node:fs");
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
