import React, { useEffect, useState } from "react";
import {
  Keyboard,
  Palette,
  House,
  Search,
  Shield,
  Download,
  KeyRound,
  Sparkles,
  RefreshCw,
  BarChart3,
  Info,
  UserRound,
} from "lucide-react";
import engines from "./search-engines.json";
import { AppearanceDesigner } from "./AppearanceDesigner";
import { UpdateSettings } from "./UpdateSettings";
import { LocalMetricsSettings } from "./LocalMetricsSettings";

const sections = [
  ["appearance", "Внешний вид", Palette],
  ["startup", "Запуск и главная", House],
  ["search", "Поиск", Search],
  ["privacy", "Приватность", Shield],
  ["downloads", "Загрузки", Download],
  ["permissions", "Разрешения сайтов", KeyRound],
  ["keyboard", "Горячие клавиши", Keyboard],
  ["ai", "AI Workspace", Sparkles],
  ["updates", "Обновления", RefreshCw],
  ["metrics", "Локальные метрики", BarChart3],
  ["about", "О браузере", Info],
  ["account", "Atgex аккаунт", UserRound],
];

export function BrowserSettings({
  settings: s,
  act,
  open,
  onPanel,
  tab,
  workspace,
  update,
  localMetrics,
  account,
  onImport,
  initialSection = "appearance",
}) {
  const [section, S] = useState(initialSection),
    [homeUrl, U] = useState(s.homeUrl === "atom://new" ? "" : s.homeUrl),
    [homeError, E] = useState(""),
    [clearRange, R] = useState("all"),
    [history, H] = useState(true),
    [cookies, C] = useState(false),
    [cache, K] = useState(true),
    [confirm, F] = useState(false);
  const set = (key, value) => act("settings", { [key]: value });
  const toggle = (key, label, description) => (
    <label className="settingToggle">
      <span>
        <b>{label}</b>
        <small>{description}</small>
      </span>
      <input
        type="checkbox"
        checked={!!s[key]}
        onChange={(e) => {
          set(key, e.target.checked);
          if (key === "showAiPanel") onPanel(e.target.checked);
        }}
      />
    </label>
  );
  return (
    <div className="browserSettings">
      <nav>
        {sections.map(([id, name, Icon]) => (
          <button
            key={id}
            className={section === id ? "chosen" : ""}
            onClick={() => {
              S(id);
              F(false);
            }}
          >
            <Icon size={18} />
            {name}
          </button>
        ))}
      </nav>
      <div className="settingsContent">
        <h3>{sections.find(([id]) => id === section)[1]}</h3>
        {section === "appearance" && (
          <>
            <label className="settingField">
              Тема
              <select
                value={s.theme}
                onChange={(e) => set("theme", e.target.value)}
              >
                <option value="system">Как в системе</option>
                <option value="dark">Тёмная</option>
                <option value="light">Светлая</option>
              </select>
            </label>
            <label className="settingField">
              Левая панель
              <select
                value={s.sidebarMode}
                onChange={(e) => set("sidebarMode", e.target.value)}
              >
                <option value="full">Полная</option>
                <option value="compact">Компактная</option>
                <option value="hidden">Скрыта</option>
              </select>
            </label>
            <label className="settingField">
              Ширина панели · {s.sidebarWidth} px
              <input
                type="range"
                min="180"
                max="380"
                step="5"
                value={s.sidebarWidth}
                onChange={(e) => set("sidebarWidth", Number(e.target.value))}
              />
            </label>
            <small>
              Панель можно растянуть за правую границу. Ctrl+Shift+S скрывает и
              показывает её.
            </small>
            <label className="settingField">
              Масштаб страниц
              <select
                value={s.defaultZoom}
                onChange={(e) => set("defaultZoom", Number(e.target.value))}
              >
                {Array.from({ length: 16 }, (_, i) => (i + 5) / 10).map((v) => (
                  <option key={v} value={v}>
                    {Math.round(v * 100)}%
                  </option>
                ))}
              </select>
            </label>
            {toggle(
              "showHomeButton",
              "Кнопка главной страницы",
              "Показывать на панели адреса",
            )}
            {toggle(
              "showBookmarksBar",
              "Панель закладок",
              "Показывать закладки под адресной строкой",
            )}
            {toggle(
              "showAiPanel",
              "Панель AI",
              "Показывать панель при запуске",
            )}
            <AppearanceDesigner settings={s} act={act} />
          </>
        )}
        {section === "startup" && (
          <>
            <label className="settingField">
              При запуске
              <select
                value={s.startup}
                onChange={(e) => set("startup", e.target.value)}
              >
                <option value="restore">Восстановить сессию</option>
                <option value="new">Новая вкладка</option>
                <option value="home">Главная страница</option>
              </select>
            </label>
            <p>
              Главная страница открывается кнопкой на панели и при выбранном
              режиме запуска.
            </p>
            <button
              className="settingButton"
              onClick={() => {
                U("");
                E("");
                set("homeUrl", "atom://new");
              }}
            >
              Использовать новую вкладку
            </button>
            <button className="settingButton" onClick={() => onImport?.()}>
              Импортировать закладки или проект
            </button>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const url = new URL(homeUrl);
                  if (!["http:", "https:"].includes(url.protocol))
                    throw Error();
                  const result = await set("homeUrl", url.href);
                  E(result ? "" : "Проверьте адрес");
                } catch {
                  E("Введите полный HTTP(S) адрес");
                }
              }}
            >
              <label className="settingField">
                Адрес главной страницы
                <input
                  placeholder="https://example.com"
                  value={homeUrl}
                  onChange={(e) => U(e.target.value)}
                />
              </label>
              <button className="settingButton">Сохранить адрес</button>
            </form>
            <small>
              Текущая главная страница ·{" "}
              {s.homeUrl === "atom://new" ? "Новая вкладка" : s.homeUrl}
            </small>
            {homeError && <p role="alert">{homeError}</p>}
          </>
        )}
        {section === "search" && (
          <>
            <label className="settingField">
              Поисковая система
              <select
                value={s.searchEngine}
                onChange={(e) => set("searchEngine", e.target.value)}
              >
                {Object.entries(engines).map(([id, engine]) => (
                  <option key={id} value={id}>
                    {engine.name}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Используется в адресной строке, новой вкладке и поиске выделенного
              текста.
            </p>
          </>
        )}
        {section === "privacy" && (
          <>
            {toggle(
              "doNotTrack",
              "Не отслеживать",
              "Отправлять сайтам заголовок DNT",
            )}
            {toggle(
              "blockTrackers",
              "Блокировать известные трекеры",
              "Блокировать запросы к небольшой встроенной группе доменов",
            )}
            {toggle(
              "httpsOnly",
              "Предпочитать HTTPS",
              "Переводить HTTP-запросы на HTTPS, кроме локальных адресов",
            )}
            <button
              className="settingButton"
              onClick={() => open("Приватность")}
            >
              Разрешения и данные сайтов
            </button>
            <h4>Очистка данных пространства</h4>
            <label>
              <input
                type="checkbox"
                checked={history}
                onChange={(e) => H(e.target.checked)}
              />{" "}
              История
            </label>
            <label>
              <input
                type="checkbox"
                checked={cookies}
                onChange={(e) => C(e.target.checked)}
              />{" "}
              Cookies и данные сайтов за всё время
            </label>
            <label>
              <input
                type="checkbox"
                checked={cache}
                onChange={(e) => K(e.target.checked)}
              />{" "}
              Кэш за всё время
            </label>
            <label className="settingField">
              Период истории
              <select value={clearRange} onChange={(e) => R(e.target.value)}>
                <option value="hour">Последний час</option>
                <option value="day">Последние сутки</option>
                <option value="week">Последняя неделя</option>
                <option value="all">Всё время</option>
              </select>
            </label>
            {confirm ? (
              <div className="settingActions">
                <button
                  className="settingButton"
                  onClick={async () => {
                    await act("clearBrowsing", {
                      range: clearRange,
                      history,
                      cookies,
                      cache,
                    });
                    F(false);
                  }}
                >
                  Подтвердить очистку
                </button>
                <button onClick={() => F(false)}>Отмена</button>
              </div>
            ) : (
              <button
                className="settingButton"
                disabled={!history && !cookies && !cache}
                onClick={() => F(true)}
              >
                Очистить данные
              </button>
            )}
          </>
        )}
        {section === "downloads" && (
          <>
            {toggle(
              "askDownload",
              "Спрашивать место сохранения",
              "Выбирать файл перед каждой загрузкой",
            )}
            <p>Папка · {s.downloadDir || "Системная папка загрузок"}</p>
            <div className="settingActions">
              <button
                className="settingButton"
                onClick={() => act("downloadDirectory")}
              >
                Выбрать папку
              </button>
              <button onClick={() => act("downloadDirectoryReset")}>
                По умолчанию
              </button>
            </div>
            <button className="settingButton" onClick={() => open("Загрузки")}>
              Открыть загрузки
            </button>
          </>
        )}
        {section === "permissions" && (
          <>
            <p>
              Разрешения камеры, микрофона, геолокации и уведомлений задаются
              отдельно для каждого сайта.
            </p>
            {tab && !tab.private && /^https?:/.test(tab.url) ? (
              <>
                <h4>{new URL(tab.url).origin}</h4>
                {[
                  ["media:audio", "Микрофон"],
                  ["media:video", "Камера"],
                  ["geolocation", "Геолокация"],
                  ["notifications", "Уведомления"],
                  ["clipboard-read", "Чтение буфера обмена"],
                ].map(([permission, label]) => {
                  const value =
                    workspace.permissions?.[
                      new URL(tab.url).origin + " | " + permission
                    ];
                  return (
                    <label className="settingField" key={permission}>
                      {label}
                      <select
                        value={
                          value === undefined
                            ? "ask"
                            : value
                              ? "allow"
                              : "block"
                        }
                        onChange={(e) =>
                          act("sitePermission", {
                            permission,
                            value: e.target.value,
                          })
                        }
                      >
                        <option value="ask">Спрашивать</option>
                        <option value="allow">Разрешить</option>
                        <option value="block">Запретить</option>
                      </select>
                    </label>
                  );
                })}
              </>
            ) : (
              <p>Откройте веб-сайт, чтобы изменить его разрешения.</p>
            )}
            <button
              className="settingButton"
              onClick={() => open("Приватность")}
            >
              Все сохранённые разрешения
            </button>
          </>
        )}
        {section === "keyboard" && (
          <div className="shortcutList">
            {[
              ["Новая вкладка", "Ctrl+T"],
              ["Приватная вкладка", "Ctrl+Shift+N"],
              ["Закрыть вкладку", "Ctrl+W"],
              ["Восстановить вкладку", "Ctrl+Shift+T"],
              ["Адресная строка", "Ctrl+L"],
              ["Поиск вкладок", "Ctrl+Shift+A"],
              ["Следующая вкладка", "Ctrl+Tab"],
              ["История", "Ctrl+H"],
              ["Загрузки", "Ctrl+J"],
              ["Найти на странице", "Ctrl+F"],
              ["Закладка", "Ctrl+D"],
              ["Обновить без кэша", "Ctrl+Shift+R"],
              ["Главная", "Alt+Home"],
              ["Печать", "Ctrl+P"],
              ["Настройки", "Ctrl+,"],
              ["Скрыть панель", "Ctrl+Shift+S"],
              ["Полноэкранный режим", "F11"],
            ].map(([label, key]) => (
              <div key={key}>
                <span>{label}</span>
                <kbd>{key}</kbd>
              </div>
            ))}
          </div>
        )}
        {section === "updates" && <UpdateSettings update={update} act={act} />}
        {section === "metrics" && (
          <LocalMetricsSettings metrics={localMetrics} act={act} />
        )}
        {section === "about" && (
          <section className="aboutBrowser">
            <img src="atom-logo.png" alt="" />
            <h2>Atom Browser {update?.current || ""}</h2>
            <p>Разработано Atgex</p>
            <button
              className="settingButton"
              onClick={() => act("new", { url: "https://atgex.tech" })}
            >
              atgex.tech
            </button>
          </section>
        )}
        {section === "ai" && (
          <>
            <p>Настройте провайдера, модель и передачу контекста страниц.</p>
            <button
              className="settingButton"
              onClick={() => open("Настройки AI")}
            >
              Настройки AI
            </button>
            <button
              className="settingButton"
              onClick={() => open("База знаний")}
            >
              База знаний
            </button>
          </>
        )}
        {section === "account" && (
          <AccountSettings account={account} act={act} />
        )}
      </div>
    </div>
  );
}

function AccountSettings({ account, act }) {
  const [baseUrl, B] = useState(
      account?.apiBase || "https://accounts.atgex.tech",
    ),
    [email, E] = useState(""),
    [password, P] = useState(""),
    [register, R] = useState(false),
    [busy, W] = useState(false),
    [error, X] = useState("");
  useEffect(() => {
    B(account?.apiBase || "https://accounts.atgex.tech");
    if (account?.user) {
      act("account", { operation: "account" }).catch((reason) =>
        X(reason.message || "Не удалось обновить состояние аккаунта"),
      );
    }
  }, [account?.apiBase, account?.user?.id]);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    W(true);
    X("");
    try {
      await act("account", { operation: "configure", baseUrl });
      await act("account", {
        operation: register ? "register" : "login",
        email,
        password,
      });
      P("");
    } catch (reason) {
      X(reason.message || "Не удалось подключиться к сервису аккаунтов");
    } finally {
      W(false);
    }
  }
  if (account?.user)
    return (
      <div className="accountSettings">
        <p>Вы вошли в Atgex аккаунт</p>
        <strong>{account.user.email}</strong>
        <small>Аккаунт синхронизирован с сервером Atgex.</small>
        <button
          className="settingButton"
          disabled={busy}
          onClick={async () => {
            W(true);
            X("");
            try {
              await act("account", { operation: "logout" });
            } catch (reason) {
              X(reason.message);
            } finally {
              W(false);
            }
          }}
        >
          Выйти
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    );
  return (
    <div className="accountSettings">
      <p>
        Подключите Atom к службе аккаунтов Atgex. Сессия сохраняется в системном
        защищённом хранилище.
      </p>
      {!account?.secureStorage && (
        <p role="alert">
          Системное хранилище ключей недоступно. Вход не будет сохранять токены.
        </p>
      )}
      <form onSubmit={submit}>
        <label className="settingField">
          Адрес API аккаунтов
          <input
            value={baseUrl}
            onChange={(event) => B(event.target.value)}
            placeholder="https://accounts.atgex.tech"
            required
          />
        </label>
        <small>
          Для разработки разрешён HTTP только на localhost. Остальные
          подключения требуют HTTPS.
        </small>
        <label className="settingField">
          Email
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => E(event.target.value)}
            required
          />
        </label>
        <label className="settingField">
          Пароль
          <input
            type="password"
            autoComplete={register ? "new-password" : "current-password"}
            minLength={register ? 12 : undefined}
            value={password}
            onChange={(event) => P(event.target.value)}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button
          className="settingButton"
          disabled={busy || !account?.secureStorage}
        >
          {busy ? "Подключение…" : register ? "Создать аккаунт" : "Войти"}
        </button>
      </form>
      <button
        onClick={() => {
          R(!register);
          X("");
        }}
      >
        {register ? "Уже есть аккаунт? Войти" : "Создать аккаунт Atgex"}
      </button>
    </div>
  );
}
