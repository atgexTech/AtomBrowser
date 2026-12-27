const { spawnSync } = require("node:child_process");
const electron = require("electron");
const result = spawnSync(electron, [".", "--disable-gpu"], {
  env: { ...process.env, ATOM_SMOKE: "1" },
  stdio: "inherit",
  timeout: 180000,
});
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
