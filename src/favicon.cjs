const TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/svg+xml",
]);
const LIMIT = 65536;

function originOf(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.origin : "";
  } catch {
    return "";
  }
}

async function loadFavicon(session, candidates, pageOrigin) {
  for (const candidate of (candidates || []).slice(0, 4)) {
    try {
      if (typeof candidate !== "string" || candidate.length > LIMIT * 1.4)
        continue;
      const data = /^data:([^;,]+);base64,([a-z0-9+/=]+)$/i.exec(candidate);
      if (
        data &&
        TYPES.has(data[1].toLowerCase()) &&
        Buffer.from(data[2], "base64").length <= LIMIT
      )
        return "data:" + data[1].toLowerCase() + ";base64," + data[2];
      const url = new URL(candidate);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        !pageOrigin ||
        url.origin !== pageOrigin
      )
        continue;
      const response = await session.fetch(url.href, {
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok || !response.body) continue;
      let type = (response.headers.get("content-type") || "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      if (type === "application/octet-stream" && /\.ico$/i.test(url.pathname))
        type = "image/x-icon";
      if (!TYPES.has(type)) {
        await response.body.cancel();
        continue;
      }
      const reader = response.body.getReader(),
        chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > LIMIT) {
          await reader.cancel();
          break;
        }
        chunks.push(Buffer.from(value));
      }
      if (!size || size > LIMIT) continue;
      return (
        "data:" + type + ";base64," + Buffer.concat(chunks).toString("base64")
      );
    } catch {
      /* An unavailable icon must not interrupt navigation. */
    }
  }
  return "";
}

module.exports = { originOf, loadFavicon };
