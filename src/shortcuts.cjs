const defaults = [
  { name: "Instagram", url: "https://www.instagram.com/" },
  { name: "Spotify", url: "https://open.spotify.com/" },
  { name: "Telegram", url: "https://web.telegram.org/" },
  { name: "YouTube", url: "https://www.youtube.com/" },
  { name: "WhatsApp", url: "https://web.whatsapp.com/" },
  { name: "Discord", url: "https://discord.com/app" },
  { name: "Gmail", url: "https://mail.google.com/" },
];
function host(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}
function seedShortcuts(workspace) {
  if (workspace.shortcutsSeedVersion >= 1) return;
  const links = Array.isArray(workspace.shortcuts) ? workspace.shortcuts : [];
  const hosts = new Set(links.map((x) => host(x.url)));
  workspace.shortcuts = [
    ...links,
    ...defaults.filter((x) => !hosts.has(host(x.url))).map((x) => ({ ...x })),
  ];
  workspace.shortcutsSeedVersion = 1;
}
function sanitizeShortcuts(input) {
  const result = [],
    seen = new Set();
  for (const item of (Array.isArray(input) ? input : []).slice(0, 40)) {
    try {
      const url = new URL(item.url);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        seen.has(url.href)
      )
        continue;
      seen.add(url.href);
      result.push({
        url: url.href,
        name: String(item.name || url.hostname)
          .trim()
          .slice(0, 40),
      });
    } catch {}
  }
  return result;
}
module.exports = { defaults, host, seedShortcuts, sanitizeShortcuts };
