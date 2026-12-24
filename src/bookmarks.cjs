const { normalize } = require("./core.cjs");
const { originOf } = require("./favicon.cjs");
const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function decodeHtml(s) {
  return String(s).replace(
    /&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi,
    (all, entity) => {
      const e = entity.toLowerCase(),
        named = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" };
      if (e in named) return named[e];
      const n = e.startsWith("#x")
        ? parseInt(e.slice(2), 16)
        : parseInt(e.slice(1), 10);
      return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    },
  );
}
function importBookmarks(html) {
  const result = [],
    seen = new Set();
  for (const match of String(html).matchAll(
    /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    try {
      const raw = decodeHtml(match[1] || match[2] || match[3] || "");
      if (!originOf(raw)) continue;
      const url = normalize(raw);
      if (seen.has(url)) continue;
      seen.add(url);
      result.push({
        url,
        title:
          decodeHtml(match[4].replace(/<[^>]*>/g, ""))
            .trim()
            .slice(0, 200) || url,
      });
      if (result.length >= 2000) break;
    } catch {}
  }
  return result;
}
function exportBookmarks(bookmarks) {
  const links = bookmarks
    .filter((x) => originOf(x.url))
    .map(
      (x) =>
        '    <DT><A HREF="' +
        escapeHtml(x.url) +
        '">' +
        escapeHtml(x.title || x.url) +
        "</A>",
    );
  return [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>Atom Bookmarks</TITLE>",
    "<H1>Atom Bookmarks</H1>",
    "<DL><p>",
    ...links,
    "</DL><p>",
  ].join("\n");
}
module.exports = { importBookmarks, exportBookmarks };
