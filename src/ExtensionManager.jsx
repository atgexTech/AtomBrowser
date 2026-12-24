import React, { useState } from "react";
import { Puzzle, Pin, ExternalLink, Store } from "lucide-react";

export function ExtensionManager({ workspace, act }) {
  const [value, V] = useState(""),
    [busy, B] = useState(false);
  async function installStore(e) {
    e.preventDefault();
    if (!value.trim()) return;
    B(true);
    try {
      const result = await act("storeExtension", { value });
      if (result) V("");
    } finally {
      B(false);
    }
  }
  return (
    <div className="extensionManager">
      <p>
        Устанавливайте расширения из доверенных источников. Совместимость
        зависит от доступных API Electron.
      </p>
      <form onSubmit={installStore}>
        <label>
          Ссылка или ID Chrome Web Store
          <input
            value={value}
            onChange={(e) => V(e.target.value)}
            placeholder="https://chromewebstore.google.com/detail/…"
          />
        </label>
        <button disabled={busy || !value.trim()}>
          {busy ? "Загрузка…" : "Загрузить из магазина"}
        </button>
      </form>
      <small>
        При загрузке ID отправляется Google. Перед установкой появится список
        разрешений.
      </small>
      <div className="settingActions">
        <button onClick={() => act("marketplace")}>
          <Store size={15} /> Магазин расширений
        </button>
        <button
          onClick={() =>
            act("new", { url: "https://chromewebstore.google.com/" })
          }
        >
          <ExternalLink size={15} /> Открыть магазин
        </button>
        <button onClick={() => act("importExtension")}>
          Импорт CRX3 / ZIP
        </button>
        <button onClick={() => act("addExtension")}>Из папки</button>
      </div>
      <h3>Установленные · {(workspace.extensions || []).length}</h3>
      {!(workspace.extensions || []).length && <p>Расширений пока нет.</p>}
      {(workspace.extensions || []).map((x) => (
        <article key={x.id}>
          <div className="extensionTitle">
            <Puzzle size={20} />
            <b>{x.name}</b>
            <small>{x.version || ""}</small>
          </div>
          {x.error && <p role="alert">{x.error}</p>}
          {!!x.compatibility?.length && (
            <details>
              <summary>Совместимость</summary>
              <p>{x.compatibility.join(" · ")}</p>
            </details>
          )}
          <details>
            <summary>Разрешения и сведения</summary>
            <p>{(x.permissions || []).join(" · ") || "Не указаны"}</p>
            {x.storeId && <small>ID · {x.storeId}</small>}
          </details>
          <div className="settingActions">
            <button onClick={() => act("extensionToggle", { id: x.id })}>
              {x.enabled === false ? "Включить" : "Выключить"}
            </button>
            <button onClick={() => act("extensionPin", { id: x.id })}>
              <Pin size={14} /> {x.pinned ? "Открепить" : "Закрепить"}
            </button>
            {x.enabled !== false && (
              <button onClick={() => act("extensionPopup", { id: x.id })}>
                Открыть
              </button>
            )}
            <button onClick={() => act("removeExtension", { id: x.id })}>
              Удалить
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
