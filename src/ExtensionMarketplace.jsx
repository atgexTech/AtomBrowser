import React, { useState } from "react";
import {
  Store,
  Search,
  ExternalLink,
  Download,
  Check,
  Puzzle,
  Settings,
} from "lucide-react";
import catalog from "./marketplace-catalog.json";
import links from "./store-links.cjs";

export function ExtensionMarketplace({ workspace, act, openManager }) {
  const [query, Q] = useState(""),
    [category, C] = useState("Все"),
    [busy, B] = useState("");
  const categories = ["Все", ...new Set(catalog.map((x) => x.category))];
  const filtered = catalog.filter(
    (x) =>
      (category === "Все" || x.category === category) &&
      (x.name + " " + x.description + " " + x.category)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const installed = new Set(
    (workspace.extensions || []).map((x) => x.storeId).filter(Boolean),
  );
  async function install(id) {
    if (busy) return;
    B(id);
    try {
      await act("storeExtension", { value: id });
    } finally {
      B("");
    }
  }
  function searchStore(e) {
    e?.preventDefault();
    act("new", { url: links.storeSearch(query) });
  }
  return (
    <section className="marketplace">
      <header className="marketHero">
        <div className="marketHeroIcon">
          <Store size={29} />
        </div>
        <div>
          <small>ATOM BROWSER</small>
          <h1>Магазин расширений</h1>
          <p>Подборка расширений Chrome и поиск по Chrome Web Store.</p>
        </div>
        <button onClick={openManager}>
          <Settings size={16} /> Управление
        </button>
      </header>
      <form className="marketSearch" onSubmit={searchStore}>
        <Search size={19} />
        <input
          value={query}
          onChange={(e) => Q(e.target.value)}
          placeholder="Поиск по подборке"
          aria-label="Поиск расширений"
        />
        <button type="submit">
          <ExternalLink size={16} /> Искать в Chrome Web Store
        </button>
      </form>
      <div className="marketCategories" aria-label="Категории">
        {categories.map((c) => (
          <button
            key={c}
            className={category === c ? "selected" : ""}
            onClick={() => C(c)}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="marketSectionTitle">
        <h2>Подборка</h2>
        <small>{filtered.length} расширений</small>
      </div>
      {!filtered.length && (
        <p>
          В подборке ничего не найдено. Попробуйте поиск в Chrome Web Store.
        </p>
      )}
      <div className="marketGrid">
        {filtered.map((x) => (
          <article className="marketCard" key={x.id}>
            <div className="marketCardHead">
              <div className="marketIcon">
                {x.icon ? <img src={x.icon} alt="" /> : <Puzzle size={25} />}
              </div>
              <div>
                <h3>{x.name}</h3>
                <small>{x.category}</small>
              </div>
            </div>
            <p>{x.description}</p>
            <div className="marketActions">
              <button
                className="marketInstall"
                disabled={!!busy || installed.has(x.id)}
                onClick={() => install(x.id)}
              >
                {installed.has(x.id) ? (
                  <>
                    <Check size={15} /> Установлено
                  </>
                ) : busy === x.id ? (
                  "Загрузка…"
                ) : (
                  <>
                    <Download size={15} /> Установить
                  </>
                )}
              </button>
              <button
                title="Страница в Chrome Web Store"
                aria-label={"Подробнее о " + x.name}
                onClick={() => act("new", { url: links.storeListing(x.id) })}
              >
                <ExternalLink size={16} />
              </button>
            </div>
          </article>
        ))}
      </div>
      <p className="marketNotice">
        Перед установкой проверьте разрешения. Совместимость зависит от API
        Electron. При загрузке пакета ID передаётся Google.
      </p>
    </section>
  );
}
