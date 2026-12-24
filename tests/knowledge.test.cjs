const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  chunks,
  cosine,
  search,
  addDocument,
  knowledgeStore,
} = require("../src/knowledge.cjs");

test("knowledge chunks preserve text and search ranks relevant documents", () => {
  assert.ok(chunks("слово ".repeat(900)).every((part) => part.length <= 1800));
  const docs = [];
  addDocument(docs, "Первый", "Документация браузера и вкладок");
  addDocument(docs, "Второй", "Кошки и собаки");
  assert.equal(search(docs, "браузера")[0].name, "Первый");
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1], [1, 2]), 0);
  docs[1].indexKey = "test";
  docs[1].vectors = [[1, 0]];
  assert.equal(search(docs, "запрос", [1, 0], "test")[0].name, "Второй");
  assert.throws(() => addDocument(docs, "Пустой", ""));
});

test("knowledge storage is isolated by workspace", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atom-knowledge-test-"));
  try {
    const first = knowledgeStore(root, randomUUID()),
      second = knowledgeStore(root, randomUUID());
    const docs = [];
    addDocument(docs, "Заметка", "Текст");
    first.write(docs);
    assert.equal(first.read()[0].name, "Заметка");
    assert.deepEqual(second.read(), []);
    assert.throws(() => knowledgeStore(root, "../escape"));
    first.remove();
    assert.deepEqual(first.read(), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
