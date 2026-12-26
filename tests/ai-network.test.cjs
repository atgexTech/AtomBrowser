const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseAiEndpoint,
  validateAiUrl,
  createAiRequest,
  aiFetch,
} = require("../src/ai-network.cjs");

test("local AI mode accepts only explicit loopback endpoints", () => {
  for (const endpoint of [
    "http://localhost:1234/v1",
    "http://127.0.0.1:1234/v1",
    "http://[::1]:1234/v1",
  ])
    assert.doesNotThrow(() =>
      validateAiUrl(parseAiEndpoint(endpoint), "local"),
    );
  for (const endpoint of [
    "https://api.example.com/v1",
    "http://192.168.1.5:1234/v1",
    "http://127.0.0.2:1234/v1",
  ])
    assert.throws(() => validateAiUrl(parseAiEndpoint(endpoint), "local"));
});

test("external AI mode requires HTTPS and invalid endpoint fields are rejected", () => {
  assert.doesNotThrow(() =>
    validateAiUrl(parseAiEndpoint("https://api.example.com/v1"), "external"),
  );
  assert.throws(() =>
    validateAiUrl(parseAiEndpoint("http://api.example.com/v1"), "external"),
  );
  for (const endpoint of [
    "file:///etc/passwd",
    "https://user:pass@example.com/v1",
    "https://example.com/v1?token=secret",
    "https://example.com/v1#fragment",
  ])
    assert.throws(() => parseAiEndpoint(endpoint));
});

test("the final Request is checked and cannot redirect or use an arbitrary route", async () => {
  const request = createAiRequest(
    "http://127.0.0.1:1234/v1",
    "local",
    "/chat/completions",
    { method: "POST", body: "{}", redirect: "follow" },
  );
  assert.equal(request.url, "http://127.0.0.1:1234/v1/chat/completions");
  assert.equal(request.redirect, "error");
  assert.throws(() =>
    createAiRequest("http://127.0.0.1:1234/v1", "local", "/admin"),
  );

  let sent;
  await aiFetch(
    async (finalRequest) => {
      sent = finalRequest;
      return new Response("ok");
    },
    "https://api.example.com/v1",
    "external",
    "/embeddings",
    { method: "POST", body: "{}" },
  );
  assert.equal(sent.url, "https://api.example.com/v1/embeddings");
  assert.equal(sent.redirect, "error");
  await assert.rejects(() =>
    aiFetch(
      async () => new Response("should not send"),
      "https://api.example.com/v1",
      "local",
      "/embeddings",
      {
        method: "POST",
        body: "{}",
      },
    ),
  );
});
