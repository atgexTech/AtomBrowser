function browserUserAgent(platform, chromiumVersion) {
  const platformToken =
    platform === "win32"
      ? "Windows NT 10.0; Win64; x64"
      : platform === "darwin"
        ? "Macintosh; Intel Mac OS X 10_15_7"
        : "X11; Linux x86_64";
  const version = /^\d+(?:\.\d+){0,3}/.exec(String(chromiumVersion || ""))?.[0];
  if (!version) throw new Error("Не удалось определить версию Chromium");
  return `Mozilla/5.0 (${platformToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`;
}

module.exports = { browserUserAgent };
