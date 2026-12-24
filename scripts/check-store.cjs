const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "atom-store-check-"));
try {
  const result = spawnSync(
    require("electron"),
    [
      path.join(__dirname, "store-check-electron.cjs"),
      process.argv[2] || "fmkadmapgofadopljbjfkapdkoienihi",
      "--disable-gpu",
    ],
    {
      env: { ...process.env, ATOM_STORE_CHECK_DIR: root },
      stdio: "inherit",
      timeout: 60000,
    },
  );
  if (result.error) console.error(result.error.message);
  process.exitCode = result.status ?? 1;
} finally {
  if (
    path.dirname(root) === path.resolve(os.tmpdir()) &&
    path.basename(root).startsWith("atom-store-check-")
  ) {
    try {
      fs.rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
      });
    } catch (e) {
      console.warn("Не удалось удалить временный профиль:", root, e.message);
    }
  }
}
