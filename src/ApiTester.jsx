import React, { useEffect, useState } from "react";

export function ApiTester() {
  const [method, M] = useState("GET"),
    [url, U] = useState(""),
    [headers, H] = useState("{}"),
    [body, B] = useState(""),
    [result, R] = useState(null),
    [error, E] = useState(""),
    [busy, T] = useState(false);
  useEffect(
    () => () => {
      window.atom.send("httpCancel").catch(() => {});
    },
    [],
  );
  async function send(e) {
    e.preventDefault();
    if (busy) return;
    T(true);
    E("");
    R(null);
    try {
      R(await window.atom.send("httpRequest", { method, url, headers, body }));
    } catch (e) {
      E(e.message);
    } finally {
      T(false);
    }
  }
  return (
    <div className="settings apiTester">
      <form onSubmit={send}>
        <label>
          Метод
          <select value={method} onChange={(e) => M(e.target.value)}>
            {["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].map(
              (m) => (
                <option key={m}>{m}</option>
              ),
            )}
          </select>
        </label>
        <label>
          URL
          <input
            type="url"
            required
            value={url}
            onChange={(e) => U(e.target.value)}
            placeholder="https://api.example.com"
          />
        </label>
        <label>
          Заголовки в JSON
          <textarea value={headers} onChange={(e) => H(e.target.value)} />
        </label>
        {!["GET", "HEAD"].includes(method) && (
          <label>
            Тело запроса
            <textarea value={body} onChange={(e) => B(e.target.value)} />
          </label>
        )}
        {busy ? (
          <button type="button" onClick={() => window.atom.send("httpCancel")}>
            Отменить запрос
          </button>
        ) : (
          <button>Отправить {method}</button>
        )}
      </form>
      {error && <p className="error">{error}</p>}
      {result && (
        <section>
          <h3>
            Ответ {result.status} {result.statusText}
          </h3>
          <details>
            <summary>Заголовки ответа</summary>
            <pre>{JSON.stringify(result.headers, null, 2)}</pre>
          </details>
          <pre>{result.body}</pre>
          {result.truncated && <p>Ответ ограничен 1 МБ.</p>}
        </section>
      )}
    </div>
  );
}
