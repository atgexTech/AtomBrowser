const { randomUUID } = require("node:crypto");
const engines = require("./search-engines.json");
const { defaults, localHost } = require("./browser-settings.cjs");
const { seedShortcuts } = require("./shortcuts.cjs");
const home = "atom://new";

function normalize(input, engine = "google") {
  const s = String(input || "").trim();
  if (!s || s === home || s === "atom://react") return home;
  if (
    [
      "atom://plan",
      "atom://marketplace",
      "atom://history",
      "atom://downloads",
    ].includes(s)
  )
    return s;
  if (/^https?:\/\//i.test(s)) {
    const url = new URL(s);
    if (url.username || url.password)
      throw Error("URL с учетными данными запрещён");
    return url.href;
  }
  if (/^(localhost|\[::1\]|[\w-]+(?:\.[\w-]+)+)(?::\d+)?(?:[/?#]|$)/i.test(s)) {
    const local = localHost(new URL("http://" + s).hostname.toLowerCase());
    return normalize((local ? "http://" : "https://") + s, engine);
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(s))
    throw Error("Разрешены только HTTP и HTTPS");
  return (engines[engine] || engines.google).url + encodeURIComponent(s);
}

function tab(url = home) {
  if (url === "atom://react") url = home;
  let title =
    url === home
      ? "Новая вкладка"
      : url === "atom://plan"
        ? "План на неделю"
        : url === "atom://history"
          ? "История"
          : url === "atom://downloads"
            ? "Загрузки"
            : url === "atom://marketplace"
              ? "Магазин расширений"
              : url;
  if (/^https?:/.test(url)) {
    try {
      title = new URL(url).hostname.replace(/^www\./, "");
    } catch {}
  }
  return { id: randomUUID(), url, title, pinned: false, group: "" };
}

function initial() {
  const first = tab();
  const state = {
    version: 1,
    workspaces: [
      {
        id: randomUUID(),
        name: "Основное",
        color: "#9c8cff",
        tabs: [first],
        active: first.id,
        shortcuts: [],
      },
    ],
    settings: {
      ...defaults,
      theme: "dark",
      searchEngine: "google",
      endpoint: "https://api.openai.com/v1",
      model: "gpt-4o",
      context: false,
    },
  };
  seedShortcuts(state.workspaces[0]);
  return state;
}

module.exports = { home, normalize, tab, initial, engines };
