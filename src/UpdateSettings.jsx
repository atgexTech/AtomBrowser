import React from "react";
import { RefreshCw, RotateCw, ExternalLink } from "lucide-react";

export function UpdateSettings({ update, act }) {
  if (!update) return <p>Проверка обновлений недоступна в тестовом режиме.</p>;
  const busy = ["checking", "downloading"].includes(update.state);
  return (
    <section className="updateSettings">
      <div className="updateVersion">
        <RefreshCw size={22} />
        <div>
          <b>Atom Browser {update.current}</b>
          <small>Windows x64 · {update.repository}</small>
        </div>
      </div>
      <label className="settingToggle">
        <span>
          <b>Автоматические обновления</b>
          <small>
            Проверять GitHub при запуске и каждые 6 часов. Готовое обновление
            установится при следующем запуске.
          </small>
        </span>
        <input
          type="checkbox"
          checked={update.auto}
          disabled={!update.canInstall}
          onChange={(e) => act("updateAuto", { enabled: e.target.checked })}
        />
      </label>
      <div className="updateStatus" role="status">
        <b>{update.message || "Проверка ещё не выполнялась"}</b>
        {update.version && <span>Версия {update.version}</span>}
        {update.state === "downloading" && (
          <progress max="100" value={update.progress}>
            {update.progress}%
          </progress>
        )}
      </div>
      {!update.canInstall && (
        <p>Автоматическая установка доступна в переносимой Windows-сборке.</p>
      )}
      <div className="settingActions">
        <button disabled={busy} onClick={() => act("updateCheck")}>
          <RefreshCw size={16} /> Проверить сейчас
        </button>
        {update.state === "ready" && (
          <button onClick={() => act("updateInstall")}>
            <RotateCw size={16} /> Перезапустить и обновить
          </button>
        )}
        {update.releaseUrl && (
          <button onClick={() => act("new", { url: update.releaseUrl })}>
            <ExternalLink size={16} /> О релизе
          </button>
        )}
      </div>
      <small>
        Пакет проверяется по SHA-256 перед установкой. Предыдущая папка браузера
        сохраняется рядом как резервная копия.
      </small>
    </section>
  );
}
