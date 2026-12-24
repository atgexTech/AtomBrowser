import React, { useMemo, useState } from "react";
import { History, Search, Trash2, ExternalLink } from "lucide-react";
import { SiteIcon, iconFor } from "./SiteIcon";
import historyTools from "./history.cjs";

function titleFor(entry) {
  if (entry.title && entry.title !== entry.url) return entry.title;
  try {
    return new URL(entry.url).hostname.replace(/^www\./, "");
  } catch {
    return entry.url;
  }
}
export function HistoryPage({ entries, icons, act, navigate, privateTab }) {
  const [query, Q] = useState(""),
    [range, R] = useState("all");
  const groups = useMemo(
    () => historyTools.groupHistory(historyTools.filterHistory(entries, query)),
    [entries, query],
  );
  return (
    <section className="historyPage">
      <div className="historyHeading">
        <div className="historyHeadingIcon">
          <History size={26} />
        </div>
        <div>
          <h1>История</h1>
          <p>Посещения в текущем пространстве</p>
        </div>
      </div>
      {privateTab ? (
        <p>История недоступна в приватной вкладке.</p>
      ) : (
        <>
          <div className="historyToolbar">
            <label className="historySearch">
              <Search size={18} />
              <input
                value={query}
                onChange={(e) => Q(e.target.value)}
                placeholder="Поиск по истории"
                aria-label="Поиск по истории"
              />
            </label>
            <div className="historyClear">
              <select
                aria-label="Период очистки"
                value={range}
                onChange={(e) => R(e.target.value)}
              >
                <option value="hour">За час</option>
                <option value="day">За сутки</option>
                <option value="week">За неделю</option>
                <option value="all">За всё время</option>
              </select>
              <button
                disabled={!entries.length}
                onClick={() => act("historyClear", { range })}
              >
                <Trash2 size={16} /> Очистить
              </button>
            </div>
          </div>
          {!groups.length && (
            <div className="historyEmpty">
              <History size={28} />
              <b>{query ? "Ничего не найдено" : "История пока пуста"}</b>
              <span>
                {query
                  ? "Попробуйте другой запрос."
                  : "Здесь появятся посещённые страницы."}
              </span>
            </div>
          )}
          {groups.map((group) => (
            <section className="historyGroup" key={group.key}>
              <h2>{group.label}</h2>
              <div className="historyRows">
                {group.entries.map((entry) => (
                  <article
                    className="historyRow"
                    key={entry.id || entry.url + entry.at}
                  >
                    <time dateTime={new Date(entry.at).toISOString()}>
                      {new Date(entry.at).toLocaleTimeString("ru-RU", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                    <button
                      className="historyVisit"
                      onClick={(e) =>
                        e.ctrlKey || e.metaKey
                          ? act("new", { url: entry.url })
                          : navigate(entry.url)
                      }
                      title={entry.url}
                    >
                      <span className="historyIcon">
                        <SiteIcon
                          url={entry.url}
                          icon={iconFor(entry.url, icons)}
                          size={20}
                        />
                      </span>
                      <span className="historyText">
                        <b>{titleFor(entry)}</b>
                        <small>{entry.url}</small>
                      </span>
                    </button>
                    <button
                      className="historyAction"
                      title="Открыть в новой вкладке"
                      aria-label="Открыть в новой вкладке"
                      onClick={() => act("new", { url: entry.url })}
                    >
                      <ExternalLink size={16} />
                    </button>
                    <button
                      className="historyAction"
                      title="Удалить запись"
                      aria-label="Удалить запись"
                      onClick={() => act("historyRemove", { id: entry.id })}
                    >
                      <Trash2 size={16} />
                    </button>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </section>
  );
}
