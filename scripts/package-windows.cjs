const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const portableRuntimeDependencies = ["fflate", "ajv", "ajv-formats"];

function releaseRoot(
  root = path.resolve(__dirname, ".."),
  override = process.env.ATOM_RELEASE_ROOT,
) {
  return override ? path.resolve(root, override) : path.join(root, "release");
}

function runtimePackageRoot(name, from) {
  let resolved;
  try {
    resolved = require.resolve(name, { paths: [from] });
  } catch {
    throw Error("Не найдена runtime-зависимость: " + name);
  }
  let current = path.dirname(resolved);
  while (true) {
    const manifest = path.join(current, "package.json");
    if (fs.existsSync(manifest)) {
      try {
        if (JSON.parse(fs.readFileSync(manifest, "utf8")).name === name)
          return current;
      } catch {}
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw Error("Не удалось определить runtime-зависимость: " + name);
}

function copyRuntimePackage(root, app, name, seen = new Set(), from = root) {
  const source = runtimePackageRoot(name, from);
  const manifest = JSON.parse(
    fs.readFileSync(path.join(source, "package.json"), "utf8"),
  );
  const key = name + "@" + manifest.version;
  if (seen.has(key)) return;
  seen.add(key);
  for (const dependency of Object.keys(manifest.dependencies || {}))
    copyRuntimePackage(root, app, dependency, seen, source);
  const destination = path.join(app, "node_modules", ...name.split("/"));
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if (!fs.existsSync(destination))
    fs.cpSync(source, destination, { recursive: true });
}

async function packageWindows() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw Error("Сборка требует Windows x64");
  const root = path.resolve(__dirname, "..");
  const pkg = require("../package.json");
  const output = path.join(
    releaseRoot(root),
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
  const copiedRuntimePackages = new Set();
  for (const name of portableRuntimeDependencies)
    copyRuntimePackage(root, app, name, copiedRuntimePackages);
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
if (require.main === module)
  packageWindows().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });

module.exports = {
  copyRuntimePackage,
  packageWindows,
  portableRuntimeDependencies,
  releaseRoot,
  runtimePackageRoot,
};
