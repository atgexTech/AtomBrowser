const fs = require("node:fs");
const path = require("node:path");
const brands = {
  instagram: "E4405F",
  spotify: "1ED760",
  telegram: "26A5E4",
  youtube: "FF0000",
  whatsapp: "25D366",
  discord: "5865F2",
  gmail: "EA4335",
};
async function main() {
  const icons = {};
  for (const [name, color] of Object.entries(brands)) {
    const url =
      "https://raw.githubusercontent.com/simple-icons/simple-icons/14.15.0/icons/" +
      name +
      ".svg";
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw Error(name + ": HTTP " + res.status);
    const svg = await res.text(),
      match = /<path\s+d="([^"]+)"/.exec(svg);
    if (!match || match[1].length > 50000)
      throw Error("Некорректный значок " + name);
    icons[name] = { color: "#" + color, path: match[1] };
  }
  fs.writeFileSync(
    path.join(__dirname, "../src/service-icons.json"),
    JSON.stringify(icons, null, 2) + "\n",
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
