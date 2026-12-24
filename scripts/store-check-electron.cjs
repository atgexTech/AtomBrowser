const { app, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const ext = require("../src/extensions.cjs");
const root = process.env.ATOM_STORE_CHECK_DIR;
if (!root || !path.basename(root).startsWith("atom-store-check-"))
  throw Error("Нет временного профиля");
const id = process.argv[2];
app.setPath("userData", root);
app.whenReady().then(async () => {
  try {
    const bundle = await ext.downloadStore(
      ext.storeId(id),
      process.versions.chrome,
    );
    const dir = path.join(root, "unpacked");
    fs.mkdirSync(dir);
    ext.unpackZip(bundle.archive, dir);
    const manifest = ext.readManifest(dir);
    manifest.key = bundle.key;
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
    const ses = session.fromPartition("persist:store-check");
    const loaded = await ses.extensions.loadExtension(dir);
    if (loaded.id !== bundle.id)
      throw Error("ID загруженного расширения не совпадает");
    console.log("Загружено:", loaded.name, loaded.id, manifest.version);
    ses.extensions.removeExtension(loaded.id);
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
