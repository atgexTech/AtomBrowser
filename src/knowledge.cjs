const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const MAX_TEXT = 250000;
const MAX_TOTAL = 4000000;
function chunks(text) {
  const clean = String(text).replace(/\r\n/g, "\n").trim();
  const result = [];
  for (let start = 0; start < clean.length;) {
    let end = Math.min(start + 1800, clean.length);
    if (end < clean.length) {
      const boundary = Math.max(
        clean.lastIndexOf("\n", end),
        clean.lastIndexOf(" ", end),
      );
      if (boundary > start + 1200) end = boundary;
    }
    result.push(clean.slice(start, end).trim());
    if (end === clean.length) break;
    start = end;
    while (start < clean.length && /\s/.test(clean[start])) start++;
  }
  return result.filter(Boolean);
}
function terms(text) {
  return (
    String(text)
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.map((word) => (word.length > 6 ? word.slice(0, 6) : word)) || []
  );
}
function cosine(a, b) {
  if (
    !Array.isArray(a) ||
    !Array.isArray(b) ||
    !a.length ||
    a.length !== b.length
  )
    return 0;
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] ** 2;
    bb += b[i] ** 2;
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}
function search(documents, query, vector, indexKey) {
  const queryTerms = [...new Set(terms(query))];
  if (!queryTerms.length) return [];
  const rows = [];
  for (const doc of documents) {
    for (let i = 0; i < doc.parts.length; i++) {
      const text = doc.parts[i];
      const words = terms(text),
        counts = new Map();
      for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
      let score = 0;
      for (const word of queryTerms)
        if (counts.has(word)) score += 1 + Math.log(counts.get(word));
      score /= Math.sqrt(Math.max(words.length, 1) / 100);
      if (vector && doc.indexKey === indexKey)
        score = cosine(vector, doc.vectors?.[i]);
      if (score > 0)
        rows.push({
          id: doc.id,
          part: i,
          name: doc.name,
          source: doc.source,
          text,
          score,
        });
    }
  }
  return rows.sort((a, b) => b.score - a.score).slice(0, 8);
}
function addDocument(documents, name, text, source = "") {
  text = String(text).trim();
  if (!text || text.length > MAX_TEXT)
    throw Error("Документ должен содержать от 1 до 250 000 символов");
  if (
    documents.reduce((n, d) => n + d.parts.join("\n").length, 0) + text.length >
      MAX_TOTAL ||
    documents.length >= 100
  )
    throw Error("Достигнут лимит базы знаний");
  const doc = {
    id: randomUUID(),
    name: String(name || "Документ").slice(0, 200),
    source,
    parts: chunks(text),
  };
  documents.push(doc);
  return doc;
}
function knowledgeStore(root, workspaceId) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      workspaceId,
    )
  )
    throw Error("Неверное пространство");
  const file = path.join(root, "knowledge", workspaceId + ".json");
  return {
    read() {
      return fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file, "utf8"))
        : [];
    },
    write(docs) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + ".tmp", JSON.stringify(docs));
      fs.renameSync(file + ".tmp", file);
    },
    remove() {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    },
  };
}
module.exports = { chunks, terms, cosine, search, addDocument, knowledgeStore };
