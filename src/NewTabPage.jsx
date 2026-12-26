import React, { useMemo, useRef, useState } from "react";
import { ArrowRight, Plus, Search, Settings2 } from "lucide-react";
import engines from "./search-engines.json";
import { SiteIcon, iconFor } from "./SiteIcon";

export function NewTabPage({
  workspace,
  settings,
  history = [],
  bookmarks = [],
  privateTab,
  navigate,
  manage,
  importData,
}) {
  const [query, Q] = useState("");
  const [focused, F] = useState(false);
  const [selected, S] = useState(-1);
  const input = useRef(null);
  const engine = engines[settings.searchEngine] || engines.google;
  const icons = workspace.siteIcons || {};
  const shortcuts = privateTab ? [] : workspace.shortcuts || [];
  const recent = useMemo(() => {
    if (privateTab) return [];
    const seen = new Set();
    return history
      .filter((item) => {
        try {
          const origin = new URL(item.url).origin;
          if (!/^https?:/.test(item.url) || seen.has(origin)) return false;
          seen.add(origin);
          return true;
        } catch {
          return false;
        }
      })
      .slice(0, 8);
  }, [history, privateTab]);
  const matches = useMemo(() => {
    if (privateTab || !query.trim()) return [];
    const seen = new Set(),
      q = query.trim().toLowerCase();
    return [...bookmarks, ...history]
      .filter((item) => {
        if (
          !item.url ||
          seen.has(item.url) ||
          !((item.title || "") + " " + item.url).toLowerCase().includes(q)
        )
          return false;
        seen.add(item.url);
        return true;
      })
      .slice(0, 5);
  }, [query, history, bookmarks, privateTab]);
  const tiles = shortcuts.length ? shortcuts : recent;
  function submit(e) {
    e.preventDefault();
    if (selected >= 0 && matches[selected]) navigate(matches[selected].url);
    else if (query.trim()) navigate(query.trim());
  }
  return (
    <div className="startPage">
      <div className="startContent">
        <div className="startMark" aria-hidden="true">
          <img src="atom-logo.png" alt="" />
        </div>
        <h1>{privateTab ? "Приватная вкладка" : "Новая вкладка"}</h1>
        <p>
          {privateTab
            ? "История этой вкладки не сохраняется"
            : "Поиск в интернете и быстрый доступ"}
        </p>
        <div className="startSearchWrap">
          <form className="startSearch" onSubmit={submit}>
            <Search size={22} />
            <input
              ref={input}
              autoFocus
              value={query}
              placeholder={`Поиск через ${engine.name} или адрес сайта`}
              onFocus={() => F(true)}
              onBlur={() => setTimeout(() => F(false), 150)}
              onChange={(e) => {
                Q(e.target.value);
                S(-1);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && matches.length) {
                  e.preventDefault();
                  S((x) => (x + 1) % matches.length);
                }
                if (e.key === "ArrowUp" && matches.length) {
                  e.preventDefault();
                  S((x) => (x <= 0 ? matches.length - 1 : x - 1));
                }
                if (e.key === "Escape") {
                  F(false);
                  S(-1);
                }
              }}
            />
            <button type="submit" title="Искать">
              <ArrowRight size={20} />
            </button>
          </form>
          {focused && matches.length > 0 && (
            <div className="startSuggestions">
              {matches.map((item, i) => (
                <button
                  key={item.url}
                  className={selected === i ? "highlight" : ""}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => navigate(item.url)}
                >
                  <SiteIcon
                    url={item.url}
                    icon={iconFor(item.url, icons)}
                    size={18}
                  />
                  <span>
                    {item.title || item.url}
                    <small>{item.url}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="startEngine">Поисковая система · {engine.name}</div>
        {!privateTab && (
          <button className="startImport" onClick={importData}>
            Импортировать закладки или проект
          </button>
        )}
        {!privateTab && (
          <section className="startLinks">
            <div className="startLinksHead">
              <h2>{shortcuts.length ? "Быстрые ссылки" : "Недавние сайты"}</h2>
              <button onClick={manage} title="Настроить быстрые ссылки">
                <Settings2 size={16} />
              </button>
            </div>
            <div className="startTiles">
              {tiles.map((item) => (
                <button
                  className="startTile"
                  key={item.url}
                  onClick={() => navigate(item.url)}
                >
                  <span>
                    <SiteIcon
                      url={item.url}
                      icon={iconFor(item.url, icons)}
                      size={25}
                    />
                  </span>
                  <small>
                    {item.name || item.title || new URL(item.url).hostname}
                  </small>
                </button>
              ))}
              <button className="startTile" onClick={manage}>
                <span>
                  <Plus size={24} />
                </span>
                <small>Добавить</small>
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
