async function requestHttp(input, signal) {
  const url = new URL(String(input.url || ""));
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Нужен HTTP(S) URL без учётных данных");
  const method = String(input.method || "GET").toUpperCase();
  if (
    !["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(
      method,
    )
  )
    throw Error("Метод не поддерживается");
  let headers;
  try {
    headers = new Headers(JSON.parse(input.headers || "{}"));
  } catch {
    throw Error("Заголовки должны быть JSON-объектом");
  }
  const body = ["GET", "HEAD"].includes(method)
    ? undefined
    : String(input.body || "").slice(0, 1000000);
  const response = await fetch(url.href, {
    method,
    headers,
    body,
    signal,
    redirect: "manual",
  });
  const reader = response.body?.getReader(),
    decoder = new TextDecoder();
  let text = "",
    size = 0,
    truncated = false;
  if (reader)
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 1000000) {
        truncated = true;
        await reader.cancel();
        break;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
  text += decoder.decode();
  return {
    status: response.status,
    statusText: response.statusText,
    headers: Object.fromEntries(response.headers),
    body: text,
    truncated,
  };
}
module.exports = { requestHttp };
