const fs = require("node:fs");
const path = require("node:path");
const { unzipSync, strFromU8 } = require("fflate");
const { downloadStore } = require("../src/extensions.cjs");
const file = path.join(__dirname, "../src/marketplace-catalog.json");
async function main() {
  const catalog = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const item of catalog) {
    if (item.icon) continue;
    try {
      const { archive } = await downloadStore(item.id, "140.0.0.0");
      const manifestFile = unzipSync(archive, {
        filter: (e) => e.name === "manifest.json" && e.originalSize < 1048576,
      })["manifest.json"];
      const manifest = JSON.parse(strFromU8(manifestFile));
      const icons = Object.entries(manifest.icons || {}).sort(
        (a, b) => Number(b[0]) - Number(a[0]),
      );
      const icon = icons.find(
        ([size, name]) =>
          Number(size) >= 32 &&
          Number(size) <= 256 &&
          typeof name === "string" &&
          /\.png$/i.test(name),
      );
      if (icon) {
        const bytes = unzipSync(archive, {
          filter: (e) => e.name === icon[1] && e.originalSize <= 131072,
        })[icon[1]];
        if (
          bytes &&
          Buffer.from(bytes)
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        )
          item.icon =
            "data:image/png;base64," + Buffer.from(bytes).toString("base64");
      }
      console.log(item.name, "verified", manifest.version, manifest.name);
    } catch (e) {
      console.error(item.name, e.message);
      process.exitCode = 1;
    }
  }
  fs.writeFileSync(file, JSON.stringify(catalog, null, 2) + "\n");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
