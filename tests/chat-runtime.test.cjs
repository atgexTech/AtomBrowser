const test = require("node:test");
const assert = require("node:assert/strict");
const chat = require("../src/chat-runtime.cjs");
const { exportTheme, importTheme } = require("../src/appearance.cjs");
const { defaults, browserPatch } = require("../src/browser-settings.cjs");

test("legacy conversations migrate and remain isolated between threads", () => {
  const w = { conversations: [{ role: "user", content: "Hello" }] };
  const first = chat.ensureThreads(w);
  assert.equal(first.messages[0].content, "Hello");
  const second = chat.newThread(w);
  w.conversations.push({ role: "user", content: "Second" });
  assert.notEqual(first.id, second.id);
  chat.selectThread(w, first.id);
  assert.equal(w.conversations.length, 1);
  assert.equal(second.messages[0].content, "Second");
  assert.throws(() => chat.selectThread(w, "missing"));
});
test("attachments and context are bounded and modes affect requests", () => {
  const files = chat.attachments(
    Array.from({ length: 8 }, (_, i) => ({
      name: String(i),
      text: "x".repeat(12000),
    })),
  );
  assert.equal(
    files.reduce((n, f) => n + f.text.length, 0),
    24000,
  );
  assert.ok(files.length <= 4);
  const result = chat.requestMessages(
    [{ role: "user", content: "Question", attachments: files }],
    "code",
    "Page",
  );
  assert.match(result[0].content, /разработкой/);
  assert.match(result[1].content, /Page/);
  assert.match(result[2].content, /Файл 0/);
});
test("theme round trip excludes unrelated settings and validates values", () => {
  const theme = exportTheme({
    ...defaults,
    accentColor: "#ABCDEF",
    endpoint: "secret",
  });
  assert.equal(theme.accentColor, "#abcdef");
  assert.equal(theme.endpoint, undefined);
  assert.equal(importTheme(theme).accentColor, "#abcdef");
  assert.throws(() => importTheme({ format: "other" }));
  const patch = browserPatch({
    accentColor: "bad",
    cornerRadius: 500,
    fontScale: 0,
    aiTemperature: 3,
    aiModeModels: { code: " model ", other: "x" },
  });
  assert.equal(patch.accentColor, undefined);
  assert.equal(patch.cornerRadius, 20);
  assert.equal(patch.fontScale, 0.9);
  assert.equal(patch.aiTemperature, undefined);
  assert.deepEqual(patch.aiModeModels, { code: "model" });
});
test("AI responses support streaming, final events and JSON", async () => {
  const updates = [];
  const stream = new Response(
    'data: {"choices":[{"delta":{"content":"Привет"}}]}\n\ndata: {"choices":[{"delta":{"content":"!"}}]}',
    { headers: { "content-type": "text/event-stream" } },
  );
  assert.equal(
    await chat.readChatResponse(stream, (t) => updates.push(t)),
    "Привет!",
  );
  assert.deepEqual(updates, ["Привет", "Привет!"]);
  const json = new Response(
    JSON.stringify({ choices: [{ message: { content: "Answer" } }] }),
    { headers: { "content-type": "application/json" } },
  );
  assert.equal(await chat.readChatResponse(json), "Answer");
  await assert.rejects(
    () => chat.readChatResponse(new Response("data: invalid\n\n")),
    /Некорректный/,
  );
});
