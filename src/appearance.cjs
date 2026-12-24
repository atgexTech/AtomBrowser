const { browserPatch } = require("./browser-settings.cjs");
const fields = [
  "accentColor",
  "surfaceColor",
  "wallpaper",
  "density",
  "cornerRadius",
  "fontScale",
];
function appearancePatch(data) {
  const picked = Object.fromEntries(
    fields
      .filter((key) => Object.hasOwn(data || {}, key))
      .map((key) => [key, data[key]]),
  );
  const result = browserPatch(picked);
  if (["dark", "light", "system"].includes(data?.theme))
    result.theme = data.theme;
  return result;
}
function exportTheme(settings) {
  return { format: "atom-theme-1", ...appearancePatch(settings) };
}
function importTheme(data) {
  if (data?.format !== "atom-theme-1") throw Error("Неверный формат темы");
  const patch = appearancePatch(data);
  if (!Object.keys(patch).length)
    throw Error("Тема не содержит допустимых параметров");
  return patch;
}
module.exports = { appearancePatch, exportTheme, importTheme };
