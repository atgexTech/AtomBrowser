import React, { useEffect, useState } from "react";

export function KnowledgePanel({
  workspaceId,
  canSavePage,
  onExcerpt,
  onOpen,
}) {
  const [docs, D] = useState([]),
    [query, Q] = useState(""),
    [results, R] = useState(null),
    [model, M] = useState("text-embedding-3-small"),
    [semantic, S] = useState(false),
    [busy, B] = useState(false),
    [error, E] = useState("");
  const send = (type, data) => window.atom.send(type, data);
  async function refresh() {
    D(await send("knowledgeList"));
  }
  useEffect(() => {
    refresh().catch((e) => E(e.message));
  }, [workspaceId]);
  async function run(type, data) {
    B(true);
    E("");
    try {
      const result = await send(type, data);
      if (type === "knowledgeSearch") R(result);
      else {
        await refresh();
        R(null);
      }
    } catch (e) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  return (
    <div className="knowledgePanel">
      <p>
        Документы хранятся локально в текущем пространстве. Поиск по словам
        работает без AI.
      </p>
      <div className="knowledgeActions">
        <button disabled={busy} onClick={() => run("knowledgeImport")}>
          Импорт файлов
        </button>
        <button
          disabled={busy || !canSavePage}
          onClick={() => run("knowledgePage")}
        >
          Сохранить текущую страницу
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) run("knowledgeSearch", { query, semantic, model });
        }}
      >
        <input
          placeholder="Поиск по базе знаний"
          value={query}
          onChange={(e) => Q(e.target.value)}
        />
        <button disabled={busy || !query.trim()}>Найти</button>
      </form>
      <details>
        <summary>Семантический поиск</summary>
        <p>
          Индексация отправляет текст выбранного документа провайдеру из
          настроек AI. Семантический поиск отправляет ему запрос. Возможна
          оплата API.
        </p>
        <label>
          Модель embeddings{" "}
          <input value={model} onChange={(e) => M(e.target.value)} />
        </label>
        <label>
          <input
            type="checkbox"
            checked={semantic}
            onChange={(e) => S(e.target.checked)}
          />{" "}
          Использовать embeddings для поиска
        </label>
      </details>
      {error && <p role="alert">{error}</p>}
      {results && (
        <section>
          <h3>Результаты</h3>
          {!results.length && <p>Ничего не найдено.</p>}
          {results.map((r) => (
            <article key={r.id + ":" + r.part}>
              <b>
                {r.name} · фрагмент {r.part + 1}
              </b>
              <p>{r.text}</p>
              <div className="knowledgeActions">
                <button onClick={() => onExcerpt(r)}>Добавить в чат</button>
                {r.source && (
                  <button onClick={() => onOpen(r.source)}>
                    Открыть источник
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      )}
      <section>
        <h3>Документы · {docs.length}</h3>
        {!docs.length && (
          <p>Добавьте TXT, MD, CSV, JSON или текущую страницу.</p>
        )}
        {docs.map((d) => (
          <article key={d.id}>
            <b>{d.name}</b>
            <small>
              {d.parts} фрагментов {d.indexed ? "· индекс создан" : ""}
            </small>
            <div className="knowledgeActions">
              <button
                disabled={busy || !model.trim()}
                onClick={() => run("knowledgeIndex", { id: d.id, model })}
              >
                Отправить на индексацию
              </button>
              <button
                disabled={busy}
                onClick={() => run("knowledgeDelete", { id: d.id })}
              >
                Удалить
              </button>
            </div>
          </article>
        ))}
      </section>
      {busy && <p>Выполняется…</p>}
    </div>
  );
}
