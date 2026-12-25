import React, { useMemo, useState } from "react";
import {
  Download,
  File,
  FolderOpen,
  Pause,
  Play,
  Search,
  Trash2,
  X,
} from "lucide-react";
import tools from "./downloads.cjs";

export function DownloadsPage({ entries = [], act }) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const result = new Map();
    for (const entry of entries) {
      if (
        !((entry.name || "") + " " + (entry.url || ""))
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      )
        continue;
      const date = new Date(entry.at);
      const label = Number.isFinite(date.getTime())
        ? date.toLocaleDateString("ru-RU", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })
        : "Без даты";
      if (!result.has(label)) result.set(label, []);
      result.get(label).push(entry);
    }
    return [...result];
  }, [entries, query]);
  return (
    <section className="downloadsPage">
      <div className="historyHeading">
        <div className="historyHeadingIcon">
          <Download size={26} />
        </div>
        <div>
          <h1>Загрузки</h1>
          <p>Файлы и текущие загрузки браузера</p>
        </div>
      </div>
      <div className="downloadsToolbar">
        <label>
          <Search size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по загрузкам"
          />
        </label>
        <button
          disabled={
            !entries.some((x) => !["progress", "paused"].includes(x.status))
          }
          onClick={() => act("downloadsClear")}
        >
          <Trash2 size={16} /> Очистить список
        </button>
      </div>
      {!groups.length && (
        <div className="historyEmpty">
          <Download size={28} />
          <b>{query ? "Ничего не найдено" : "Загрузок пока нет"}</b>
        </div>
      )}
      {groups.map(([label, items]) => (
        <section className="downloadGroup" key={label}>
          <h2>{label}</h2>
          {items.map((item) => {
            const active = ["progress", "paused"].includes(item.status);
            const percent = tools.progressPercent(item.received, item.total);
            let host = "";
            try {
              host = new URL(item.url).hostname;
            } catch {}
            return (
              <article className="downloadCard" key={item.id}>
                <div className="downloadFileIcon">
                  <File size={22} />
                </div>
                <div className="downloadDetails">
                  <b title={item.name}>{item.name || "Файл"}</b>
                  <small>{host || "Источник неизвестен"}</small>
                  <span>
                    {tools.downloadStatus(item.status)} ·{" "}
                    {active || item.status === "interrupted"
                      ? tools.formatBytes(item.received) +
                        " / " +
                        (item.total > 0
                          ? tools.formatBytes(item.total)
                          : "размер неизвестен")
                      : tools.formatBytes(item.received || item.total)}
                  </span>
                  {active && (
                    <>
                      <progress
                        max="100"
                        value={percent === null ? undefined : percent}
                      />
                      <small>
                        {percent === null ? "" : percent + "%"}
                        {item.status === "progress" && item.speed > 0
                          ? " · " + tools.formatBytes(item.speed) + "/с"
                          : ""}
                      </small>
                    </>
                  )}
                </div>
                <div className="downloadActions">
                  {item.status === "completed" && (
                    <button
                      title="Показать в папке"
                      aria-label="Показать в папке"
                      onClick={() => act("openDownload", { id: item.id })}
                    >
                      <FolderOpen size={18} />
                    </button>
                  )}
                  {active && item.canResume && (
                    <button
                      title={item.status === "paused" ? "Продолжить" : "Пауза"}
                      onClick={() =>
                        act("downloadControl", {
                          id: item.id,
                          action: item.status === "paused" ? "resume" : "pause",
                        })
                      }
                    >
                      {item.status === "paused" ? (
                        <Play size={18} />
                      ) : (
                        <Pause size={18} />
                      )}
                    </button>
                  )}
                  <button
                    title={active ? "Отменить загрузку" : "Удалить из списка"}
                    aria-label={
                      active ? "Отменить загрузку" : "Удалить из списка"
                    }
                    onClick={() =>
                      act(active ? "downloadControl" : "downloadRemove", {
                        id: item.id,
                        action: "cancel",
                      })
                    }
                  >
                    <X size={18} />
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      ))}
    </section>
  );
}
