const defaults = Object.freeze({
  sidebarMode: "full",
  sidebarLastMode: "full",
  sidebarWidth: 225,
  showAiPanel: true,
  showHomeButton: true,
  showBookmarksBar: false,
  startup: "restore",
  homeUrl: "atom://new",
  defaultZoom: 1,
  askDownload: true,
  downloadDir: "",
  doNotTrack: false,
  blockTrackers: false,
  httpsOnly: false,
  accentColor: "#2acbea",
  surfaceColor: "#19222e",
  wallpaper: "aurora",
  density: "comfortable",
  cornerRadius: 10,
  fontScale: 1,
  aiMode: "quick",
  aiNetworkMode: "local",
  aiTemperature: null,
  aiModeModels: {},
});

function webHome(value) {
  if (value === "atom://new") return value;
  const url = new URL(String(value));
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Укажите HTTP(S) адрес без учётных данных");
  return url.href;
}
function browserPatch(input) {
  const out = {};
  for (const key of [
    "showAiPanel",
    "showHomeButton",
    "showBookmarksBar",
    "askDownload",
    "doNotTrack",
    "blockTrackers",
    "httpsOnly",
  ])
    if (typeof input[key] === "boolean") out[key] = input[key];
  if (["full", "compact", "hidden"].includes(input.sidebarMode))
    out.sidebarMode = input.sidebarMode;
  if (["restore", "new", "home"].includes(input.startup))
    out.startup = input.startup;
  if (Number.isFinite(input.sidebarWidth))
    out.sidebarWidth = Math.round(
      Math.max(180, Math.min(380, input.sidebarWidth)),
    );
  if (Number.isFinite(input.defaultZoom))
    out.defaultZoom =
      Math.round(Math.max(0.5, Math.min(2, input.defaultZoom)) * 10) / 10;
  if (typeof input.homeUrl === "string")
    out.homeUrl = webHome(input.homeUrl.trim());
  for (const key of ["accentColor", "surfaceColor"])
    if (/^#[0-9a-f]{6}$/i.test(input[key] || ""))
      out[key] = input[key].toLowerCase();
  if (["aurora", "solid", "grid", "glow"].includes(input.wallpaper))
    out.wallpaper = input.wallpaper;
  if (["compact", "comfortable", "spacious"].includes(input.density))
    out.density = input.density;
  if (Number.isFinite(input.cornerRadius))
    out.cornerRadius = Math.round(
      Math.max(0, Math.min(20, input.cornerRadius)),
    );
  if (Number.isFinite(input.fontScale))
    out.fontScale =
      Math.round(Math.max(0.9, Math.min(1.3, input.fontScale)) * 10) / 10;
  if (["quick", "research", "code"].includes(input.aiMode))
    out.aiMode = input.aiMode;
  if (["local", "external"].includes(input.aiNetworkMode))
    out.aiNetworkMode = input.aiNetworkMode;
  if (
    input.aiTemperature === null ||
    (Number.isFinite(input.aiTemperature) &&
      input.aiTemperature >= 0 &&
      input.aiTemperature <= 2)
  )
    out.aiTemperature = input.aiTemperature;
  if (input.aiModeModels && typeof input.aiModeModels === "object") {
    out.aiModeModels = Object.fromEntries(
      ["quick", "research", "code"]
        .filter((key) => typeof input.aiModeModels[key] === "string")
        .map((key) => [key, input.aiModeModels[key].trim().slice(0, 100)]),
    );
  }
  return out;
}
const trackers = [
  "doubleclick.net",
  "googlesyndication.com",
  "google-analytics.com",
  "analytics.google.com",
  "connect.facebook.net",
  "hotjar.com",
  "segment.io",
  "mixpanel.com",
  "scorecardresearch.com",
];
function localHost(host) {
  if (
    ["localhost", "[::1]"].includes(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  )
    return true;
  const parts = host.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  )
    return false;
  const [a, b] = parts;
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254)
  );
}
function networkDecision(details, settings) {
  let url;
  try {
    url = new URL(details.url);
  } catch {
    return {};
  }
  const host = url.hostname.toLowerCase();
  if (
    settings.blockTrackers &&
    details.resourceType !== "mainFrame" &&
    trackers.some((d) => host === d || host.endsWith("." + d))
  )
    return { cancel: true };
  if (settings.httpsOnly && url.protocol === "http:" && !localHost(host)) {
    url.protocol = "https:";
    return { redirectURL: url.href };
  }
  return {};
}
module.exports = {
  defaults,
  browserPatch,
  webHome,
  networkDecision,
  localHost,
};
