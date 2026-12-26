const AI_ROUTES = new Set(["/chat/completions", "/embeddings"]);

function parseAiEndpoint(value) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    throw Error("Укажите корректный адрес AI-провайдера");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error(
      "AI endpoint должен быть HTTP(S) без учётных данных и параметров",
    );
  return url;
}

function isLoopback(url) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(
    url.hostname.toLowerCase(),
  );
}

function validateAiUrl(value, mode) {
  const url =
    value instanceof URL ? new URL(value.href) : new URL(String(value));
  if (mode === "local") {
    if (!isLoopback(url) || !["http:", "https:"].includes(url.protocol))
      throw Error(
        "Режим «Только локальный AI» разрешает только localhost, 127.0.0.1 и ::1",
      );
  } else if (mode === "external") {
    if (url.protocol !== "https:")
      throw Error("Внешнему AI-провайдеру разрешён только HTTPS");
  } else {
    throw Error("Неизвестный режим сети AI");
  }
  if (url.username || url.password)
    throw Error("Учётные данные в адресе AI запрещены");
  return url;
}

function createAiRequest(endpoint, mode, route, init = {}) {
  if (!AI_ROUTES.has(route)) throw Error("Недопустимый маршрут AI-запроса");
  const base = parseAiEndpoint(endpoint);
  validateAiUrl(base, mode);
  const path = base.pathname.replace(/\/+$/, "") + route;
  base.pathname = path.startsWith("/") ? path : "/" + path;
  const request = new Request(base.href, { ...init, redirect: "error" });
  validateAiUrl(new URL(request.url), mode);
  if (request.redirect !== "error")
    throw Error("Перенаправления AI-запросов запрещены");
  return request;
}

async function aiFetch(fetcher, endpoint, mode, route, init = {}) {
  const request = createAiRequest(endpoint, mode, route, init);
  return fetcher(request);
}

module.exports = {
  AI_ROUTES,
  parseAiEndpoint,
  isLoopback,
  validateAiUrl,
  createAiRequest,
  aiFetch,
};
