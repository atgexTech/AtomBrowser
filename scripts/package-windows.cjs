const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

async function packageWindows() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw Error("Сборка требует Windows x64");
  const root = path.resolve(__dirname, "..");
  const pkg = require("../package.json");
  const output = path.join(
    root,
    "release",
    `AtomBrowser-${pkg.version}-win-x64`,
  );
  if (fs.existsSync(output))
    throw Error("Каталог сборки уже существует: " + output);
  execFileSync(process.execPath, [path.join(root, "scripts", "build.cjs")], {
    cwd: root,
    stdio: "inherit",
  });
  const electronDist = path.dirname(require("electron"));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.cpSync(electronDist, output, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  fs.renameSync(
    path.join(output, "electron.exe"),
    path.join(output, "Atom Browser.exe"),
  );
  const { rcedit } = await import("rcedit");
  await rcedit(path.join(output, "Atom Browser.exe"), {
    icon: path.join(root, "src", "assets", "atom-logo.ico"),
    "file-version": pkg.version,
    "product-version": pkg.version,
    "version-string": {
      CompanyName: "Atgex",
      FileDescription: "Atom Browser",
      ProductName: "Atom Browser",
      LegalCopyright: "Atgex",
    },
  });
  const app = path.join(output, "resources", "app");
  fs.mkdirSync(path.join(app, "src"), { recursive: true });
  for (const name of fs.readdirSync(path.join(root, "src"))) {
    if (/\.(cjs|json|ps1)$/.test(name))
      fs.copyFileSync(
        path.join(root, "src", name),
        path.join(app, "src", name),
      );
  }
  fs.cpSync(path.join(root, "dist"), path.join(app, "dist"), {
    recursive: true,
  });
  fs.mkdirSync(path.join(output, "resources", "native"), { recursive: true });
  fs.copyFileSync(
    path.join(root, "release", "native", "atom-auth-client.exe"),
    path.join(output, "resources", "native", "atom-auth-client.exe"),
  );
  fs.mkdirSync(path.join(app, "node_modules"), { recursive: true });
  fs.cpSync(
    path.join(root, "node_modules", "fflate"),
    path.join(app, "node_modules", "fflate"),
    { recursive: true },
  );
  fs.writeFileSync(
    path.join(app, "package.json"),
    JSON.stringify(
      { name: pkg.name, version: pkg.version, main: pkg.main },
      null,
      2,
    ),
  );
  console.log("Готово: " + path.join(output, "Atom Browser.exe"));
}
packageWindows().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
