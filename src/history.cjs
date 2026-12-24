const ranges = { hour: 3600000, day: 86400000, week: 604800000, all: Infinity };
function historyCutoff(range, now = Date.now()) {
  if (!Object.hasOwn(ranges, range)) throw Error("Неизвестный период");
  return range === "all" ? -Infinity : now - ranges[range];
}
function filterHistory(entries, query = "") {
  const q = String(query).trim().toLocaleLowerCase();
  return (Array.isArray(entries) ? entries : [])
    .filter(
      (x) =>
        x &&
        typeof x.url === "string" &&
        /^https?:\/\//i.test(x.url) &&
        Number.isFinite(x.at) &&
        Math.abs(x.at) <= 8640000000000000 &&
        (!q ||
          (String(x.title || "") + " " + x.url)
            .toLocaleLowerCase()
            .includes(q)),
    )
    .sort((a, b) => b.at - a.at);
}
function groupHistory(entries, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const groups = new Map();
  for (const entry of entries) {
    const date = new Date(entry.at);
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const key = day.getTime();
    if (!groups.has(key))
      groups.set(key, {
        key,
        label:
          key === today.getTime()
            ? "Сегодня"
            : key === yesterday.getTime()
              ? "Вчера"
              : day.toLocaleDateString("ru-RU", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                }),
        entries: [],
      });
    groups.get(key).entries.push(entry);
  }
  return [...groups.values()];
}
module.exports = { historyCutoff, filterHistory, groupHistory };
