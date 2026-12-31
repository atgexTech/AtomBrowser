const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  session,
  Menu,
  dialog,
  shell,
  clipboard,
  nativeTheme,
  safeStorage,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const { readImportFile, buildSelectedCapsule } = require("./switch-import.cjs");
const { CapsuleStore } = require("./capsule-format.cjs");
const {
  createSnapshotPreview,
  buildSnapshot,
  restoreSnapshot,
} = require("./capsule-workflows.cjs");
const lens = require("./lens.cjs");
const {
  capsuleExportSecurity,
  renderCapsuleReport,
  sanitizeTransferCapsule,
  validateEditedCapsule,
} = require("./capsule-export.cjs");
const {
  cleanRecords,
  recordsForTable,
  renderLensCsv,
  renderLensMarkdown,
} = require("./lens-export.cjs");
const { inspectSensitiveText } = require("./export-security.cjs");
if (process.env.ATOM_SMOKE) {
  app.disableHardwareAcceleration();
  const dir = path.join(process.cwd(), ".smoke-data");
  fs.mkdirSync(dir, { recursive: true });
  app.setPath("userData", dir);
  fs.writeFileSync(
    path.join(dir, "last-smoke-result.json"),
    JSON.stringify({ status: "running" }),
  );
} else if (!app.isPackaged && process.env.ATOM_USER_DATA_DIR) {
  const dir = path.resolve(process.env.ATOM_USER_DATA_DIR);
  fs.mkdirSync(dir, { recursive: true });
  app.setPath("userData", dir);
}
function smokeResult(result) {
  if (process.env.ATOM_SMOKE)
    fs.writeFileSync(
      path.join(process.cwd(), ".smoke-data", "last-smoke-result.json"),
      JSON.stringify(result, null, 2),
    );
}
const { home, normalize, tab, initial, engines } = require("./core.cjs");
const { originOf, loadFavicon } = require("./favicon.cjs");
const {
  tools: agentTools,
  validateStep,
  parsePlan,
} = require("./agent-tools.cjs");
const { requestHttp } = require("./http-client.cjs");
const { importBookmarks, exportBookmarks } = require("./bookmarks.cjs");
const knowledge = require("./knowledge.cjs");
const chat = require("./chat-runtime.cjs");
const { parseAiEndpoint, validateAiUrl, aiFetch } = require("./ai-network.cjs");
const { LocalMetrics } = require("./local-metrics.cjs");
const { createDemoCapsule } = require("./demo-capsule.cjs");
const { initialOnboardingStatus } = require("./onboarding-state.cjs");
const { seedShortcuts, sanitizeShortcuts } = require("./shortcuts.cjs");
const { historyCutoff } = require("./history.cjs");
const {
  httpsOrigin,
  certificateFingerprint,
  canOverride,
  matchesGrant,
} = require("./site-security.cjs");
const { scrollbarCss } = require("./scrollbars.cjs");
const { GitHubUpdater } = require("./github-updater.cjs");
const { browserUserAgent } = require("./browser-user-agent.cjs");
const updateConfig = require("./update-config.json");
const extensions = require("./extensions.cjs");
const { exportTheme, importTheme } = require("./appearance.cjs");
const {
  defaults: browserDefaults,
  browserPatch,
  networkDecision,
} = require("./browser-settings.cjs");
app.userAgentFallback = browserUserAgent(
  process.platform,
  process.versions.chrome,
);
const hasInstanceLock = process.env.ATOM_SMOKE
  ? true
  : app.requestSingleInstanceLock();
if (!hasInstanceLock) app.quit();
app.on("second-instance", () => {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});
let win,
  state,
  filename,
  bounds = { x: 0, y: 0, width: 0, height: 0 },
  visible = true,
  views = new Map(),
  htmlFullscreenTab = null,
  manualFullscreen = false,
  apiKey = "",
  controller = null,
  agentController = null,
  httpController = null,
  logs = [];
let updater = null;
let localMetrics = null;
let accountSession = null;
const DEFAULT_ACCOUNT_API_BASE = "https://identity.atgex.tech";
const DEVELOPMENT_ACCOUNT_API_BASE = "http://127.0.0.1:4310";
const accountApiBase = app.isPackaged
  ? DEFAULT_ACCOUNT_API_BASE
  : DEVELOPMENT_ACCOUNT_API_BASE;
let accountStorageAvailable = false;
const watchedSessions = new WeakSet();
const extensionSessions = new WeakMap();
const extensionLoads = new WeakMap();
const extensionPopups = new Map();
const configuredSessions = new WeakSet();
const temporaryPermissions = new WeakMap();
const downloadItems = new Map();
const certificateTabs = new WeakMap();
const certificateGrants = new Map();
const certificateChallenges = new Map();
const switchImportPreviews = new Map();
const capsulePreviews = new Map();
const lensCaptures = new Map();
const lensExportPreviews = new Map();

function lensSourceHash(workspace, tableId) {
  const table = workspace.lensTables?.find((item) => item.id === tableId);
  if (!table) throw Error("Таблица Lens не найдена");
  const tableEvidence = (workspace.lensEvidence || []).filter(
    (item) => item.tableId === tableId,
  );
  return createHash("sha256")
    .update(JSON.stringify({ table, evidence: tableEvidence }), "utf8")
    .digest("hex");
}

function writeExportAtomically(filePath, data) {
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  let descriptor;
  try {
    descriptor = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(descriptor, data, "utf8");
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    fs.renameSync(temporary, filePath);
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    try {
      fs.rmSync(temporary, { force: true });
    } catch {}
    throw error;
  }
}

function capsuleBelongsTo(owner, capsule) {
  if (!owner || !capsule) return false;
  return (
    owner.capsuleId === capsule.id ||
    owner.capsules?.includes(capsule.id) ||
    (!Array.isArray(owner.capsules) && capsule.workspace.id === owner.id)
  );
}
app.on(
  "certificate-error",
  (event, wc, url, error, certificate, callback, isMainFrame) => {
    const tab = wc && certificateTabs.get(wc);
    if (!tab) return;
    const fingerprint = certificateFingerprint(certificate);
    const grant = certificateGrants.get(wc.id);
    event.preventDefault();
    if (
      canOverride(error, url, fingerprint) &&
      matchesGrant(grant, url, fingerprint)
    ) {
      callback(true);
      return;
    }
    if (isMainFrame) {
      const challenge = { url, error, fingerprint };
      certificateChallenges.set(wc.id, challenge);
      tab.certificate = {
        error,
        canContinue: canOverride(error, url, fingerprint),
      };
      tab.error = error;
      tab.url = url;
      tab.title = new URL(url).hostname;
    }
    callback(false);
    if (isMainFrame) publish();
  },
);
const scrollbarStyles = new WeakMap();
async function applyWebScrollbar(wc) {
  if (wc.isDestroyed() || !/^https?:\/\//i.test(wc.getURL())) return;
  const previous = scrollbarStyles.get(wc),
    revision = {};
  scrollbarStyles.set(wc, revision);
  if (previous?.key) {
    try {
      await wc.removeInsertedCSS(previous.key);
    } catch {}
  }
  if (scrollbarStyles.get(wc) !== revision || wc.isDestroyed()) return;
  try {
    const dark =
      state.settings.theme === "system"
        ? nativeTheme.shouldUseDarkColors
        : state.settings.theme !== "light";
    const key = await wc.insertCSS(scrollbarCss(state.settings, dark), {
      cssOrigin: "user",
    });
    if (scrollbarStyles.get(wc) !== revision) {
      try {
        await wc.removeInsertedCSS(key);
      } catch {}
    } else revision.key = key;
  } catch {}
}
function refreshWebScrollbars() {
  for (const view of views.values()) applyWebScrollbar(view.webContents);
}
function configureNetwork(ses) {
  ses.webRequest.onBeforeRequest((details, callback) =>
    callback(networkDecision(details, state.settings)),
  );
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders };
    if (state.settings.doNotTrack) headers.DNT = "1";
    callback({ requestHeaders: headers });
  });
}
function toggleSidebar() {
  state.settings.sidebarMode =
    state.settings.sidebarMode === "hidden"
      ? state.settings.sidebarLastMode || "full"
      : "hidden";
  publish();
}
function showPanel(name) {
  win.webContents.focus();
  win.webContents.send("atom:open-panel", name);
}
function showTabMenu(id) {
  const owner = ws(),
    t = owner.tabs.find((x) => x.id === id);
  if (!t) return;
  const destinations = state.workspaces.filter((w) => w !== owner);
  const items = [
    { label: "Дублировать", click: () => add(t.url, t.private) },
    {
      label: t.pinned ? "Открепить" : "Закрепить",
      click: () => {
        t.pinned = !t.pinned;
        publish();
      },
    },
    {
      label: t.muted ? "Включить звук" : "Выключить звук",
      click: () => {
        t.muted = !t.muted;
        views.get(id)?.webContents.setAudioMuted(t.muted);
        publish();
      },
    },
    {
      label: "Добавить в группу",
      click: () => {
        select(id);
        showPanel("Группа вкладок");
      },
    },
  ];
  if (!t.private && destinations.length)
    items.push({
      label: "Переместить в пространство",
      submenu: destinations.map((target) => ({
        label: target.name,
        click: () => {
          if (ws() !== owner || !state.workspaces.includes(target)) return;
          removeView(id);
          owner.tabs = owner.tabs.filter((x) => x.id !== id);
          target.tabs.push(t);
          if (!owner.tabs.length) owner.tabs.push(tab());
          if (owner.active === id) owner.active = owner.tabs[0].id;
          ensure(active());
          publish();
        },
      })),
    });
  items.push(
    { type: "separator" },
    { label: "Закрыть вкладку", enabled: !t.pinned, click: () => close(id) },
  );
  Menu.buildFromTemplate(items).popup({ window: win });
}
function printPage() {
  const wc = views.get(active()?.id)?.webContents;
  if (!wc) throw Error("Печать доступна для веб-страниц");
  wc.print({});
}
function configurePermissions(ses, owner, privateTab) {
  if (configuredSessions.has(ses)) return;
  configuredSessions.add(ses);
  configureNetwork(ses);
  const temporary = new Map();
  temporaryPermissions.set(ses, temporary);
  const keyFor = (url, p) => {
    try {
      const u = new URL(url);
      return ["http:", "https:"].includes(u.protocol)
        ? u.origin + " | " + p
        : null;
    } catch {
      return null;
    }
  };
  ses.setPermissionCheckHandler((wc, p, origin, details) => {
    if (p === "fullscreen") return true;
    const permission =
      p === "media" ? p + ":" + (details.mediaType || "unknown") : p;
    const key = keyFor(
      details?.securityOrigin || origin || wc?.getURL(),
      permission,
    );
    if (p === "fullscreen")
      return !!key && !!wc && views.get(active()?.id)?.webContents === wc;
    return (
      !!key &&
      (temporary.get(key) === true ||
        (!privateTab && owner.permissions?.[key] === true))
    );
  });
  ses.setPermissionRequestHandler(async (wc, p, callback, details) => {
    if (p === "fullscreen") {
      callback(views.get(active()?.id)?.webContents === wc);
      return;
    }
    const kinds =
      p === "media"
        ? details.mediaTypes?.length
          ? details.mediaTypes
          : ["unknown"]
        : [null];
    const keys = kinds.map((kind) =>
      keyFor(
        details?.securityOrigin || details?.requestingUrl || wc?.getURL(),
        kind ? p + ":" + kind : p,
      ),
    );
    if (p === "fullscreen") {
      callback(
        keys.every(Boolean) &&
          !!wc &&
          views.get(active()?.id)?.webContents === wc,
      );
      return;
    }
    if (
      keys.some((key) => !key) ||
      !["media", "geolocation", "notifications", "clipboard-read"].includes(
        p,
      ) ||
      views.get(active()?.id)?.webContents !== wc
    ) {
      callback(false);
      return;
    }
    const known = keys.map(
      (key) =>
        temporary.get(key) ??
        (!privateTab ? owner.permissions?.[key] : undefined),
    );
    if (
      known.every((value) => value === true) ||
      known.some((value) => value === false)
    ) {
      callback(known.every((value) => value === true));
      return;
    }
    try {
      const a = await dialog.showMessageBox(win, {
        type: "question",
        buttons: privateTab
          ? ["Запретить", "Разрешить на время сеанса"]
          : ["Запретить", "Разрешить на время сеанса", "Всегда разрешать"],
        defaultId: 0,
        cancelId: 0,
        message: "Разрешить доступ?",
        detail: keys.join("\n"),
      });
      const allow = a.response !== 0;
      if (a.response === 2 && !privateTab) {
        owner.permissions ??= {};
        for (const key of keys) owner.permissions[key] = true;
        publish();
      } else for (const key of keys) temporary.set(key, allow);
      callback(allow);
    } catch {
      callback(false);
    }
  });
}
const ws = () =>
  state.workspaces.find((w) => w.id === state.current) || state.workspaces[0];
const active = () => ws().tabs.find((t) => t.id === ws().active);
async function loadExtensionFor(owner, ext) {
  const ses = session.fromPartition("persist:atom-" + owner.id);
  const existing = ses.extensions
    .getAllExtensions()
    .find((x) => x.path === ext.path);
  let pending = extensionLoads.get(ses);
  if (!pending) {
    pending = new Map();
    extensionLoads.set(ses, pending);
  }
  if (!existing && !pending.has(ext.path)) {
    const loading = ses.extensions
      .loadExtension(ext.path)
      .finally(() => pending.delete(ext.path));
    pending.set(ext.path, loading);
  }
  const loaded = existing || (await pending.get(ext.path));
  ext.runtimeId = loaded.id;
  if (loaded.name && !loaded.name.startsWith("__MSG_")) ext.name = loaded.name;
  ext.compatibility = extensions.compatibilityNotes(loaded.manifest || {});
  delete ext.error;
  return loaded;
}
function loadWorkspaceExtensions(owner) {
  const ses = session.fromPartition("persist:atom-" + owner.id);
  if (extensionSessions.has(ses)) return;
  const generation = {};
  extensionSessions.set(ses, generation);
  (async () => {
    for (const ext of owner.extensions || [])
      if (ext.enabled !== false) {
        if (extensionSessions.get(ses) !== generation) return;
        try {
          const loaded = await loadExtensionFor(owner, ext);
          if (extensionSessions.get(ses) !== generation) {
            if (
              !extensionSessions.has(ses) &&
              ses.extensions.getExtension(loaded.id)
            )
              ses.extensions.removeExtension(loaded.id);
            return;
          }
        } catch (e) {
          ext.error = String(e.message).slice(0, 300);
        }
      }
    if (
      extensionSessions.get(ses) === generation &&
      win &&
      !win.isDestroyed() &&
      owner.extensions?.length
    )
      publish();
  })();
}
function unloadWorkspaceExtensions(owner) {
  const ses = session.fromPartition("persist:atom-" + owner.id);
  extensionSessions.delete(ses);
  for (const ext of owner.extensions || []) {
    const popup = extensionPopups.get(ext.id);
    if (popup && !popup.isDestroyed()) popup.close();
    if (ext.runtimeId && ses.extensions.getExtension(ext.runtimeId))
      ses.extensions.removeExtension(ext.runtimeId);
  }
}
async function installExtension(kind, value) {
  const owner = ws(),
    root = app.getPath("userData");
  let source, bundle;
  if (kind === "folder" || kind === "file") {
    const pick = await dialog.showOpenDialog(
      win,
      kind === "folder"
        ? { properties: ["openDirectory"], title: "Папка расширения" }
        : {
            properties: ["openFile"],
            filters: [{ name: "Расширения", extensions: ["crx", "zip"] }],
          },
    );
    if (pick.canceled) return;
    source = pick.filePaths[0];
    if (kind === "file") {
      if (fs.statSync(source).size > extensions.MAX_ARCHIVE)
        throw Error("Пакет слишком большой");
      const bytes = fs.readFileSync(source);
      bundle =
        bytes.toString("ascii", 0, 4) === "Cr24"
          ? extensions.unpackCrx(bytes)
          : { archive: bytes };
    }
  } else {
    const id = extensions.storeId(value);
    bundle = await extensions.downloadStore(
      id,
      process.versions.chrome || "140.0.0.0",
    );
  }
  if (!state.workspaces.includes(owner)) throw Error("Пространство удалено");
  const dir = extensions.stage(root, owner.id);
  let installed = false;
  try {
    if (kind === "folder") extensions.copyFolder(source, dir);
    else extensions.unpackZip(bundle.archive, dir);
    const manifest = extensions.readManifest(dir);
    const name = extensions.extensionName(dir, manifest);
    if (bundle?.key) {
      manifest.key = bundle.key;
      fs.writeFileSync(
        path.join(dir, "manifest.json"),
        JSON.stringify(manifest, null, 2),
      );
    }
    const permissions = [
      ...(manifest.permissions || []),
      ...(manifest.host_permissions || []),
      ...(manifest.content_scripts || []).flatMap((x) => x.matches || []),
    ];
    const answer = await dialog.showMessageBox(win, {
      type: "warning",
      buttons: ["Отмена", "Установить"],
      defaultId: 0,
      cancelId: 0,
      message: "Установить " + name + "?",
      detail: `Пространство · ${owner.name}\nВерсия · ${manifest.version}\n${bundle?.id ? "Подпись разработчика проверена · " + bundle.id : "Локальный пакет без проверки подписи"}\nРазрешения и сайты\n${permissions.slice(0, 30).join("\n") || "Не указаны"}\n${extensions.compatibilityNotes(manifest).join("\n")}`,
    });
    if (answer.response !== 1 || !state.workspaces.includes(owner)) return;
    if (bundle?.id && owner.extensions?.some((x) => x.storeId === bundle.id))
      throw Error("Это расширение уже установлено");
    const ext = {
      id: randomUUID(),
      name,
      version: manifest.version,
      path: dir,
      managed: true,
      enabled: true,
      pinned: true,
      icon: extensions.extensionIcon(dir, manifest),
      storeId: bundle?.id || "",
      permissions,
    };
    const loaded = await loadExtensionFor(owner, ext);
    if (!state.workspaces.includes(owner)) {
      session
        .fromPartition("persist:atom-" + owner.id)
        .extensions.removeExtension(loaded.id);
      throw Error("Пространство удалено");
    }
    if (owner !== ws()) {
      session
        .fromPartition("persist:atom-" + owner.id)
        .extensions.removeExtension(loaded.id);
      delete ext.runtimeId;
    }
    owner.extensions = [...(owner.extensions || []), ext];
    installed = true;
    publish();
  } finally {
    if (!installed) extensions.removeManaged(root, owner.id, dir);
  }
}
async function openExtensionPopup(id) {
  const owner = ws(),
    ext = owner.extensions?.find((x) => x.id === id && x.enabled !== false);
  if (!ext) throw Error("Расширение не включено");
  const ses = session.fromPartition("persist:atom-" + owner.id),
    loaded = ses.extensions.getExtension(ext.runtimeId);
  if (!loaded) throw Error("Расширение не загружено");
  const popup =
    loaded.manifest.action?.default_popup ||
    loaded.manifest.browser_action?.default_popup ||
    loaded.manifest.page_action?.default_popup;
  if (!popup || typeof popup !== "string")
    throw Error("У расширения нет окна действий");
  const url = new URL(popup, loaded.url);
  if (url.protocol !== "chrome-extension:" || url.hostname !== loaded.id)
    throw Error("Недопустимый адрес расширения");
  const old = extensionPopups.get(id);
  if (old && !old.isDestroyed()) {
    old.focus();
    return;
  }
  const currentTab = active();
  const currentContents = currentTab && views.get(currentTab.id)?.webContents;
  if (
    currentContents &&
    !currentContents.isDestroyed() &&
    /^https?:\/\//i.test(currentTab.url)
  )
    currentContents.focus();
  const popupWin = new BrowserWindow({
    parent: win,
    show: false,
    width: 380,
    height: 480,
    minWidth: 250,
    minHeight: 180,
    title: ext.name,
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  extensionPopups.set(id, popupWin);
  popupWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  popupWin.webContents.on("will-navigate", (event) => {
    try {
      const dest = new URL(event.url);
      if (dest.protocol !== "chrome-extension:" || dest.hostname !== loaded.id)
        event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
  popupWin.on("closed", () => extensionPopups.delete(id));
  try {
    await popupWin.loadURL(url.href);
    if (!popupWin.isDestroyed() && !process.env.ATOM_SMOKE) {
      if (
        currentContents &&
        !currentContents.isDestroyed() &&
        active()?.id === currentTab.id
      )
        currentContents.focus();
      popupWin.showInactive();
    }
    return popupWin;
  } catch (e) {
    if (!popupWin.isDestroyed()) popupWin.close();
    throw e;
  }
}
const knowledgeFor = (id = ws().id) =>
  knowledge.knowledgeStore(app.getPath("userData"), id);
async function embedding(input, model, settings, key, signal) {
  const res = await aiFetch(
    fetch,
    settings.endpoint,
    settings.aiNetworkMode || "local",
    "/embeddings",
    {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(key ? { Authorization: "Bearer " + key } : {}),
      },
      body: JSON.stringify({ model, input }),
    },
  );
  if (!res.ok) throw Error("Провайдер embeddings вернул HTTP " + res.status);
  const data = await res.json();
  const vectors = (data.data || [])
    .sort((a, b) => a.index - b.index)
    .map((x) => x.embedding);
  if (
    vectors.length !== input.length ||
    vectors.some(
      (v) =>
        !Array.isArray(v) ||
        !v.length ||
        v.length > 8192 ||
        v.some((n) => !Number.isFinite(n)),
    )
  )
    throw Error("Некорректный ответ embeddings");
  return vectors;
}
function save() {
  try {
    const disk = {
      ...state,
      workspaces: state.workspaces.map((w) => {
        chat.ensureThreads(w);
        const tabs = w.tabs.filter((t) => !t.private);
        if (!tabs.length) tabs.push(tab("atom://new"));
        return {
          ...w,
          conversations: undefined,
          tabs,
          active: tabs.some((t) => t.id === w.active) ? w.active : tabs[0].id,
        };
      }),
    };
    const tmp = filename + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(disk, null, 2));
    fs.renameSync(tmp, filename);
  } catch (e) {
    console.error(e);
  }
}
function snapshot() {
  chat.ensureThreads(ws());
  return {
    ...state,
    workspaces: state.workspaces.map((w) => ({
      ...w,
      threads: undefined,
      conversations: undefined,
    })),
    chatThreads: (ws().threads || []).map(({ id, title, updatedAt }) => ({
      id,
      title,
      updatedAt,
    })),
    current: ws().id,
    notes: ws().notes || "",
    conversations: ws().conversations || [],
    bookmarks: ws().bookmarks || [],
    history: ws().history || [],
    logs,
    hasKey: !!apiKey,
    account: {
      apiBase: accountApiBase,
      user: accountSession?.user || null,
      secureStorage: accountStorageAvailable,
    },
    fullScreen: !!win && !win.isDestroyed() && win.isFullScreen(),
    maximized: !!win && !win.isDestroyed() && win.isMaximized(),
    update: updater?.status() || null,
    localMetrics: localMetrics?.status() || {
      enabled: false,
      totalEvents: 0,
      events: {},
    },
    effectiveTheme:
      state.settings.theme === "system"
        ? nativeTheme.shouldUseDarkColors
          ? "dark"
          : "light"
        : state.settings.theme,
  };
}
function recordMetric(name) {
  try {
    return localMetrics?.record(name) || false;
  } catch (error) {
    console.error("Local metrics could not be saved:", error.message);
    return false;
  }
}
function accountTokenFile() {
  const file =
    new URL(accountApiBase).origin === new URL(DEFAULT_ACCOUNT_API_BASE).origin
      ? "account-session.bin"
      : "account-session-development.bin";
  return path.join(app.getPath("userData"), file);
}
async function saveAccountSession() {
  if (!accountSession) {
    try {
      fs.rmSync(accountTokenFile(), { force: true });
    } catch {}
    return;
  }
  if (!accountStorageAvailable)
    throw Error(
      "Системное защищённое хранилище недоступно; токены не будут записаны на диск.",
    );
  const encrypted = await safeStorage.encryptStringAsync(
    JSON.stringify(accountSession),
  );
  const file = accountTokenFile(),
    temporary = file + ".tmp";
  fs.writeFileSync(temporary, encrypted, { mode: 0o600 });
  fs.renameSync(temporary, file);
}
async function loadAccountSession() {
  try {
    accountStorageAvailable = await safeStorage.isAsyncEncryptionAvailable();
  } catch (error) {
    accountStorageAvailable = false;
    console.warn("Account secure storage is unavailable:", error.message);
    return;
  }
  if (!accountStorageAvailable) return;
  try {
    const file = accountTokenFile();
    if (!fs.existsSync(file)) return;
    const decrypted = await safeStorage.decryptStringAsync(
      fs.readFileSync(file),
    );
    accountSession = JSON.parse(decrypted.result);
    let savedOrigin = "";
    try {
      savedOrigin = new URL(accountSession.apiBase || DEFAULT_ACCOUNT_API_BASE)
        .origin;
    } catch {}
    if (savedOrigin !== new URL(accountApiBase).origin) {
      accountSession = null;
      await saveAccountSession();
      return;
    }
    accountSession.apiBase = accountApiBase;
    if (
      !(accountSession.access_token || accountSession.accessToken) ||
      !accountSession.user
    )
      throw Error("Invalid saved session");
  } catch (error) {
    console.warn("Account session could not be restored:", error.message);
    accountSession = null;
    await saveAccountSession();
  }
}
function callAccountClient(input) {
  const name =
    "atom-auth-client" + (process.platform === "win32" ? ".exe" : "");
  const executable = app.isPackaged
    ? path.join(process.resourcesPath, "native", name)
    : path.join(__dirname, "../release/native", name);
  if (!fs.existsSync(executable))
    throw Error("Rust account client is missing. Rebuild Atom Browser.");
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "",
      settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(Error("Сервер аккаунтов не ответил за 20 секунд."));
    }, 22000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (value) => {
      stdout += value;
      if (stdout.length > 1024 * 1024) {
        child.kill();
        finish(Error("Слишком большой ответ сервера аккаунтов."));
      }
    });
    child.stderr.on("data", (value) => {
      stderr += value.slice(0, 2048);
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code !== 0) {
        finish(Error("Rust account client failed: " + stderr.slice(0, 300)));
        return;
      }
      try {
        finish(null, JSON.parse(stdout));
      } catch {
        finish(Error("Rust account client returned invalid data."));
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}
async function accountCall(operation, values = {}) {
  return callAccountClient({ base_url: accountApiBase, operation, ...values });
}
function safeBillingExternalUrl(value) {
  let url;
  try {
    url = new URL(value, accountApiBase);
  } catch {
    throw Error("Сервис аккаунтов вернул некорректную ссылку оплаты.");
  }
  const localApi = new URL(accountApiBase);
  const isDevelopmentLocalUrl =
    !app.isPackaged &&
    url.origin === localApi.origin &&
    url.protocol === "http:";
  if (
    url.username ||
    url.password ||
    !(url.protocol === "https:" || isDevelopmentLocalUrl)
  )
    throw Error("Ссылка оплаты должна использовать HTTPS.");
  return url.href;
}
function publish() {
  save();
  if (win && !win.isDestroyed()) win.webContents.send("atom:state", snapshot());
  layout();
}
async function createSwitchImportPreview() {
  const pick = await dialog.showOpenDialog(win, {
    properties: ["openFile"],
    filters: [
      { name: "HTML bookmarks", extensions: ["html", "htm"] },
      { name: "URL list", extensions: ["txt", "urls", "list"] },
      { name: "Atom workspace or Capsule", extensions: ["json", "atom"] },
    ],
  });
  if (pick.canceled || !pick.filePaths.length) return { cancelled: true };
  const preview = readImportFile(pick.filePaths[0]);
  const hash = createHash("sha256")
    .update(JSON.stringify(preview), "utf8")
    .digest("hex");
  const id = randomUUID();
  const now = Date.now();
  for (const [previewId, entry] of switchImportPreviews)
    if (now - entry.createdAt > 10 * 60 * 1000)
      switchImportPreviews.delete(previewId);
  while (switchImportPreviews.size >= 10)
    switchImportPreviews.delete(switchImportPreviews.keys().next().value);
  switchImportPreviews.set(id, {
    preview,
    hash,
    ownerId: ws().id,
    createdAt: now,
  });
  const { capsule, ...publicPreview } = preview;
  return {
    id,
    hash,
    ownerId: ws().id,
    ...publicPreview,
  };
}
function toggleFullscreen() {
  if (!win || win.isDestroyed()) return;
  manualFullscreen = !manualFullscreen;
  win.setFullScreen(manualFullscreen || htmlFullscreenTab !== null);
}
function setHtmlFullscreen(id, entered) {
  if (!win || win.isDestroyed()) return;
  if (entered) {
    if (htmlFullscreenTab === id) return;
    htmlFullscreenTab = id;
    if (!win.isFullScreen()) win.setFullScreen(true);
  } else {
    if (htmlFullscreenTab !== id) return;
    htmlFullscreenTab = null;
    win.setFullScreen(manualFullscreen);
  }
  layout();
}
function layout() {
  const fullscreenBounds =
    htmlFullscreenTab !== null && win && !win.isDestroyed()
      ? (() => {
          const { width, height } = win.getContentBounds();
          return { x: 0, y: 0, width, height };
        })()
      : null;
  for (const [id, v] of views) {
    const show =
      visible &&
      active()?.id === id &&
      !active()?.error &&
      bounds.width > 0 &&
      bounds.height > 0;
    v.setVisible(show);
    if (show) v.setBounds(id === htmlFullscreenTab ? fullscreenBounds : bounds);
  }
}
function removeView(id) {
  if (htmlFullscreenTab === id) setHtmlFullscreen(id, false);
  const v = views.get(id);
  if (v) {
    certificateGrants.delete(v.webContents.id);
    certificateChallenges.delete(v.webContents.id);
    certificateTabs.delete(v.webContents);
    win.contentView.removeChildView(v);
    v.webContents.close();
    views.delete(id);
  }
}
function pushTrail(t, url) {
  if (!Array.isArray(t.trail)) {
    t.trail = [t.url];
    t.cursor = 0;
  }
  if (t.trail[t.cursor] === url) return;
  t.trail = t.trail.slice(0, t.cursor + 1);
  t.trail.push(url);
  t.cursor = t.trail.length - 1;
}
function watchDownloads(partition) {
  const ses = session.fromPartition(partition);
  if (watchedSessions.has(ses)) return;
  watchedSessions.add(ses);
  ses.on("will-download", (_, item) => {
    const entry = {
      id: randomUUID(),
      name: item.getFilename(),
      url: item.getURL(),
      status: "progress",
      at: Date.now(),
      received: 0,
      total: item.getTotalBytes(),
      speed: 0,
      canResume: item.canResume(),
    };
    state.downloads = [entry, ...(state.downloads || [])].slice(0, 200);
    downloadItems.set(entry.id, item);
    if (!state.settings.askDownload) {
      const configured = state.settings.downloadDir;
      const dir =
        configured &&
        fs.existsSync(configured) &&
        fs.statSync(configured).isDirectory()
          ? configured
          : app.getPath("downloads");
      const name = path.basename(item.getFilename()),
        ext = path.extname(name),
        stem = name.slice(0, name.length - ext.length);
      let destination = path.join(dir, name),
        index = 1;
      while (fs.existsSync(destination))
        destination = path.join(dir, `${stem} (${index++})${ext}`);
      item.setSavePath(destination);
    } else if (
      state.settings.downloadDir &&
      fs.existsSync(state.settings.downloadDir)
    ) {
      item.setSaveDialogOptions({
        defaultPath: path.join(
          state.settings.downloadDir,
          path.basename(item.getFilename()),
        ),
      });
    }
    publish();
    let lastUpdate = 0;
    item.on("updated", (_, status) => {
      entry.received = item.getReceivedBytes();
      entry.total = item.getTotalBytes();
      entry.speed = item.getCurrentBytesPerSecond();
      entry.canResume = item.canResume();
      entry.status = item.isPaused()
        ? "paused"
        : status === "interrupted"
          ? "interrupted"
          : "progress";
      if (Date.now() - lastUpdate > 250 && win && !win.isDestroyed()) {
        lastUpdate = Date.now();
        win.webContents.send("atom:downloads", state.downloads);
      }
    });
    item.once("done", (_, status) => {
      downloadItems.delete(entry.id);
      entry.status = status;
      entry.path = item.getSavePath();
      entry.received = item.getReceivedBytes();
      entry.total = item.getTotalBytes();
      entry.speed = 0;
      entry.canResume = false;
      if (entry.path) entry.name = path.basename(entry.path);
      publish();
    });
  });
}
function ensure(t) {
  if (t?.deferred) return;
  if (t && !t.private) seedShortcuts(ws());
  if (t && !t.private) loadWorkspaceExtensions(ws());
  if (!t || t.url.startsWith("atom://")) return;
  let v = views.get(t.id);
  if (v) return v;
  delete t.error;
  const partition = t.private
    ? "atom-private-" + t.id
    : "persist:atom-" + ws().id;
  if (!t.private) watchDownloads(partition);
  const ses = session.fromPartition(partition);
  configurePermissions(ses, ws(), !!t.private);
  v = new WebContentsView({
    webPreferences: {
      partition,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  views.set(t.id, v);
  win.contentView.addChildView(v);
  v.setVisible(false);
  const wc = v.webContents;
  wc.on("enter-html-full-screen", () => setHtmlFullscreen(t.id, true));
  wc.on("leave-html-full-screen", () => setHtmlFullscreen(t.id, false));
  certificateTabs.set(wc, t);
  wc.on("dom-ready", () => applyWebScrollbar(wc));
  wc.setZoomFactor(t.zoom || state.settings.defaultZoom || 1);
  wc.setAudioMuted(!!t.muted);
  delete t.discarded;
  const owner = ws();
  let historyEntryId = "";
  const cachedIcon = owner.siteIcons?.[originOf(t.url)];
  if (!t.private && cachedIcon) t.icon = cachedIcon;
  wc.on("page-favicon-updated", async (_, candidates) => {
    const origin = originOf(wc.getURL());
    if (!origin) return;
    const icon = await loadFavicon(ses, candidates, origin);
    if (
      !icon ||
      t.icon === icon ||
      views.get(t.id) !== v ||
      originOf(t.url) !== origin ||
      wc.isDestroyed()
    )
      return;
    t.icon = icon;
    if (!t.private) {
      owner.siteIcons ??= {};
      owner.siteIcons[origin] = icon;
      const keys = Object.keys(owner.siteIcons);
      if (keys.length > 250) delete owner.siteIcons[keys[0]];
    }
    publish();
  });
  wc.setWindowOpenHandler(({ url }) => {
    try {
      add(normalize(url), t.private);
    } catch {}
    return { action: "deny" };
  });
  wc.on("context-menu", (_, params) => {
    const items = [];
    const safeUrl = (value) => {
      try {
        return originOf(value) ? normalize(value) : "";
      } catch {
        return "";
      }
    };
    const link = safeUrl(params.linkURL),
      image = safeUrl(params.srcURL);
    if (link) {
      items.push({
        label: "Открыть ссылку в новой вкладке",
        click: () => add(link, t.private),
      });
      items.push({
        label: "Копировать адрес ссылки",
        click: () => clipboard.writeText(link),
      });
    }
    if (image && params.mediaType === "image") {
      items.push({
        label: "Открыть изображение",
        click: () => add(image, t.private),
      });
      items.push({
        label: "Сохранить изображение",
        click: () => wc.downloadURL(image),
      });
    }
    if (params.isEditable) {
      items.push({
        label: "Вырезать",
        enabled: params.editFlags.canCut,
        click: () => wc.cut(),
      });
      items.push({
        label: "Копировать",
        enabled: params.editFlags.canCopy,
        click: () => wc.copy(),
      });
      items.push({
        label: "Вставить",
        enabled: params.editFlags.canPaste,
        click: () => wc.paste(),
      });
    } else if (params.selectionText?.trim()) {
      items.push({ label: "Копировать", click: () => wc.copy() });
      items.push({
        label: "Искать выделенное",
        click: () =>
          add(
            normalize(
              params.selectionText.trim().slice(0, 1000),
              state.settings.searchEngine,
            ),
            t.private,
          ),
      });
      const selectedText = params.selectionText;
      const webPage = /^https?:\/\//i.test(t.url);
      const mainFrame =
        !params.frame ||
        params.frame === wc.mainFrame ||
        (typeof params.frame.processId === "number" &&
          typeof params.frame.routingId === "number" &&
          params.frame.processId === wc.mainFrame?.processId &&
          params.frame.routingId === wc.mainFrame?.routingId);
      if (webPage && !t.private && mainFrame && selectedText.length <= 10000)
        items.push({
          label: "Добавить факт в Lens",
          click: async () => {
            try {
              if (
                ws() !== owner ||
                active()?.id !== t.id ||
                t.private ||
                views.get(t.id)?.webContents !== wc
              )
                throw Error(
                  "Вкладка или пространство изменились. Выберите текст ещё раз.",
                );
              const url = wc.getURL();
              if (url !== t.url || !/^https?:\/\//i.test(url))
                throw Error("Страница изменилась. Выберите текст ещё раз.");
              const currentSelection = await wc.executeJavaScript(
                "String(window.getSelection?.() || '')",
                true,
              );
              if (currentSelection !== selectedText)
                throw Error("Выделение изменилось. Выберите текст ещё раз.");
              const token = randomUUID();
              const entry = {
                id: token,
                workspaceId: owner.id,
                tabId: t.id,
                url,
                pageTitle: String(
                  wc.getTitle() || t.title || "Без названия",
                ).slice(0, 500),
                quote: selectedText,
                capturedAt: new Date().toISOString(),
                createdAt: Date.now(),
              };
              for (const [captureId, capture] of lensCaptures)
                if (Date.now() - capture.createdAt > 5 * 60 * 1000)
                  lensCaptures.delete(captureId);
              while (lensCaptures.size >= 20)
                lensCaptures.delete(lensCaptures.keys().next().value);
              lensCaptures.set(token, entry);
              win.webContents.send("atom:lens-capture", entry);
            } catch (error) {
              win.webContents.send("atom:lens-capture", {
                error: error.message || "Не удалось сохранить выделение",
              });
            }
          },
        });
    }
    if (items.length) items.push({ type: "separator" });
    items.push({
      label: "Назад",
      click: () => {
        if (active()?.id === t.id) traverse(-1);
      },
    });
    items.push({
      label: "Вперёд",
      click: () => {
        if (active()?.id === t.id) traverse(1);
      },
    });
    items.push({ label: "Обновить", click: () => wc.reload() });
    items.push({ type: "separator" });
    items.push({
      label: "Исследовать элемент",
      click: () => wc.inspectElement(params.x, params.y),
    });
    Menu.buildFromTemplate(items).popup({ window: win });
  });
  wc.on("found-in-page", (_, result) => {
    if (active()?.id === t.id && win && !win.isDestroyed())
      win.webContents.send("atom:find-result", {
        matches: result.matches,
        active: result.activeMatchOrdinal,
      });
  });
  wc.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") {
      event.preventDefault();
      if (htmlFullscreenTab === t.id)
        wc.executeJavaScript("document.exitFullscreen?.()", true).catch(
          () => {},
        );
      else toggleFullscreen();
      return;
    }
    if (input.key === "Escape" && htmlFullscreenTab === t.id) return;
    if (input.key === "Escape" && manualFullscreen) {
      event.preventDefault();
      manualFullscreen = false;
      win.setFullScreen(false);
      return;
    }
    if (input.alt && ["Left", "Right"].includes(input.key)) {
      event.preventDefault();
      traverse(input.key === "Left" ? -1 : 1);
      return;
    }
    if (input.alt && input.key === "Home") {
      event.preventDefault();
      navigate(state.settings.homeUrl);
      return;
    }
    if (input.key === "Escape" && wc.isLoading()) {
      wc.stop();
      return;
    }
    if (input.key === "F12") {
      event.preventDefault();
      wc.openDevTools({ mode: "detach" });
      return;
    }
    if (!(input.control || input.meta)) return;
    const key = input.key.toLowerCase();
    if (key === "a" && input.shift) {
      event.preventDefault();
      showPanel("Вкладки");
      return;
    }
    if (key === "s" && input.shift) {
      event.preventDefault();
      toggleSidebar();
      return;
    }
    if (key === ",") {
      event.preventDefault();
      win.webContents.focus();
      win.webContents.send("atom:open-settings");
      return;
    }
    if (["h", "j"].includes(key)) {
      event.preventDefault();
      showPanel(key === "h" ? "История" : "Загрузки");
      return;
    }
    if (key === "delete" && input.shift) {
      event.preventDefault();
      showPanel("Настройки приватности");
      return;
    }
    if (/^[1-9]$/.test(key)) {
      event.preventDefault();
      const tabs = ws().tabs;
      const target = key === "9" ? tabs.at(-1) : tabs[Number(key) - 1];
      if (target) select(target.id);
      return;
    }
    if (key === "r" && input.shift) {
      event.preventDefault();
      wc.reloadIgnoringCache();
      return;
    }
    if (key === "p") {
      event.preventDefault();
      if (active()?.id === t.id) printPage();
      return;
    }
    if (key === "tab") {
      event.preventDefault();
      cycleTab(input.shift ? -1 : 1);
      return;
    }
    if (key === "n" && input.shift) {
      event.preventDefault();
      add(home, true);
      return;
    }
    if (!["l", "t", "w", "f", "d", "r", "+", "=", "-", "0"].includes(key))
      return;
    event.preventDefault();
    if (key === "f") {
      win.webContents.focus();
      win.webContents.send("atom:open-find");
    } else if (key === "d") {
      if (active()?.id === t.id) toggleBookmark();
    } else if (key === "r") wc.reload();
    else if (["+", "=", "-", "0"].includes(key)) {
      if (active()?.id === t.id)
        setZoom(
          key === "0"
            ? state.settings.defaultZoom
            : (t.zoom || state.settings.defaultZoom || 1) +
                (key === "-" ? -0.1 : 0.1),
        );
    } else if (key === "l") {
      win.webContents.focus();
      win.webContents.send("atom:focus-address");
    } else if (key === "t") {
      if (input.shift) {
        const t = ws().closed?.pop();
        if (t) add(t.url);
      } else add();
    } else close(t.id);
  });
  const validateNavigation = (event) => {
    try {
      if (!/^https?:\/\//i.test(event.url)) throw Error("Недопустимый URL");
      normalize(event.url);
      if (
        event.isMainFrame !== false &&
        httpsOrigin(event.url) !== certificateGrants.get(wc.id)?.origin
      )
        certificateGrants.delete(wc.id);
    } catch {
      event.preventDefault();
    }
  };
  wc.on("will-navigate", validateNavigation);
  wc.on("will-redirect", validateNavigation);
  const update = (url) => {
    if (url && !url.startsWith("atom://")) {
      delete t.certificate;
      certificateChallenges.delete(wc.id);
      if (httpsOrigin(url) !== certificateGrants.get(wc.id)?.origin)
        certificateGrants.delete(wc.id);
      if (originOf(t.url) !== originOf(url)) {
        delete t.icon;
        if (!t.private && owner.siteIcons?.[originOf(url)])
          t.icon = owner.siteIcons[originOf(url)];
      }
      pushTrail(t, url);
      t.url = url;
      t.title = wc.getTitle() || url;
      if (!t.private) {
        historyEntryId = randomUUID();
        owner.history = [
          { id: historyEntryId, url, title: t.title, at: Date.now() },
          ...(owner.history || []),
        ].slice(0, 1000);
      }
      publish();
    }
  };
  wc.on("did-navigate", (_, url) => update(url));
  wc.on("did-navigate-in-page", (_, url, isMainFrame) => {
    if (isMainFrame) update(url);
  });
  wc.on("page-title-updated", (_, title) => {
    t.title = title;
    const entry =
      !t.private &&
      owner.history?.find((x) => x.id === historyEntryId && x.url === t.url);
    if (entry && title) entry.title = title;
    publish();
  });
  wc.on("did-start-loading", () => {
    t.loading = true;
    if (active()?.id === t.id) publish();
  });
  wc.on("did-stop-loading", () => {
    t.loading = false;
    if (active()?.id === t.id) publish();
  });
  wc.on("did-fail-load", (_, code, desc, url, main) => {
    if (main && code !== -3) {
      t.error = desc;
      if (/^https?:\/\//i.test(url)) {
        pushTrail(t, url);
        t.url = url;
        t.title = new URL(url).hostname;
      }
      logs.push({ level: "error", message: desc + " " + url });
      publish();
    }
  });
  wc.on("console-message", (event) => {
    const message = String(event.message ?? ""),
      level = event.level;
    logs.push({
      level:
        ["warning", "error"].includes(level) || level >= 2 ? "warning" : "info",
      message,
    });
    logs = logs.slice(-100);
    if (visible && active()?.id === t.id)
      win.webContents.send("atom:state", snapshot());
  });
  wc.loadURL(t.url).catch(() => {});
  return v;
}
function select(id) {
  const target = ws().tabs.find((t) => t.id === id);
  if (target) {
    delete target.deferred;
    if (htmlFullscreenTab && htmlFullscreenTab !== id)
      setHtmlFullscreen(htmlFullscreenTab, false);
    if (active()?.id !== id)
      views.get(active()?.id)?.webContents.stopFindInPage("clearSelection");
    if (active()?.id !== id)
      views.get(active()?.id)?.webContents.stopFindInPage("clearSelection");
    ws().active = id;
    logs = [];
    ensure(target);
    publish();
  }
}
function setZoom(value) {
  const t = active();
  if (!t || !Number.isFinite(value)) return;
  t.zoom = Math.round(Math.max(0.5, Math.min(2, value)) * 10) / 10;
  views.get(t.id)?.webContents.setZoomFactor(t.zoom);
  publish();
}
function cycleTab(delta) {
  const w = ws(),
    index = w.tabs.findIndex((t) => t.id === w.active);
  select(w.tabs[(index + delta + w.tabs.length) % w.tabs.length].id);
}
function toggleBookmark() {
  const t = active(),
    w = ws();
  if (!t || t.private || t.url === home) return;
  w.bookmarks ??= [];
  const i = w.bookmarks.findIndex((b) => b.url === t.url);
  if (i >= 0) w.bookmarks.splice(i, 1);
  else w.bookmarks.push({ url: t.url, title: t.title, icon: t.icon || "" });
  publish();
}
function add(url = "atom://new", privateTab = false) {
  const t = tab(url);
  if (privateTab) t.private = true;
  ws().tabs.push(t);
  ws().active = t.id;
  logs = [];
  ensure(t);
  publish();
  return t;
}
function loadTab(t, url) {
  delete t.deferred;
  if (htmlFullscreenTab === t.id) setHtmlFullscreen(t.id, false);
  delete t.error;
  delete t.certificate;
  const webContents = views.get(t.id)?.webContents;
  if (webContents) {
    certificateChallenges.delete(webContents.id);
    if (httpsOrigin(url) !== certificateGrants.get(webContents.id)?.origin)
      certificateGrants.delete(webContents.id);
  }
  if (originOf(t.url) !== originOf(url)) {
    delete t.icon;
    if (!t.private && ws().siteIcons?.[originOf(url)])
      t.icon = ws().siteIcons[originOf(url)];
  }
  const old = views.get(t.id);
  if (url.startsWith("atom://")) {
    removeView(t.id);
    t.url = url;
    t.title = tab(url).title;
  } else {
    t.url = url;
    t.title = url;
    if (old) old.webContents.loadURL(url).catch(() => {});
    else ensure(t);
  }
  publish();
}
function navigate(input) {
  const url = normalize(input, state.settings.searchEngine),
    t = active();
  if (!t) return add(url);
  pushTrail(t, url);
  loadTab(t, url);
}
function traverse(delta) {
  const t = active();
  if (!t?.trail) return;
  const next = t.cursor + delta;
  if (next < 0 || next >= t.trail.length) return;
  t.cursor = next;
  loadTab(t, t.trail[next]);
}
function close(id) {
  const w = ws(),
    i = w.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  if (htmlFullscreenTab === id) setHtmlFullscreen(id, false);
  const t = w.tabs[i];
  if (t.pinned) return;
  w.tabs.splice(i, 1);
  if (!t.private) {
    w.closed = [...(w.closed || []), t].slice(-30);
  }
  removeView(id);
  if (t.private)
    session
      .fromPartition("atom-private-" + id)
      .clearStorageData()
      .catch(() => {});
  if (!w.tabs.length) {
    const n = tab("atom://new");
    w.tabs.push(n);
  }
  if (w.active === id) w.active = w.tabs[Math.min(i, w.tabs.length - 1)].id;
  ensure(active());
  publish();
}
async function init() {
  filename = path.join(app.getPath("userData"), "atom-state.json");
  const hasStateFile = !process.env.ATOM_SMOKE && fs.existsSync(filename);
  let savedState = null;
  if (hasStateFile) {
    try {
      const candidate = JSON.parse(fs.readFileSync(filename, "utf8"));
      if (candidate.version === 1 && candidate.workspaces?.length)
        savedState = candidate;
    } catch {
      savedState = null;
    }
  }
  state = savedState || initial();
  state.onboardingStatus = initialOnboardingStatus({
    hasStateFile,
    savedStatus: savedState?.onboardingStatus,
    smoke: !!process.env.ATOM_SMOKE,
  });
  state.current = ws().id;
  for (const entry of state.downloads || []) {
    if (["progress", "paused"].includes(entry.status)) {
      entry.status = "interrupted";
      entry.speed = 0;
      entry.canResume = false;
    }
  }
  for (const key of [
    "conversations",
    "notes",
    "bookmarks",
    "history",
    "closed",
  ])
    if (state[key]) {
      state.workspaces[0][key] ??= state[key];
      delete state[key];
    }
  for (const workspace of state.workspaces) {
    chat.ensureThreads(workspace);
    seedShortcuts(workspace);
    if (Array.isArray(workspace.history)) {
      workspace.history = workspace.history
        .filter((x) => x && typeof x.url === "string" && Number.isFinite(x.at))
        .map((x) => ({ ...x, id: x.id || randomUUID() }));
    }
    for (const t of workspace.tabs) {
      delete t.loading;
      delete t.certificate;
      if (t.url === "atom://react") {
        t.url = home;
        t.title = "Новая вкладка";
        delete t.icon;
      }
      if (t.trail)
        t.trail = t.trail.map((url) => (url === "atom://react" ? home : url));
    }
  }
  if (!engines[state.settings.searchEngine])
    state.settings.searchEngine = "google";
  state.settings = { ...browserDefaults, ...state.settings };
  localMetrics = new LocalMetrics(app.getPath("userData"));
  state.accountApiBase = accountApiBase;
  await loadAccountSession();
  nativeTheme.themeSource = ["dark", "light", "system"].includes(
    state.settings.theme,
  )
    ? state.settings.theme
    : "system";
  nativeTheme.on("updated", () => {
    if (state.settings.theme === "system") {
      refreshWebScrollbars();
      publish();
    }
  });
  if (!process.env.ATOM_SMOKE && state.settings.startup !== "restore") {
    const w = ws(),
      first = tab(
        state.settings.startup === "home" ? state.settings.homeUrl : home,
      );
    w.closed = [
      ...(w.closed || []),
      ...w.tabs.filter((t) => !t.private && !t.pinned),
    ].slice(-30);
    w.tabs = [...w.tabs.filter((t) => t.pinned && !t.private), first];
    w.active = first.id;
  }
  win = new BrowserWindow({
    show: !process.env.ATOM_SMOKE || !!process.env.ATOM_VISUAL_SMOKE,
    frame: false,
    width: 1500,
    height: 950,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#101720",
    title: "Atom Browser",
    icon: path.join(__dirname, "../dist/atom-logo.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.on("resize", layout);
  win.on("maximize", publish);
  win.on("unmaximize", publish);
  win.on("enter-full-screen", publish);
  win.on("leave-full-screen", () => {
    if (!htmlFullscreenTab) manualFullscreen = false;
    publish();
  });
  win.on("enter-html-full-screen", () => {
    if (active()) setHtmlFullscreen(active().id, true);
  });
  win.on("leave-html-full-screen", () => {
    if (htmlFullscreenTab) setHtmlFullscreen(htmlFullscreenTab, false);
  });
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.key === "F11") {
      event.preventDefault();
      if (htmlFullscreenTab)
        views
          .get(htmlFullscreenTab)
          ?.webContents.executeJavaScript("document.exitFullscreen?.()", true)
          .catch(() => {});
      else toggleFullscreen();
    } else if (
      input.type === "keyDown" &&
      input.key === "Escape" &&
      manualFullscreen &&
      !htmlFullscreenTab
    ) {
      event.preventDefault();
      manualFullscreen = false;
      win.setFullScreen(false);
    }
  });
  if (process.env.ATOM_SMOKE)
    win.webContents.on("did-finish-load", () => {
      setTimeout(async () => {
        try {
          if (
            app.isPackaged &&
            (!updater?.canInstall ||
              updater.status().current !== require("../package.json").version)
          )
            throw Error("Packaged updater configuration failed");
          const ok = await win.webContents.executeJavaScript(
            "!!document.querySelector('.startSearch input') && !!document.querySelector('.startImport') && !!document.querySelector('.aititle') && !document.querySelector('.onboardingBackdrop')",
          );
          const capture = await win.webContents.capturePage();
          fs.writeFileSync(
            path.join(process.cwd(), ".smoke-data", "ui.png"),
            capture.toPNG(),
          );
          if (!ok) throw Error("Shell did not render");
          const settingsUi = await win.webContents
            .executeJavaScript(`(async()=>{
            const wait=()=>new Promise(r=>setTimeout(r,200));
            document.querySelector('button[title^="Показать или скрыть левую панель"]').click(); await wait();
            const hidden=!document.querySelector('.left');
            document.querySelector('button[title^="Показать или скрыть левую панель"]').click(); await wait();
            [...document.querySelectorAll('.left nav button')].find(x=>x.textContent.includes('Настройки')).click(); await wait();
            const settings=!!document.querySelector('.browserSettings') && !!document.querySelector('.appearanceDesigner input[type=color]');
            [...document.querySelectorAll('.browserSettings nav button')].find(x=>x.textContent.includes('Запуск и главная')).click(); await wait();
            const importAction=[...document.querySelectorAll('.browserSettings button')].some(x=>x.textContent.includes('Импортировать закладки или проект'));
            [...document.querySelectorAll('.browserSettings nav button')].find(x=>x.textContent.includes('Локальные метрики')).click(); await wait();
            const metrics=!!document.querySelector('.localMetricsSettings') && !!document.querySelector('.localMetricsSummary');
            [...document.querySelectorAll('.browserSettings nav button')].find(x=>x.textContent.includes('Обновления')).click(); await wait();
            const updates=!!document.querySelector('.updateSettings .updateStatus');
            await window.atom.send('updateCheck'); await wait();
            const updateText=document.querySelector('.updateStatus')?.textContent || '';
            const checked=['Опубликованные релизы не найдены','Установлена актуальная версия','Доступна новая версия'].some(x=>updateText.includes(x));
            document.querySelector('.dialoghead button').click(); await wait();
            document.querySelector('button[title="Расширения"]').click(); await wait();
            const extensions=!!document.querySelector('.extensionManager form');
            document.querySelector('.dialoghead button').click(); await wait();
            const chat=!!document.querySelector('.chatControls');
            [...document.querySelectorAll('.left nav button')].find(x=>x.textContent.includes('Настройки')).click(); await wait();
            return {hidden, settings, importAction, metrics, updates, checked, extensions, chat};
          })()`);
          if (Object.values(settingsUi).some((value) => !value))
            throw Error(
              "Sidebar or settings UI failed: " + JSON.stringify(settingsUi),
            );
          const marketUi = await win.webContents.executeJavaScript(`(async()=>{
            const wait=()=>new Promise(r=>setTimeout(r,200));
            document.querySelector('.dialoghead button').click(); await wait();
            document.querySelector('.sidebarCompactButton').click(); await wait();
            const compact=!!document.querySelector('.sidebar-compact .sidebarCompactButton');
            document.querySelector('.sidebarCompactButton').click(); await wait();
            [...document.querySelectorAll('.left nav button')].find(x=>x.textContent.includes('Магазин расширений')).click(); await wait();
            const cards=document.querySelectorAll('.marketCard').length;
            const input=document.querySelector('.marketSearch input');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'React');
            input.dispatchEvent(new Event('input',{bubbles:true})); await wait();
            const filtered=document.querySelectorAll('.marketCard').length;
            return {compact,cards,filtered};
          })()`);
          if (
            !marketUi.compact ||
            marketUi.cards < 5 ||
            marketUi.filtered !== 1
          )
            throw Error("Marketplace or compact sidebar failed");
          const marketTab = active().id;
          await win.webContents.executeJavaScript(
            `(async()=>{await window.atom.send('close',{id:${JSON.stringify(marketTab)}});await new Promise(r=>setTimeout(r,200));[...document.querySelectorAll('.left nav button')].find(x=>x.textContent.includes('Настройки')).click();await new Promise(r=>setTimeout(r,200));})()`,
          );
          fs.writeFileSync(
            path.join(process.cwd(), ".smoke-data", "settings.png"),
            (await win.webContents.capturePage()).toPNG(),
          );
          await win.webContents.executeJavaScript(
            "document.querySelector('.dialoghead button').click()",
          );
          const addressUi = await win.webContents.executeJavaScript(`(async()=>{
            const wait=()=>new Promise(r=>setTimeout(r,150)); await wait();
            const field=document.querySelector('.address input'); field.focus();
            field.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'test search');
            field.dispatchEvent(new Event('input',{bubbles:true})); await wait();
            const visible=!!document.querySelector('.addressSuggestions [role=option]');
            field.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
            return visible;
          })()`);
          if (!addressUi) throw Error("Address suggestions failed");
          let received;
          const server = require("node:http").createServer((req, res) => {
            if (req.url === "/download-test") {
              const body = Buffer.alloc(65536, 65);
              res.writeHead(200, {
                "Content-Type": "application/octet-stream",
                "Content-Disposition":
                  'attachment; filename="atom-smoke-download.bin"',
                "Content-Length": body.length,
              });
              res.end(body);
              return;
            }
            if (req.url === "/v1/embeddings") {
              let body = "";
              req.on("data", (chunk) => (body += chunk));
              req.on("end", () => {
                const input = JSON.parse(body).input;
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(
                  JSON.stringify({
                    data: input.map((_, index) => ({
                      index,
                      embedding: [1, 0],
                    })),
                  }),
                );
              });
              return;
            }
            if (req.url === "/favicon.svg") {
              res.writeHead(200, { "Content-Type": "image/svg+xml" });
              res.end(
                '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="14" fill="cyan"/></svg>',
              );
              return;
            }
            if (req.url === "/v1/chat/completions") {
              let body = "";
              req.on("data", (chunk) => (body += chunk));
              req.on("end", () => {
                received = JSON.parse(body);
                if (!received.stream) {
                  res.writeHead(200, { "Content-Type": "application/json" });
                  res.end(
                    JSON.stringify({
                      choices: [
                        {
                          message: {
                            content:
                              '{"steps":[{"tool":"list_tabs","args":{}},{"tool":"create_note","args":{"text":"Smoke note"}}]}',
                          },
                        },
                      ],
                    }),
                  );
                  return;
                }
                res.writeHead(200, { "Content-Type": "text/event-stream" });
                res.end(
                  'data: {"choices":[{"delta":{"content":"Atom response"}}]}\n\ndata: [DONE]\n\n',
                );
              });
              return;
            }
            res.writeHead(200, { "Content-Type": "text/html" });
            res.end(
              "<title>Atom smoke</title><link rel='icon' href='/favicon.svg'><p>Navigation test</p><a href='/next'>Next</a>",
            );
          });
          await new Promise((r) => server.listen(0, "127.0.0.1", r));
          const smokeExtension = {
            path: path.join(process.cwd(), "tests", "fixtures", "extension"),
          };
          await loadExtensionFor(ws(), smokeExtension);
          const testTab = add(
            "http://127.0.0.1:" + server.address().port + "/",
          );
          const wc = views.get(testTab.id).webContents;
          await new Promise((resolve, reject) => {
            const timer = setTimeout(
              () => reject(Error("Navigation timeout")),
              10000,
            );
            wc.once("did-finish-load", () => {
              clearTimeout(timer);
              resolve();
            });
            wc.once("did-fail-load", (_, code) => {
              clearTimeout(timer);
              reject(Error("Navigation failed " + code));
            });
          });
          if (wc.getTitle() !== "Atom smoke")
            throw Error("Unexpected page title");
          for (
            let i = 0;
            i < 30 &&
            !(await wc.executeJavaScript(
              "getComputedStyle(document.documentElement, '::-webkit-scrollbar-thumb').backgroundColor !== 'rgba(0, 0, 0, 0)'",
            ));
            i++
          )
            await new Promise((r) => setTimeout(r, 100));
          const scrollbarStyled = await wc.executeJavaScript(
            "getComputedStyle(document.documentElement, '::-webkit-scrollbar-thumb').backgroundColor",
          );
          if (!scrollbarStyled || scrollbarStyled === "rgba(0, 0, 0, 0)")
            throw Error("Page scrollbar styling failed");
          const originalAccent = state.settings.accentColor;
          await win.webContents.executeJavaScript(
            "window.atom.send('settings',{accentColor:'#ff6600'})",
          );
          let updatedScrollbar = scrollbarStyled;
          for (let i = 0; i < 30 && updatedScrollbar === scrollbarStyled; i++) {
            await new Promise((r) => setTimeout(r, 100));
            updatedScrollbar = await wc.executeJavaScript(
              "getComputedStyle(document.documentElement, '::-webkit-scrollbar-thumb').backgroundColor",
            );
          }
          await win.webContents.executeJavaScript(
            "window.atom.send('settings',{accentColor:" +
              JSON.stringify(originalAccent) +
              "})",
          );
          if (updatedScrollbar === scrollbarStyled)
            throw Error("Scrollbar theme update failed");
          for (
            let i = 0;
            i < 50 &&
            !(await wc.executeJavaScript(
              "document.documentElement.dataset.atomExtension === 'ready'",
            ));
            i++
          )
            await new Promise((r) => setTimeout(r, 100));
          if (
            !(await wc.executeJavaScript(
              "document.documentElement.dataset.atomExtension === 'ready'",
            ))
          )
            throw Error("Extension content script failed");
          const smokeId = randomUUID();
          ws().extensions = [
            ...(ws().extensions || []),
            { ...smokeExtension, id: smokeId, name: "Smoke" },
          ];
          const popup = await openExtensionPopup(smokeId);
          let popupTitle = popup.webContents.getTitle();
          for (let i = 0; i < 30 && !popupTitle.endsWith(testTab.url); i++) {
            await new Promise((r) => setTimeout(r, 100));
            popupTitle = popup.webContents.getTitle();
          }
          if (!popupTitle.startsWith("Atom Extension Popup | "))
            throw Error("Extension popup failed");
          if (
            process.env.ATOM_VISUAL_SMOKE &&
            !popupTitle.endsWith(testTab.url)
          )
            throw Error(
              "Extension popup did not receive the active website: " +
                popupTitle,
            );
          popup.close();
          session
            .fromPartition("persist:atom-" + ws().id)
            .extensions.removeExtension(smokeExtension.runtimeId);
          ws().extensions = ws().extensions.filter((x) => x.id !== smokeId);
          for (
            let i = 0;
            i < 30 &&
            !ws().history?.some(
              (x) => x.url === testTab.url && x.title === "Atom smoke",
            );
            i++
          )
            await new Promise((r) => setTimeout(r, 100));
          if (
            !ws().history?.some(
              (x) => x.url === testTab.url && x.title === "Atom smoke",
            )
          )
            throw Error("History title was not updated");
          const historyUi = await win.webContents.executeJavaScript(`(async()=>{
            [...document.querySelectorAll('.left nav button')].find(x=>x.textContent.includes('История')).click();
            await new Promise(r=>setTimeout(r,300));
            return !!document.querySelector('.historySearch input') && !!document.querySelector('.historyRow .historyText');
          })()`);
          if (!historyUi) throw Error("History page failed");
          fs.writeFileSync(
            path.join(process.cwd(), ".smoke-data", "history.png"),
            (await win.webContents.capturePage()).toPNG(),
          );
          close(active().id);
          if (active().id !== testTab.id)
            throw Error("History tab close failed");
          for (let i = 0; i < 50 && !testTab.icon; i++)
            await new Promise((r) => setTimeout(r, 100));
          if (!testTab.icon?.startsWith("data:image/"))
            throw Error("Site favicon not loaded");
          const nextPage = new Promise((resolve, reject) => {
            const timer = setTimeout(
              () => reject(Error("Link navigation timeout")),
              10000,
            );
            wc.once("did-finish-load", () => {
              clearTimeout(timer);
              resolve();
            });
          });
          await wc.executeJavaScript(
            "setTimeout(() => document.querySelector('a').click(), 0)",
          );
          await nextPage;
          if (!wc.getURL().endsWith("/next"))
            throw Error("Link navigation failed");
          const nextUrl = wc.getURL();
          await win.webContents.executeJavaScript(
            "window.atom.send('knowledgePage')",
          );
          const knowledgeResults = await win.webContents.executeJavaScript(
            "window.atom.send('knowledgeSearch',{query:'Navigation test'})",
          );
          if (!knowledgeResults.length)
            throw Error("Knowledge retrieval failed");
          const knowledgeStore = knowledgeFor(),
            indexed = knowledgeStore.read();
          indexed[0].indexKey =
            "http://127.0.0.1:" + server.address().port + "/v1|smoke";
          indexed[0].vectors = indexed[0].parts.map(() => [1, 0]);
          knowledgeStore.write(indexed);
          const oldEndpoint = state.settings.endpoint;
          state.settings.endpoint =
            "http://127.0.0.1:" + server.address().port + "/v1";
          const semanticResults = await win.webContents.executeJavaScript(
            "window.atom.send('knowledgeSearch',{query:'semantic query',semantic:true,model:'smoke'})",
          );
          state.settings.endpoint = oldEndpoint;
          knowledgeStore.remove();
          if (!semanticResults.length) throw Error("Semantic retrieval failed");
          navigate(home);
          traverse(-1);
          if (active().url !== nextUrl) throw Error("Back navigation failed");
          close(testTab.id);
          const privateTab = add("atom://new", true);
          navigate("http://127.0.0.1:" + server.address().port + "/?private=1");
          if (fs.readFileSync(filename, "utf8").includes("private=1"))
            throw Error("Private tab persisted");
          close(privateTab.id);
          select(ws().tabs.find((tab) => tab.url === home).id);
          const oldSettings = { ...state.settings };
          const oldChat = ws().conversations;
          state.settings = {
            ...state.settings,
            endpoint: "http://127.0.0.1:" + server.address().port + "/v1",
            model: "smoke",
            context: true,
          };
          await win.webContents.executeJavaScript(
            "(async()=>{const p=await window.atom.send('contextPreview');return window.atom.send('ai',{prompt:'Smoke test',context:p.text})})()",
          );
          if (
            received?.model !== "smoke" ||
            !received.messages.some((message) =>
              message.content.includes(home),
            ) ||
            ws().conversations?.at(-1)?.content !== "Atom response"
          )
            throw Error("AI streaming failed");
          await win.webContents.executeJavaScript(
            "(async()=>{await window.atom.send('chatNew');await window.atom.send('settings',{aiModeModels:{code:'smoke-code'},aiTemperature:0.4});await window.atom.send('ai',{prompt:'Review',mode:'code',attachments:[{name:'example.js',text:'const x = 1;'}]})})()",
          );
          if (
            received?.model !== "smoke-code" ||
            received.temperature !== 0.4 ||
            !received.messages.some((m) => m.content.includes("example.js")) ||
            !received.messages[0].content.includes("разработкой")
          )
            throw Error("AI modes or attachments failed");
          state.settings = oldSettings;
          ws().conversations = oldChat || [];
          const oldAgent = ws().agent,
            oldNotes = ws().notes;
          state.settings = {
            ...state.settings,
            endpoint: "http://127.0.0.1:" + server.address().port + "/v1",
            model: "smoke",
          };
          await win.webContents.executeJavaScript(
            "(async()=>{await window.atom.send('agentPlanAI',{goal:'List tabs and save a note'});await window.atom.send('agentStep');await window.atom.send('agentStep')})()",
          );
          if (
            ws().agent?.status !== "completed" ||
            !ws().notes?.includes("Smoke note")
          )
            throw Error("Agent execution failed");
          const response = await win.webContents.executeJavaScript(
            "window.atom.send('httpRequest',{method:'GET',url:'http://127.0.0.1:" +
              server.address().port +
              "/next',headers:'{}'})",
          );
          if (
            response.status !== 200 ||
            !response.body.includes("Navigation test")
          )
            throw Error("HTTP tester failed");
          state.settings = oldSettings;
          ws().agent = oldAgent;
          ws().notes = oldNotes;
          const downloadDir = fs.mkdtempSync(
            path.join(process.cwd(), ".smoke-data", "download-"),
          );
          try {
            state.settings = {
              ...oldSettings,
              askDownload: false,
              downloadDir,
            };
            const previousIds = new Set(
              (state.downloads || []).map((x) => x.id),
            );
            const downloadTab = add(
              "http://127.0.0.1:" + server.address().port + "/",
            );
            const downloadWc = views.get(downloadTab.id)?.webContents;
            if (!downloadWc || downloadWc.isDestroyed())
              throw Error("Download tab was not created");
            downloadWc.downloadURL(
              "http://127.0.0.1:" + server.address().port + "/download-test",
            );
            let entry;
            for (let i = 0; i < 100; i++) {
              entry = state.downloads?.find((x) => !previousIds.has(x.id));
              if (entry?.status === "completed") break;
              await new Promise((r) => setTimeout(r, 100));
            }
            if (
              entry?.status !== "completed" ||
              entry.received !== 65536 ||
              !fs.existsSync(entry.path)
            )
              throw Error("Download failed: " + JSON.stringify(entry));
            await win.webContents.executeJavaScript(
              "window.atom.send('downloadsPage')",
            );
            await new Promise((r) => setTimeout(r, 300));
            if (
              !(await win.webContents.executeJavaScript(
                "!!document.querySelector('.downloadCard .downloadDetails')",
              ))
            )
              throw Error("Downloads page failed");
            close(downloadTab.id);
            state.downloads = (state.downloads || []).filter((x) =>
              previousIds.has(x.id),
            );
          } finally {
            state.settings = oldSettings;
            fs.rmSync(downloadDir, { recursive: true, force: true });
          }
          if (process.env.ATOM_TLS_FIXTURE) {
            const fixture = process.env.ATOM_TLS_FIXTURE;
            const tls = require("node:https").createServer(
              {
                key: fs.readFileSync(path.join(fixture, "key.pem")),
                cert: fs.readFileSync(path.join(fixture, "cert.pem")),
              },
              (_, res) => res.end("<title>TLS smoke</title>OK"),
            );
            await new Promise((r) => tls.listen(0, "127.0.0.1", r));
            const tlsTab = add("https://127.0.0.1:" + tls.address().port + "/");
            try {
              for (let i = 0; i < 100 && !tlsTab.certificate; i++)
                await new Promise((r) => setTimeout(r, 100));
              if (!tlsTab.certificate?.canContinue)
                throw Error("Certificate warning missing");
              await win.webContents.executeJavaScript(
                "window.atom.send('certificateContinue',{id:" +
                  JSON.stringify(tlsTab.id) +
                  "})",
              );
              for (
                let i = 0;
                i < 100 &&
                (tlsTab.error ||
                  views.get(tlsTab.id)?.webContents.getTitle() !== "TLS smoke");
                i++
              )
                await new Promise((r) => setTimeout(r, 100));
              if (
                tlsTab.error ||
                views.get(tlsTab.id)?.webContents.getTitle() !== "TLS smoke"
              )
                throw Error("Certificate exception failed: " + tlsTab.error);
            } finally {
              close(tlsTab.id);
              tls.closeAllConnections();
              tls.close();
            }
          }
          await win.webContents.executeJavaScript(
            "document.querySelector('.sidebarHeading .workspace')?.click()",
          );
          await new Promise((resolve) => setTimeout(resolve, 200));
          const capsuleEntryVisible = await win.webContents
            .executeJavaScript(`({
            found: [...document.querySelectorAll('.dialog button')].some(button =>
              button.textContent.includes('Capsule этого пространства')
            ),
            workspaceButton: !!document.querySelector('.sidebarHeading .workspace'),
            dialog: document.querySelector('.dialog')?.textContent || ''
          })`);
          if (!capsuleEntryVisible.found)
            throw Error(
              "Capsule entry point is not visible in workspace menu: " +
                JSON.stringify(capsuleEntryVisible),
            );
          await win.webContents.executeJavaScript(
            "document.querySelector('.dialoghead button')?.click()",
          );
          await win.webContents.executeJavaScript(
            "document.querySelector('button[title=\"Открыть Atom Lens\"]')?.click()",
          );
          await new Promise((resolve) => setTimeout(resolve, 200));
          const lensPanelVisible = await win.webContents.executeJavaScript(
            `({
              title: document.querySelector('.aititle b')?.textContent || '',
              panel: !!document.querySelector('.lensPanel'),
              tab: [...document.querySelectorAll('.aitabs button')].some(button => button.textContent.trim() === 'Lens')
            })`,
          );
          if (
            lensPanelVisible.title !== "Atom Lens" ||
            !lensPanelVisible.panel ||
            !lensPanelVisible.tab
          )
            throw Error(
              "Lens panel is not available in the UI: " +
                JSON.stringify(lensPanelVisible),
            );
          const capsuleOwner = ws();
          const capsuleOwnerId = capsuleOwner.id;
          const oldCapsuleTabs = capsuleOwner.tabs;
          const oldCapsuleNotes = capsuleOwner.notes;
          const oldCapsuleRefs = capsuleOwner.capsules;
          const oldLensTables = capsuleOwner.lensTables;
          const oldLensEvidence = capsuleOwner.lensEvidence;
          const activeSmokeTab = active();
          capsuleOwner.tabs = [
            activeSmokeTab,
            ...Array.from({ length: 19 }, (_, index) => {
              const deferred = tab(`https://qa-${index}.com/item/${index}`);
              deferred.title = `QA source ${index + 1}`;
              deferred.deferred = true;
              return deferred;
            }),
          ];
          capsuleOwner.active = activeSmokeTab.id;
          const performanceTable = lens.createTable(
            capsuleOwner,
            "AB-09 performance fixture",
          );
          const performancePrice = lens.addColumn(
            capsuleOwner,
            performanceTable.id,
            { name: "Synthetic value", type: "number" },
          );
          for (let index = 0; index < 100; index++) {
            const row = lens.addRow(
              capsuleOwner,
              performanceTable.id,
              `Fact ${index + 1}`,
            );
            lens.setManualValue(
              capsuleOwner,
              performanceTable.id,
              row.id,
              performancePrice.id,
              index + 100,
            );
          }
          publish();
          await new Promise((resolve) => setTimeout(resolve, 200));
          const ab09Performance = await win.webContents.executeJavaScript(
            `(async()=>{
              // Smoke runs with a hidden Electron window, where requestAnimationFrame
              // may be suspended indefinitely. A short timer lets renderer updates settle.
              const frame=()=>new Promise(resolve=>setTimeout(resolve,16));
              const samples=[];
              const buttons=[...document.querySelectorAll('.aitabs button')];
              const lensButton=buttons.find(button=>button.textContent.trim()==='Lens');
              const chatButton=buttons.find(button=>button.textContent.trim()==='Чат');
              if (!lensButton || !chatButton) throw Error('Performance fixture cannot find Lens controls');
              for (let index=0; index<20; index++) {
                chatButton.click(); await frame();
                const started=performance.now();
                lensButton.click(); await frame(); await frame();
                if (document.querySelectorAll('.lensGrid tbody tr').length < 100) throw Error('Lens did not render all fixture facts');
                samples.push(performance.now()-started);
              }
              const sorted=[...samples].sort((a,b)=>a-b);
              const p95=sorted[Math.ceil(sorted.length*0.95)-1];
              if (p95 > 1000) throw Error('Lens open p95 exceeded 1000 ms: '+p95);
              return {samples, p95Ms:p95, renderedRows:document.querySelectorAll('.lensGrid tbody tr').length};
            })()`,
          );
          const factPerformance = await win.webContents.executeJavaScript(
            `(async()=>{
              const samples=[];
              const frame=()=>new Promise(resolve=>setTimeout(resolve,16));
              for (let index=0; index<20; index++) {
                const started=performance.now();
                const row=await window.atom.send('lens',{operation:'rowAdd',tableId:${JSON.stringify(performanceTable.id)},label:'Measured '+index});
                await window.atom.send('lens',{operation:'cellSet',tableId:${JSON.stringify(performanceTable.id)},rowId:row.id,columnId:${JSON.stringify(performancePrice.id)},value:200+index});
                await frame();
                samples.push(performance.now()-started);
              }
              const sorted=[...samples].sort((a,b)=>a-b);
              return {samples,p95Ms:sorted[Math.ceil(sorted.length*0.95)-1]};
            })()`,
          );
          if (factPerformance.p95Ms > 300)
            throw Error(
              "Local fact p95 exceeded 300 ms: " + factPerformance.p95Ms,
            );
          const roundTripPerformance = await win.webContents.executeJavaScript(
            `(async()=>{
              const samples=[];
              for (let index=0; index<20; index++) {
                const started=performance.now();
                const preview=await window.atom.send('capsulePreview');
                const selectedIds=preview.items.filter(item=>item.defaultSelected).map(item=>item.id);
                const saved=await window.atom.send('capsuleSave',{id:preview.id,hash:preview.hash,selectedIds,title:'AB-09 perf '+index,description:'Synthetic QA fixture',nextStep:''});
                if (!saved?.ok) throw Error('Measured Capsule save failed');
                const restored=await window.atom.send('capsuleRestore',{id:saved.id,name:'AB-09 perf'});
                if (!restored?.ok) throw Error('Measured Capsule restore failed');
                samples.push(performance.now()-started);
                await window.atom.send('workspace',{id:${JSON.stringify(capsuleOwnerId)}});
                await window.atom.send('capsuleDelete',{id:saved.id});
                await window.atom.send('deleteWorkspace',{id:restored.workspaceId});
              }
              const sorted=[...samples].sort((a,b)=>a-b);
              return {samples,p95Ms:sorted[Math.ceil(sorted.length*0.95)-1]};
            })()`,
          );
          if (roundTripPerformance.p95Ms > 2000)
            throw Error(
              "Capsule save/restore p95 exceeded 2000 ms: " +
                roundTripPerformance.p95Ms,
            );
          capsuleOwner.tabs = oldCapsuleTabs;
          publish();
          const ab09Qa = {
            lensOpenP95Ms: ab09Performance.p95Ms,
            factAddP95Ms: factPerformance.p95Ms,
            capsuleRoundTripP95Ms: roundTripPerformance.p95Ms,
            performanceSamples: 20,
            hardware: {
              platform: process.platform,
              release: os.release(),
              arch: process.arch,
              cpu: os.cpus()[0]?.model || "unknown",
              logicalCpus: os.cpus().length,
              memoryGiB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
              electron: process.versions.electron,
              chromium: process.versions.chrome,
              app: app.getVersion(),
            },
          };
          const uiLensTable = await win.webContents.executeJavaScript(
            "window.atom.send('lens',{operation:'tableCreate',name:'UI Draft Smoke'})",
          );
          await win.webContents.executeJavaScript(
            "document.querySelector('.sidebarHeading .workspace')?.click()",
          );
          await new Promise((resolve) => setTimeout(resolve, 200));
          await win.webContents.executeJavaScript(
            `[...document.querySelectorAll('.dialog button')].find(button => button.textContent.includes('Capsule этого пространства'))?.click()`,
          );
          await new Promise((resolve) => setTimeout(resolve, 200));
          await win.webContents.executeJavaScript(
            `[...document.querySelectorAll('.capsuleWorkspaceActions button')].find(button => button.textContent.includes('Сохранить Capsule'))?.click()`,
          );
          await new Promise((resolve) => setTimeout(resolve, 200));
          await win.webContents.executeJavaScript(
            `[...document.querySelectorAll('.switchImportActions button')].find(button => button.textContent.trim() === 'Экспорт .atom')?.click()`,
          );
          await new Promise((resolve) => setTimeout(resolve, 200));
          const capsuleDraftEditorVisible =
            await win.webContents.executeJavaScript(
              "!!document.querySelector('.capsuleDraftEditor textarea')",
            );
          if (!uiLensTable?.id || !capsuleDraftEditorVisible)
            throw Error("Capsule field editor is not available in the UI");
          await win.webContents.executeJavaScript(
            `[...document.querySelectorAll('.capsuleDraftEditor button')].find(button => button.textContent.includes('Назад к выбору'))?.click()`,
          );
          await new Promise((resolve) => setTimeout(resolve, 100));
          await win.webContents.executeJavaScript(
            `[...document.querySelectorAll('.switchImportActions button')].find(button => button.textContent.trim() === 'Отмена')?.click()`,
          );
          await new Promise((resolve) => setTimeout(resolve, 150));
          let smokeCapsuleId = null;
          let smokeRestoredId = null;
          const sendSmokeAction = (action, data = {}) =>
            win.webContents.executeJavaScript(
              "window.atom.send(" +
                JSON.stringify(action) +
                "," +
                JSON.stringify(data) +
                ")",
            );
          try {
            const capsuleTab = tab("https://example.com/capsule-smoke");
            capsuleTab.title = "Capsule smoke source";
            capsuleTab.group = "Fixture";
            capsuleTab.pinned = true;
            capsuleOwner.tabs = [...capsuleOwner.tabs, capsuleTab];
            capsuleOwner.notes = "Capsule smoke note apiKey=smoke-canary";
            const lensTable = await sendSmokeAction("lens", {
              operation: "tableCreate",
              name: "Smoke Lens",
            });
            const lensColumn = await sendSmokeAction("lens", {
              operation: "columnAdd",
              tableId: lensTable.id,
              column: { name: "Цена", type: "currency", currencyCode: "RUB" },
            });
            const lensRow = await sendSmokeAction("lens", {
              operation: "rowAdd",
              tableId: lensTable.id,
              label: "Тестовая модель",
            });
            await sendSmokeAction("lens", {
              operation: "cellSet",
              tableId: lensTable.id,
              rowId: lensRow.id,
              columnId: lensColumn.id,
              value: "59900",
              comment: "apiKey=smoke-canary",
            });
            const lensCsvPreview = await sendSmokeAction("lensExportPreview", {
              tableId: lensTable.id,
              format: "csv",
            });
            let lensCsvExport = await sendSmokeAction("lensExportCommit", {
              id: lensCsvPreview.id,
              records: lensCsvPreview.records,
            });
            if (lensCsvExport?.requiresConfirmation)
              lensCsvExport = await sendSmokeAction("lensExportCommit", {
                id: lensCsvPreview.id,
                records: lensCsvPreview.records,
                confirmWarnings: true,
              });
            if (
              !lensCsvExport?.ok ||
              !/59[\s\u00a0]900/.test(
                fs.readFileSync(lensCsvExport.path, "utf8"),
              )
            )
              throw Error("Lens CSV export failed");
            const lensMarkdownPreview = await sendSmokeAction(
              "lensExportPreview",
              { tableId: lensTable.id, format: "md" },
            );
            let lensMarkdownExport = await sendSmokeAction("lensExportCommit", {
              id: lensMarkdownPreview.id,
              records: lensMarkdownPreview.records,
            });
            if (lensMarkdownExport?.requiresConfirmation)
              lensMarkdownExport = await sendSmokeAction("lensExportCommit", {
                id: lensMarkdownPreview.id,
                records: lensMarkdownPreview.records,
                confirmWarnings: true,
              });
            if (
              !lensMarkdownExport?.ok ||
              !fs
                .readFileSync(lensMarkdownExport.path, "utf8")
                .includes("Тестовая модель")
            )
              throw Error("Lens Markdown export failed");
            const preview = await sendSmokeAction("capsulePreview");
            if (
              !preview.items.some(
                (item) => item.type === "lensTable" && item.id === lensTable.id,
              )
            )
              throw Error("Lens table is missing from Capsule preview");
            const selectedIds = preview.items
              .filter((item) => item.defaultSelected)
              .map((item) => item.id);
            const savedCapsule = await sendSmokeAction("capsuleSave", {
              id: preview.id,
              hash: preview.hash,
              selectedIds,
              title: "Smoke Capsule",
              description: "Local workflow check",
              nextStep: "Restore it",
            });
            if (!savedCapsule?.ok) throw Error("Capsule save failed");
            smokeCapsuleId = savedCapsule.id;
            const listed = await sendSmokeAction("capsulesList");
            if (!listed.some((item) => item.id === smokeCapsuleId))
              throw Error("Saved Capsule was not listed");
            const storedDraft = await sendSmokeAction(
              "capsuleStoredExportDraft",
              { id: smokeCapsuleId },
            );
            const storedPayload = {
              id: storedDraft.id,
              hash: storedDraft.hash,
              draft: storedDraft.draft,
              draftHash: storedDraft.draftHash,
              format: "atom",
            };
            let storedExport = await sendSmokeAction(
              "capsuleExport",
              storedPayload,
            );
            if (storedExport?.requiresConfirmation)
              storedExport = await sendSmokeAction("capsuleExport", {
                ...storedPayload,
                confirmWarnings: true,
              });
            if (
              !storedExport?.ok ||
              JSON.parse(fs.readFileSync(storedExport.path, "utf8")).id !==
                smokeCapsuleId
            )
              throw Error("Saved Capsule export failed");
            const restored = await sendSmokeAction("capsuleRestore", {
              id: smokeCapsuleId,
              name: "Smoke restored",
            });
            if (!restored?.ok) throw Error("Capsule restore failed");
            smokeRestoredId = restored.workspaceId;
            const restoredWorkspace = state.workspaces.find(
              (workspace) => workspace.id === smokeRestoredId,
            );
            if (
              !restoredWorkspace?.tabs.some(
                (savedTab) =>
                  savedTab.url === "https://example.com/capsule-smoke" &&
                  savedTab.deferred &&
                  savedTab.group === "Fixture" &&
                  savedTab.pinned,
              ) ||
              restoredWorkspace.notes !==
                "Capsule smoke note apiKey=smoke-canary" ||
              !restoredWorkspace.lensTables?.some(
                (table) =>
                  table.name === "Smoke Lens" &&
                  table.rows[0].cells[
                    table.columns.find((column) => column.name === "Цена")?.id
                  ]?.value === 59900,
              )
            )
              throw Error("Capsule restore did not preserve Lens data safely");
            state.current = capsuleOwnerId;
            for (const format of ["atom", "html"]) {
              const transferPreview = await sendSmokeAction("capsulePreview");
              const transferDraft = await sendSmokeAction(
                "capsuleExportDraft",
                {
                  id: transferPreview.id,
                  hash: transferPreview.hash,
                  selectedIds: transferPreview.items
                    .filter((item) => item.defaultSelected)
                    .map((item) => item.id),
                  title: "Smoke transfer",
                  description: "Static export smoke",
                  nextStep: "",
                },
              );
              const exportPayload = {
                id: transferPreview.id,
                hash: transferPreview.hash,
                draft: transferDraft.draft,
                draftHash: transferDraft.draftHash,
                format,
              };
              let exportResult = await sendSmokeAction(
                "capsuleExport",
                exportPayload,
              );
              if (exportResult?.requiresConfirmation)
                exportResult = await sendSmokeAction("capsuleExport", {
                  ...exportPayload,
                  confirmWarnings: true,
                });
              if (!exportResult?.ok)
                throw Error(`Capsule ${format} export failed`);
              const exported = fs.readFileSync(exportResult.path, "utf8");
              if (
                format === "atom"
                  ? JSON.parse(exported).format !== "atom-capsule"
                  : !exported.includes("default-src 'none'") ||
                    exported.includes("<script")
              )
                throw Error(`Capsule ${format} export was unsafe or invalid`);
            }
            state.current = smokeRestoredId;
            await sendSmokeAction("capsuleDelete", { id: smokeCapsuleId });
            state.current = capsuleOwnerId;
            await sendSmokeAction("capsuleDelete", { id: smokeCapsuleId });
          } finally {
            state.current = capsuleOwnerId;
            capsuleOwner.tabs = oldCapsuleTabs;
            capsuleOwner.notes = oldCapsuleNotes;
            if (oldCapsuleRefs === undefined) delete capsuleOwner.capsules;
            else capsuleOwner.capsules = oldCapsuleRefs;
            if (oldLensTables === undefined) delete capsuleOwner.lensTables;
            else capsuleOwner.lensTables = oldLensTables;
            if (oldLensEvidence === undefined) delete capsuleOwner.lensEvidence;
            else capsuleOwner.lensEvidence = oldLensEvidence;
            if (smokeRestoredId) {
              const restoredWorkspace = state.workspaces.find(
                (workspace) => workspace.id === smokeRestoredId,
              );
              if (restoredWorkspace) knowledgeFor(smokeRestoredId).remove();
              state.workspaces = state.workspaces.filter(
                (workspace) => workspace.id !== smokeRestoredId,
              );
            }
            if (smokeCapsuleId)
              new CapsuleStore(app.getPath("userData")).remove(smokeCapsuleId);
            for (const extension of ["csv", "md", "atom", "html"])
              fs.rmSync(
                path.join(
                  app.getPath("userData"),
                  `smoke-export-${extension === "csv" || extension === "md" ? "lens" : "capsule"}.${extension}`,
                ),
                { force: true },
              );
          }
          publish();
          server.close();
          console.log(
            "ATOM_SMOKE_UI_NAVIGATION_PRIVACY_AI_LENS_CAPSULE",
            ok,
            JSON.stringify(ab09Qa),
          );
          smokeResult({
            status: "passed",
            capsule: "passed",
            lens: "passed",
            ab09: ab09Qa,
          });
          app.exit(0);
        } catch (e) {
          console.error(e);
          smokeResult({ status: "failed", error: String(e.stack || e) });
          app.exit(1);
        }
      }, 1200);
    });
  Menu.setApplicationMenu(null);
  win.webContents.on("did-finish-load", () => {
    ensure(active());
    publish();
  });
  win.loadFile(path.join(__dirname, "../dist/index.html"));
  win.on("closed", () => {
    win = null;
    views.clear();
  });
}
if (hasInstanceLock)
  app.whenReady().then(async () => {
    try {
      const installDir = path.dirname(process.execPath);
      const helperSource = path.join(__dirname, "update-helper.ps1");
      const canInstall =
        process.platform === "win32" &&
        process.arch === "x64" &&
        app.isPackaged &&
        path.basename(process.execPath).toLowerCase() === "atom browser.exe" &&
        fs.existsSync(helperSource);
      updater = new GitHubUpdater({
        repo: updateConfig.repository,
        current: app.getVersion(),
        dir: path.join(app.getPath("userData"), "updates"),
        canInstall,
        installDir,
        helperSource,
        ...(process.env.ATOM_SMOKE
          ? { fetcher: async () => new Response(null, { status: 404 }) }
          : {}),
        onChange: (status) => {
          if (win && !win.isDestroyed())
            win.webContents.send("atom:update", status);
        },
      });
      if (process.env.ATOM_SMOKE && app.isPackaged && !canInstall)
        throw Error("Packaged updater unavailable");
      if (!process.env.ATOM_SMOKE && (await updater.applyOnStartup())) {
        app.quit();
        return;
      }
    } catch (e) {
      console.error("Update initialization:", e);
    }
    await init();
    updater?.start();
  });
app.on("before-quit", () => {
  updater?.stop();
  localMetrics?.close();
  if (state) save();
});
app.on("window-all-closed", () => app.quit());
ipcMain.handle("atom:action", async (e, type, d = {}) => {
  if (!win || win.isDestroyed()) return;
  if (e.sender !== win.webContents) throw Error("Forbidden");
  switch (type) {
    case "get":
      return snapshot();
    case "onboardingComplete":
      if (typeof d.localMetricsEnabled === "boolean")
        localMetrics.setEnabled(d.localMetricsEnabled);
      state.onboardingStatus = "complete";
      publish();
      return { ok: true };
    case "onboardingImportStart":
      if (typeof d.localMetricsEnabled === "boolean") {
        localMetrics.setEnabled(d.localMetricsEnabled);
        publish();
      }
      return createSwitchImportPreview();
    case "demoCapsuleOpen": {
      if (typeof d.localMetricsEnabled === "boolean")
        localMetrics.setEnabled(d.localMetricsEnabled);
      const owner = ws();
      const store = new CapsuleStore(app.getPath("userData"));
      let capsule = null;
      if (state.demoCapsuleId) {
        try {
          capsule = store.get(state.demoCapsuleId);
        } catch {}
      }
      if (!capsule) {
        capsule = createDemoCapsule(owner.id);
        store.write(capsule);
        state.demoCapsuleId = capsule.id;
      }
      owner.capsules = [...new Set([...(owner.capsules || []), capsule.id])];
      const restored = restoreSnapshot(capsule, "Демо · сравнение ноутбуков", {
        tabFactory: tab,
      });
      const previous = ws();
      for (const viewId of [...views.keys()]) removeView(viewId);
      if (previous !== restored) unloadWorkspaceExtensions(previous);
      state.workspaces.push(restored);
      state.current = restored.id;
      state.onboardingStatus = "complete";
      logs = [];
      recordMetric("first_project");
      recordMetric("resumed_capsule");
      ensure(active());
      publish();
      return { ok: true, workspaceId: restored.id, name: restored.name };
    }
    case "metricsToggle":
      if (typeof d.enabled !== "boolean")
        throw Error("Некорректная настройка локальных метрик");
      localMetrics.setEnabled(d.enabled);
      publish();
      return localMetrics.status();
    case "metricsClear": {
      const answer = await dialog.showMessageBox(win, {
        type: "question",
        buttons: ["Отмена", "Очистить локальные метрики"],
        defaultId: 0,
        cancelId: 0,
        message: "Очистить локальные метрики?",
        detail: "Будут удалены только локальные счётчики и длительности Atom.",
      });
      if (answer.response !== 1) return false;
      localMetrics.clear();
      publish();
      return localMetrics.status();
    }
    case "metricsExport": {
      const pick = await dialog.showSaveDialog(win, {
        defaultPath: "Atom-local-metrics.json",
        filters: [{ name: "Отчёт локальных метрик", extensions: ["json"] }],
      });
      if (pick.canceled) return { ok: false, cancelled: true };
      writeExportAtomically(
        pick.filePath,
        JSON.stringify(localMetrics.report(), null, 2),
      );
      return { ok: true, path: pick.filePath };
    }
    case "account": {
      const operation = String(d.operation || "");
      if (operation === "billingPlans") {
        const result = await accountCall("billingPlans");
        if (!result.ok)
          throw Error(result.error || "Не удалось загрузить тарифы Atom Browser");
        return result.data;
      }
      if (
        [
          "billingSubscription",
          "billingCheckout",
          "billingCancel",
          "billingPortal",
          "billingTestDetails",
          "billingTestComplete",
        ].includes(operation)
      ) {
        if (!accountSession)
          throw Error("Войдите в Atgex, чтобы управлять подпиской Atom Browser.");
        const accessToken =
          accountSession.access_token || accountSession.accessToken;
        let result;
        if (operation === "billingSubscription") {
          result = await accountCall("billingSubscription", {
            access_token: accessToken,
          });
        } else if (operation === "billingCheckout") {
          const successUrl = new URL(
              "/account?product=atombrowser&billing=success#subscriptions",
              accountApiBase,
            ).href,
            cancelUrl = new URL(
              "/account?product=atombrowser&billing=cancel#subscriptions",
              accountApiBase,
            ).href;
          result = await accountCall("billingCheckout", {
            access_token: accessToken,
            plan_id: String(d.planId || ""),
            interval: String(d.interval || "month"),
            success_url: successUrl,
            cancel_url: cancelUrl,
            idempotency_key: randomUUID(),
          });
        } else if (operation === "billingCancel") {
          result = await accountCall("billingCancel", {
            access_token: accessToken,
            at_period_end: d.atPeriodEnd === true,
          });
        } else if (operation === "billingPortal") {
          result = await accountCall("billingPortal", {
            access_token: accessToken,
          });
        } else {
          if (app.isPackaged)
            throw Error("Тестовая оплата доступна только в режиме разработки.");
          result = await accountCall(operation, {
            access_token: accessToken,
            checkout_id: String(d.checkoutId || ""),
          });
        }
        if (!result.ok && result.status === 401) {
          accountSession = null;
          await saveAccountSession();
          publish();
        }
        if (!result.ok)
          throw Error(result.error || "Не удалось выполнить действие с подпиской");
        if (operation === "billingCheckout") {
          const checkoutUrl = safeBillingExternalUrl(result.data.checkoutUrl),
            checkout = new URL(checkoutUrl),
            checkoutId = checkout.searchParams.get("checkoutId");
          if (
            !app.isPackaged &&
            checkout.origin === new URL(accountApiBase).origin &&
            checkout.pathname === "/test-checkout.html" &&
            checkoutId
          ) {
            const details = await accountCall("billingTestDetails", {
              access_token: accessToken,
              checkout_id: checkoutId,
            });
            if (!details.ok)
              throw Error(details.error || "Не удалось загрузить тестовый checkout");
            return { ...result.data, testCheckout: details.data };
          }
          await shell.openExternal(checkoutUrl);
        }
        if (operation === "billingPortal")
          await shell.openExternal(
            safeBillingExternalUrl(result.data.managementUrl),
          );
        return result.data;
      }
      if (["dataGet", "dataPut", "dataDelete"].includes(operation)) {
        if (!accountSession)
          throw Error("Войдите в Atgex, чтобы синхронизировать данные.");
        const accessToken =
          accountSession.access_token || accountSession.accessToken;
        const result = await accountCall(operation, {
          access_token: accessToken,
          app_id: String(d.appId || ""),
          key: String(d.key || ""),
          ...(operation === "dataPut" ? { value: d.value } : {}),
        });
        if (!result.ok && result.status === 401) {
          accountSession = null;
          await saveAccountSession();
          publish();
        }
        if (!result.ok)
          throw Error(result.error || "Не удалось синхронизировать данные");
        return result.data;
      }
      if (operation === "logout") {
        try {
          const accessToken =
            accountSession?.access_token || accountSession?.accessToken;
          if (accessToken)
            await accountCall("logout", { access_token: accessToken });
        } finally {
          accountSession = null;
          await saveAccountSession();
          publish();
        }
        return true;
      }
      if (operation === "login" || operation === "register") {
        if (!accountStorageAvailable)
          throw Error(
            "Системное защищённое хранилище недоступно; вход отключён, чтобы не сохранять токены без шифрования.",
          );
        const result = await accountCall(operation, {
          display_name: String(d.displayName || ""),
          email: String(d.email || ""),
          password: String(d.password || ""),
        });
        if (!result.ok)
          throw Error(result.error || "Не удалось войти в аккаунт");
        accountSession = { ...result.data, apiBase: accountApiBase };
        await saveAccountSession();
        publish();
        return accountSession.user;
      }
      if (operation === "account") {
        if (!accountSession) return { apiBase: accountApiBase, user: null };
        const accessToken =
          accountSession.access_token || accountSession.accessToken;
        let result = await accountCall("account", {
          access_token: accessToken,
        });
        if (!result.ok && result.status === 401) {
          accountSession = null;
          await saveAccountSession();
          publish();
          return { apiBase: accountApiBase, user: null };
        }
        if (!result.ok)
          throw Error(result.error || "Не удалось загрузить аккаунт");
        accountSession.user = result.data;
        await saveAccountSession();
        publish();
        return result.data;
      }
      throw Error("Неизвестное действие аккаунта");
    }
    case "updateCheck":
      if (!updater) throw Error("Обновления недоступны");
      await updater.check({ manual: true });
      break;
    case "updateAuto":
      if (!updater || typeof d.enabled !== "boolean")
        throw Error("Некорректная настройка");
      if (d.enabled) {
        const answer = await dialog.showMessageBox(win, {
          type: "warning",
          buttons: ["Оставить выключенной", "Включить автоустановку"],
          defaultId: 0,
          cancelId: 0,
          message: "Подпись издателя пока не проверяется",
          detail:
            "Канал помечен как контролируемая бета. SHA-256 проверяет целостность загруженного архива, но не подтверждает, кто опубликовал релиз. Автоустановка будет применяться только к пакетам из официального репозитория Atgex на GitHub.",
        });
        if (answer.response !== 1) return false;
      }
      updater.setAuto(d.enabled);
      break;
    case "updateInstall":
      if (!updater) throw Error("Обновления недоступны");
      {
        const answer = await dialog.showMessageBox(win, {
          type: "warning",
          buttons: ["Отмена", "Установить обновление"],
          defaultId: 0,
          cancelId: 0,
          message: "Установить релиз контролируемой беты?",
          detail:
            "Пакет получен из официального репозитория Atgex через HTTPS и проверен по SHA-256. Криптографическая подпись издателя пока отсутствует, поэтому SHA-256 не подтверждает подлинность источника.",
        });
        if (answer.response !== 1) return false;
      }
      await updater.applyPending();
      save();
      setTimeout(() => app.quit(), 150);
      break;
    case "knowledgeList":
      return knowledgeFor()
        .read()
        .map((d) => ({
          id: d.id,
          name: d.name,
          source: d.source,
          parts: d.parts.length,
          indexed: !!d.indexKey,
        }));
    case "knowledgeImport": {
      const owner = ws().id;
      const pick = await dialog.showOpenDialog(win, {
        properties: ["openFile", "multiSelections"],
        filters: [
          {
            name: "Текстовые документы",
            extensions: ["txt", "md", "csv", "json"],
          },
        ],
      });
      if (pick.canceled) return false;
      const store = knowledgeFor(owner),
        docs = store.read();
      for (const file of pick.filePaths.slice(0, 20)) {
        if (
          ![".txt", ".md", ".csv", ".json"].includes(
            path.extname(file).toLowerCase(),
          ) ||
          fs.statSync(file).size > 1000000
        )
          throw Error("Неподдерживаемый или слишком большой файл");
        knowledge.addDocument(
          docs,
          path.basename(file),
          fs.readFileSync(file, "utf8"),
        );
      }
      store.write(docs);
      return true;
    }
    case "knowledgePage": {
      const t = active(),
        wc = views.get(t.id)?.webContents;
      if (!wc || t.private || wc.isLoadingMainFrame())
        throw Error("Нужна загруженная обычная веб-страница");
      const store = knowledgeFor(),
        docs = store.read(),
        url = t.url,
        title = t.title;
      const text = await wc.executeJavaScript("document.body.innerText");
      if (wc.isDestroyed() || wc.getURL() !== url)
        throw Error("Страница изменилась");
      knowledge.addDocument(docs, title, String(text).slice(0, 250000), url);
      store.write(docs);
      return true;
    }
    case "knowledgeDelete": {
      const store = knowledgeFor(),
        docs = store.read();
      const doc = docs.find((x) => x.id === d.id);
      if (!doc) return false;
      const answer = await dialog.showMessageBox(win, {
        type: "question",
        buttons: ["Отмена", "Удалить"],
        defaultId: 0,
        cancelId: 0,
        message: "Удалить документ?",
        detail: doc.name,
      });
      if (answer.response !== 1) return false;
      store.write(store.read().filter((x) => x.id !== d.id));
      return true;
    }
    case "knowledgeSearch": {
      const docs = knowledgeFor().read(),
        query = String(d.query || "").slice(0, 2000);
      if (!d.semantic) return knowledge.search(docs, query);
      const model = String(d.model || "")
        .trim()
        .slice(0, 100);
      if (!model || !query) throw Error("Укажите модель и запрос");
      const settings = { ...state.settings },
        key = apiKey;
      const [vector] = await embedding(
        [query],
        model,
        settings,
        key,
        AbortSignal.timeout(30000),
      );
      return knowledge.search(
        docs.filter((x) => x.indexKey === settings.endpoint + "|" + model),
        query,
        vector,
        settings.endpoint + "|" + model,
      );
    }
    case "knowledgeIndex": {
      const store = knowledgeFor(),
        docs = store.read(),
        doc = docs.find((x) => x.id === d.id);
      const model = String(d.model || "")
        .trim()
        .slice(0, 100);
      if (
        !doc ||
        !model ||
        doc.parts.length > 80 ||
        docs
          .filter((x) => x.id !== doc.id && x.indexKey)
          .reduce((n, x) => n + x.parts.length, 0) +
          doc.parts.length >
          256
      )
        throw Error(
          "Нужна модель. Лимит индекса составляет 80 фрагментов на документ и 256 на пространство",
        );
      const settings = { ...state.settings },
        key = apiKey,
        vectors = [];
      const answer = await dialog.showMessageBox(win, {
        type: "question",
        buttons: ["Отмена", "Отправить"],
        defaultId: 0,
        cancelId: 0,
        message: "Отправить документ провайдеру embeddings?",
        detail: `${doc.name}\n${settings.endpoint}\n${model}\nЗапрос может быть платным.`,
      });
      if (answer.response !== 1) return false;
      const signal = AbortSignal.timeout(90000);
      for (let i = 0; i < doc.parts.length; i += 16)
        vectors.push(
          ...(await embedding(
            doc.parts.slice(i, i + 16),
            model,
            settings,
            key,
            signal,
          )),
        );
      const latest = store.read(),
        target = latest.find((x) => x.id === doc.id);
      if (!target) throw Error("Документ удалён");
      target.vectors = vectors;
      target.indexKey = settings.endpoint + "|" + model;
      store.write(latest);
      return true;
    }
    case "windowMin":
      win.minimize();
      return;
    case "windowMax":
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
      return;
    case "windowFullscreen":
      toggleFullscreen();
      return;
    case "windowClose":
      win.close();
      return;
    case "tabMenu":
      showTabMenu(d.id);
      return;
    case "sitePermission": {
      const t = active(),
        origin = originOf(t?.url);
      if (
        !origin ||
        t.private ||
        ![
          "media:audio",
          "media:video",
          "geolocation",
          "notifications",
          "clipboard-read",
        ].includes(d.permission)
      )
        throw Error("Недоступное разрешение");
      const owner = ws(),
        key = origin + " | " + d.permission;
      temporaryPermissions
        .get(session.fromPartition("persist:atom-" + owner.id))
        ?.delete(key);
      owner.permissions ??= {};
      if (d.value === "ask") delete owner.permissions[key];
      else if (["allow", "block"].includes(d.value))
        owner.permissions[key] = d.value === "allow";
      publish();
      break;
    }
    case "clearCurrentSite": {
      const t = active(),
        origin = originOf(t?.url),
        owner = ws();
      if (!origin || t.private) throw Error("Сайт недоступен");
      const answer = await dialog.showMessageBox(win, {
        type: "question",
        buttons: ["Отмена", "Удалить"],
        defaultId: 0,
        cancelId: 0,
        message: "Удалить данные сайта?",
        detail: origin + "\nВход на сайте может завершиться.",
      });
      if (answer.response === 1) {
        await session
          .fromPartition("persist:atom-" + owner.id)
          .clearStorageData({ origin });
        if (owner.permissions)
          for (const key of Object.keys(owner.permissions))
            if (key.startsWith(origin + " | ")) delete owner.permissions[key];
        publish();
      }
      break;
    }
    case "zoom":
      setZoom(Number(d.value));
      break;
    case "find": {
      const wc = views.get(active()?.id)?.webContents;
      if (wc && typeof d.text === "string" && d.text) {
        return wc.findInPage(d.text.slice(0, 1000), {
          findNext: !!d.next,
          forward: d.forward !== false,
        });
      }
      wc?.stopFindInPage("clearSelection");
      return;
    }
    case "findStop":
      views.get(active()?.id)?.webContents.stopFindInPage("clearSelection");
      return;
    case "bounds":
      bounds = {
        x: Math.round(d.x),
        y: Math.round(d.y),
        width: Math.max(0, Math.round(d.width)),
        height: Math.max(0, Math.round(d.height)),
      };
      visible = !!d.visible;
      layout();
      return;
    case "new":
      add(d.url ? normalize(d.url, state.settings.searchEngine) : home);
      break;
    case "marketplace": {
      const existing = ws().tabs.find(
        (t) => t.url === "atom://marketplace" && !t.private,
      );
      if (existing) select(existing.id);
      else add("atom://marketplace");
      break;
    }
    case "historyPage": {
      const existing = ws().tabs.find(
        (t) => t.url === "atom://history" && !t.private,
      );
      if (existing) select(existing.id);
      else add("atom://history");
      break;
    }
    case "downloadsPage": {
      const existing = ws().tabs.find(
        (t) => t.url === "atom://downloads" && !t.private,
      );
      if (existing) select(existing.id);
      else add("atom://downloads");
      break;
    }
    case "certificateContinue": {
      const t = active(),
        wc = views.get(t?.id)?.webContents;
      const challenge = wc && certificateChallenges.get(wc.id);
      if (
        !t ||
        t.id !== d.id ||
        !challenge ||
        !canOverride(challenge.error, challenge.url, challenge.fingerprint)
      )
        throw Error("Исключение сертификата недоступно");
      certificateGrants.set(wc.id, {
        origin: httpsOrigin(challenge.url),
        fingerprint: challenge.fingerprint,
      });
      loadTab(t, challenge.url);
      break;
    }
    case "openShortcut": {
      const url = normalize(d.url, state.settings.searchEngine);
      if (!originOf(url)) throw Error("Нужен адрес HTTP или HTTPS");
      const existing = ws().tabs.find(
        (t) => !t.private && originOf(t.url) === originOf(url),
      );
      if (existing) select(existing.id);
      else add(url);
      break;
    }
    case "shortcutAdd": {
      const url = normalize(d.url);
      if (!originOf(url)) throw Error("Нужен адрес HTTP или HTTPS");
      const w = ws();
      w.shortcuts ??= [];
      if (w.shortcuts.some((x) => x.url === url))
        throw Error("Ссылка уже добавлена");
      if (w.shortcuts.length >= 40) throw Error("Можно добавить до 40 ссылок");
      w.shortcuts.push({
        url,
        name: String(d.name || new URL(url).hostname)
          .trim()
          .slice(0, 40),
      });
      publish();
      break;
    }
    case "shortcutRemove":
      ws().shortcuts = (ws().shortcuts || []).filter((x) => x.url !== d.url);
      publish();
      break;
    case "bookmarkRemove":
      ws().bookmarks = (ws().bookmarks || []).filter((x) => x.url !== d.url);
      publish();
      break;
    case "capsulePreview": {
      const owner = ws();
      const preview = createSnapshotPreview(
        owner,
        knowledgeFor(owner.id).read(),
      );
      const id = randomUUID();
      const hash = createHash("sha256")
        .update(JSON.stringify(preview), "utf8")
        .digest("hex");
      const now = Date.now();
      for (const [previewId, entry] of capsulePreviews)
        if (now - entry.createdAt > 10 * 60 * 1000)
          capsulePreviews.delete(previewId);
      while (capsulePreviews.size >= 10)
        capsulePreviews.delete(capsulePreviews.keys().next().value);
      capsulePreviews.set(id, {
        preview,
        hash,
        ownerId: owner.id,
        createdAt: now,
      });
      return {
        id,
        hash,
        defaultName: preview.defaultName,
        items: preview.items,
        exclusions: preview.exclusions,
        securityWarnings: capsuleExportSecurity(preview.capsule),
      };
    }
    case "capsuleCancel":
      if (typeof d.id === "string") capsulePreviews.delete(d.id);
      return true;
    case "capsuleStoredExportDraft": {
      const owner = ws();
      const capsule = new CapsuleStore(app.getPath("userData")).get(d.id);
      if (!capsuleBelongsTo(owner, capsule))
        throw Error("Capsule не принадлежит текущему пространству");
      const transfer = sanitizeTransferCapsule(capsule);
      const id = randomUUID();
      const hash = createHash("sha256")
        .update(
          JSON.stringify({ id: capsule.id, updatedAt: Date.now() }),
          "utf8",
        )
        .digest("hex");
      const draft = JSON.stringify(transfer.capsule, null, 2);
      if (Buffer.byteLength(draft, "utf8") > 10 * 1024 * 1024)
        throw Error("Capsule превышает лимит 10 MiB");
      const draftHash = createHash("sha256")
        .update(draft, "utf8")
        .digest("hex");
      const now = Date.now();
      for (const [previewId, entry] of capsulePreviews)
        if (now - entry.createdAt > 10 * 60 * 1000)
          capsulePreviews.delete(previewId);
      while (capsulePreviews.size >= 10)
        capsulePreviews.delete(capsulePreviews.keys().next().value);
      capsulePreviews.set(id, {
        kind: "stored-export",
        ownerId: owner.id,
        createdAt: now,
        hash,
        sourceHash: createHash("sha256")
          .update(JSON.stringify(capsule), "utf8")
          .digest("hex"),
        draftBase: structuredClone(transfer.capsule),
        draftHash,
        excludedEvidence: transfer.excludedEvidence,
      });
      return {
        id,
        hash,
        draft,
        draftHash,
        excludedEvidence: transfer.excludedEvidence,
        securityWarnings: capsuleExportSecurity(transfer.capsule),
      };
    }
    case "capsuleExportDraft": {
      const entry = capsulePreviews.get(d.id);
      if (
        !entry ||
        Date.now() - entry.createdAt > 10 * 60 * 1000 ||
        entry.ownerId !== ws().id ||
        d.hash !== entry.hash
      ) {
        capsulePreviews.delete(d.id);
        throw Error("Предпросмотр экспорта устарел. Откройте его ещё раз.");
      }
      if (entry.kind === "stored-export") {
        const source = new CapsuleStore(app.getPath("userData")).get(
          entry.draftBase.id,
        );
        const sourceHash = createHash("sha256")
          .update(JSON.stringify(source), "utf8")
          .digest("hex");
        if (sourceHash !== entry.sourceHash) {
          capsulePreviews.delete(d.id);
          throw Error(
            "Сохранённая Capsule изменилась. Откройте экспорт заново.",
          );
        }
      }
      const capsule = buildSnapshot(entry.preview, d.selectedIds, {
        title: d.title,
        description: d.description,
        nextStep: d.nextStep,
      });
      const transfer = sanitizeTransferCapsule(capsule);
      entry.excludedEvidence = transfer.excludedEvidence;
      const draft = JSON.stringify(capsule, null, 2);
      if (Buffer.byteLength(draft, "utf8") > 10 * 1024 * 1024)
        throw Error("Capsule превышает лимит 10 MiB");
      entry.draftBase = structuredClone(capsule);
      entry.draftHash = createHash("sha256")
        .update(draft, "utf8")
        .digest("hex");
      entry.confirmedExportHash = null;
      entry.pendingExportHash = null;
      return {
        draft,
        draftHash: entry.draftHash,
        excludedEvidence: transfer.excludedEvidence,
      };
    }
    case "capsuleExport": {
      const entry = capsulePreviews.get(d.id);
      if (
        !entry ||
        Date.now() - entry.createdAt > 10 * 60 * 1000 ||
        entry.ownerId !== ws().id ||
        !state.workspaces.some((workspace) => workspace.id === entry.ownerId) ||
        d.hash !== entry.hash
      ) {
        capsulePreviews.delete(d.id);
        throw Error("Предпросмотр экспорта устарел. Откройте его ещё раз.");
      }
      if (!new Set(["atom", "html"]).has(d.format))
        throw Error("Формат экспорта не поддерживается");
      if (
        typeof d.draft !== "string" ||
        d.draft.length > 10 * 1024 * 1024 ||
        d.draftHash !== entry.draftHash
      )
        throw Error("Предпросмотр экспорта устарел. Откройте его ещё раз.");
      const capsule = validateEditedCapsule(entry.draftBase, d.draft);
      const warnings = capsuleExportSecurity(capsule);
      const contentHash = createHash("sha256")
        .update(
          JSON.stringify({
            draftHash: d.draftHash,
            editedCapsule: capsule,
            format: d.format,
          }),
          "utf8",
        )
        .digest("hex");
      if (warnings.length && entry.confirmedExportHash !== contentHash) {
        if (!d.confirmWarnings) {
          entry.pendingExportHash = contentHash;
          return { requiresConfirmation: true, warnings };
        }
        if (entry.pendingExportHash !== contentHash)
          throw Error("Состав экспорта изменился. Проверьте его ещё раз.");
        entry.confirmedExportHash = contentHash;
        delete entry.pendingExportHash;
      }
      const extension = d.format;
      const pick = process.env.ATOM_SMOKE
        ? {
            canceled: false,
            filePath: path.join(
              app.getPath("userData"),
              `smoke-export-capsule.${extension}`,
            ),
          }
        : await dialog.showSaveDialog(win, {
            defaultPath: `${capsule.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").slice(0, 100) || "atom-capsule"}.${extension}`,
            filters: [
              {
                name: d.format === "atom" ? "Atom Capsule" : "HTML отчёт",
                extensions: [extension],
              },
            ],
          });
      if (pick.canceled) return { ok: false, cancelled: true };
      const content =
        d.format === "atom"
          ? JSON.stringify(capsule, null, 2)
          : renderCapsuleReport(capsule);
      if (Buffer.byteLength(content, "utf8") > 10 * 1024 * 1024)
        throw Error("Файл экспорта превышает 10 MiB");
      writeExportAtomically(pick.filePath, content);
      recordMetric("first_project");
      recordMetric("exported_capsule");
      capsulePreviews.delete(d.id);
      return { ok: true, path: pick.filePath, format: d.format };
    }
    case "capsuleSave": {
      const entry = capsulePreviews.get(d.id);
      if (
        !entry ||
        Date.now() - entry.createdAt > 10 * 60 * 1000 ||
        entry.ownerId !== ws().id ||
        !state.workspaces.some((workspace) => workspace.id === entry.ownerId) ||
        d.hash !== entry.hash
      ) {
        capsulePreviews.delete(d.id);
        throw Error("Предпросмотр снимка устарел. Откройте его ещё раз.");
      }
      const capsule = buildSnapshot(entry.preview, d.selectedIds, {
        title: d.title,
        description: d.description,
        nextStep: d.nextStep,
      });
      new CapsuleStore(app.getPath("userData")).write(capsule);
      recordMetric("first_project");
      recordMetric("saved_capsule");
      const owner = ws();
      owner.capsules = [...new Set([...(owner.capsules || []), capsule.id])];
      capsulePreviews.delete(d.id);
      publish();
      return {
        ok: true,
        id: capsule.id,
        title: capsule.title,
        createdAt: capsule.createdAt,
      };
    }
    case "capsulesList": {
      const owner = ws();
      return new CapsuleStore(app.getPath("userData"))
        .list()
        .filter(
          (entry) =>
            owner.capsules?.includes(entry.id || entry.capsule?.id) ||
            owner.capsuleId === (entry.id || entry.capsule?.id) ||
            (!Array.isArray(owner.capsules) &&
              entry.capsule?.workspace.id === owner.id),
        )
        .map(({ capsule, id, error }) => {
          if (!capsule)
            return { id, error: "Capsule повреждена или не поддерживается" };
          return {
            id: capsule.id,
            title: capsule.title,
            workspaceName: capsule.workspace.name,
            description: capsule.description || "",
            nextStep: capsule.nextStep || "",
            createdAt: capsule.createdAt,
            counts: {
              tabs: capsule.workspace.tabs.length,
              bookmarks: capsule.workspace.bookmarks.length,
              shortcuts: capsule.workspace.shortcuts.length,
              notes: capsule.workspace.notes.length,
              tasks: capsule.workspace.tasks.length,
              knowledge: capsule.workspace.knowledge.length,
              lensTables: capsule.lens.tables.length,
            },
          };
        });
    }
    case "capsuleRename": {
      const owner = ws();
      const store = new CapsuleStore(app.getPath("userData"));
      const capsule = store.get(d.id);
      if (!capsuleBelongsTo(owner, capsule))
        throw Error("Capsule не принадлежит текущему пространству");
      store.updateMetadata(d.id, {
        title: String(d.title || "").trim(),
        description: typeof d.description === "string" ? d.description : "",
        nextStep: typeof d.nextStep === "string" ? d.nextStep : "",
      });
      return true;
    }
    case "capsuleDelete": {
      const owner = ws();
      const store = new CapsuleStore(app.getPath("userData"));
      const ownerReference =
        owner.capsuleId === d.id || owner.capsules?.includes(d.id);
      let capsule = null;
      try {
        capsule = store.get(d.id);
      } catch (error) {
        if (!ownerReference) throw error;
      }
      if (
        !ownerReference &&
        (!capsule ||
          (Array.isArray(owner.capsules) && owner.capsuleId !== d.id) ||
          (!Array.isArray(owner.capsules) && capsule.workspace.id !== owner.id))
      )
        throw Error("Capsule не принадлежит текущему пространству");
      if (owner.capsuleId === d.id) delete owner.capsuleId;
      owner.capsules = (owner.capsules || []).filter((id) => id !== d.id);
      const referencedElsewhere = state.workspaces.some(
        (workspace) =>
          workspace !== owner &&
          (workspace.capsuleId === d.id || workspace.capsules?.includes(d.id)),
      );
      if (!referencedElsewhere) store.remove(d.id);
      publish();
      return true;
    }
    case "capsuleRestore": {
      const owner = ws();
      const store = new CapsuleStore(app.getPath("userData"));
      const capsule = store.get(d.id);
      if (!capsuleBelongsTo(owner, capsule))
        throw Error("Capsule не принадлежит текущему пространству");
      const restored = restoreSnapshot(capsule, d.name, { tabFactory: tab });
      const documents = [];
      for (const item of capsule.workspace.knowledge)
        knowledge.addDocument(
          documents,
          item.name,
          item.text,
          item.source || "",
        );
      if (documents.length) knowledgeFor(restored.id).write(documents);
      const previous = ws();
      for (const viewId of [...views.keys()]) removeView(viewId);
      if (previous !== restored) unloadWorkspaceExtensions(previous);
      state.workspaces.push(restored);
      state.current = restored.id;
      logs = [];
      ensure(active());
      state.onboardingStatus = "complete";
      recordMetric("first_project");
      recordMetric("resumed_capsule");
      publish();
      return { ok: true, workspaceId: restored.id, name: restored.name };
    }
    case "lens": {
      const owner = ws();
      const hadTables = owner.lensTables !== undefined;
      const hadEvidence = owner.lensEvidence !== undefined;
      const previousTables = hadTables
        ? structuredClone(owner.lensTables)
        : undefined;
      const previousEvidence = hadEvidence
        ? structuredClone(owner.lensEvidence)
        : undefined;
      try {
        let result;
        switch (d.operation) {
          case "tableCreate":
            result = lens.createTable(owner, d.name);
            break;
          case "tableRename":
            result = lens.renameTable(owner, d.tableId, d.name);
            break;
          case "tableDelete":
            result = lens.deleteTable(owner, d.tableId);
            break;
          case "columnAdd":
            result = lens.addColumn(owner, d.tableId, d.column);
            break;
          case "columnUpdate":
            result = lens.updateColumn(owner, d.tableId, d.columnId, d.column);
            break;
          case "columnDelete":
            result = lens.deleteColumn(owner, d.tableId, d.columnId);
            break;
          case "rowAdd":
            result = lens.addRow(owner, d.tableId, d.label);
            break;
          case "rowRename":
            result = lens.renameRow(owner, d.tableId, d.rowId, d.label);
            break;
          case "rowDelete":
            result = lens.deleteRow(owner, d.tableId, d.rowId);
            break;
          case "cellSet":
            result = lens.setManualValue(
              owner,
              d.tableId,
              d.rowId,
              d.columnId,
              d.value,
              d.comment,
            );
            break;
          case "cellComment":
            result = lens.setComment(
              owner,
              d.tableId,
              d.rowId,
              d.columnId,
              d.comment,
            );
            break;
          case "evidenceSelect":
            result = lens.selectEvidence(
              owner,
              d.tableId,
              d.rowId,
              d.columnId,
              d.evidenceId,
            );
            break;
          default:
            throw Error("Операция Lens не поддерживается");
        }
        if (
          d.operation === "cellSet" &&
          d.value !== "" &&
          d.value !== null &&
          d.value !== undefined
        ) {
          recordMetric("first_project");
          recordMetric("first_fact");
        }
        publish();
        return result;
      } catch (error) {
        if (hadTables) owner.lensTables = previousTables;
        else delete owner.lensTables;
        if (hadEvidence) owner.lensEvidence = previousEvidence;
        else delete owner.lensEvidence;
        throw error;
      }
    }
    case "lensExportPreview": {
      const owner = ws();
      if (!new Set(["csv", "md"]).has(d.format))
        throw Error("Формат экспорта не поддерживается");
      const preview = recordsForTable(owner, d.tableId);
      const id = randomUUID();
      const now = Date.now();
      for (const [previewId, entry] of lensExportPreviews)
        if (now - entry.createdAt > 10 * 60 * 1000)
          lensExportPreviews.delete(previewId);
      while (lensExportPreviews.size >= 10)
        lensExportPreviews.delete(lensExportPreviews.keys().next().value);
      lensExportPreviews.set(id, {
        ownerId: owner.id,
        tableId: d.tableId,
        format: d.format,
        tableName: owner.lensTables.find((item) => item.id === d.tableId).name,
        sourceHash: lensSourceHash(owner, d.tableId),
        records: preview.records,
        warnings: preview.warnings,
        createdAt: now,
      });
      return {
        id,
        format: d.format,
        tableName: owner.lensTables.find((item) => item.id === d.tableId).name,
        records: preview.records,
        warnings: preview.warnings,
      };
    }
    case "lensExportCancel":
      if (typeof d.id === "string") lensExportPreviews.delete(d.id);
      return true;
    case "lensExportCommit": {
      const entry = lensExportPreviews.get(d.id);
      const owner = ws();
      if (
        !entry ||
        Date.now() - entry.createdAt > 10 * 60 * 1000 ||
        entry.ownerId !== owner.id ||
        lensSourceHash(owner, entry.tableId) !== entry.sourceHash
      ) {
        lensExportPreviews.delete(d.id);
        throw Error(
          "Таблица изменилась. Откройте предпросмотр экспорта ещё раз.",
        );
      }
      const allowedIds = new Set(entry.records.map((record) => record.id));
      const records = cleanRecords(d.records, allowedIds);
      if (!records.length) throw Error("Выберите хотя бы одну строку экспорта");
      const findingCounts = new Map();
      for (const record of records)
        for (const value of [
          record.object,
          record.field,
          record.value,
          record.unit,
          record.source,
          record.date,
          record.comment,
          record.quote,
        ])
          for (const finding of inspectSensitiveText(value).findings)
            findingCounts.set(
              finding.category,
              (findingCounts.get(finding.category) || 0) + finding.count,
            );
      const inspection = {
        hasPotentialSecrets: findingCounts.size > 0,
        findings: [...findingCounts].map(([category, count]) => ({
          category,
          count,
        })),
      };
      const contentHash = createHash("sha256")
        .update(JSON.stringify(records), "utf8")
        .digest("hex");
      if (
        inspection.hasPotentialSecrets &&
        entry.confirmedRecordsHash !== contentHash
      ) {
        if (!d.confirmWarnings) {
          entry.pendingRecordsHash = contentHash;
          return {
            requiresConfirmation: true,
            warnings: inspection.findings,
          };
        }
        if (entry.pendingRecordsHash !== contentHash)
          throw Error("Состав экспорта изменился. Проверьте его ещё раз.");
        entry.confirmedRecordsHash = contentHash;
        delete entry.pendingRecordsHash;
      }
      const extension = entry.format === "csv" ? "csv" : "md";
      const safeName = entry.tableName
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
        .replace(/[. ]+$/g, "")
        .slice(0, 100);
      const pick = process.env.ATOM_SMOKE
        ? {
            canceled: false,
            filePath: path.join(
              app.getPath("userData"),
              `smoke-export-lens.${extension}`,
            ),
          }
        : await dialog.showSaveDialog(win, {
            defaultPath: `${safeName || "atom-lens"}.${extension}`,
            filters: [
              {
                name: entry.format === "csv" ? "CSV UTF-8" : "Markdown",
                extensions: [extension],
              },
            ],
          });
      if (pick.canceled) return { ok: false, cancelled: true };
      const content =
        entry.format === "csv"
          ? renderLensCsv(records)
          : renderLensMarkdown(entry.tableName, records);
      if (Buffer.byteLength(content, "utf8") > 10 * 1024 * 1024)
        throw Error("Файл экспорта превышает 10 MiB");
      writeExportAtomically(pick.filePath, content);
      lensExportPreviews.delete(d.id);
      return { ok: true, path: pick.filePath, count: records.length };
    }
    case "lensCaptureCancel":
      if (typeof d.id === "string") lensCaptures.delete(d.id);
      return true;
    case "lensCaptureCommit": {
      const capture = lensCaptures.get(d.id);
      const owner = ws();
      const current = active();
      const wc = current && views.get(current.id)?.webContents;
      if (
        !capture ||
        Date.now() - capture.createdAt > 5 * 60 * 1000 ||
        capture.workspaceId !== owner.id ||
        capture.tabId !== current?.id ||
        current?.private ||
        !wc ||
        wc.isDestroyed() ||
        wc.getURL() !== capture.url ||
        wc.getTitle() !== capture.pageTitle
      ) {
        lensCaptures.delete(d.id);
        throw Error("Страница или вкладка изменилась. Выберите текст ещё раз.");
      }
      const selectedText = await wc.executeJavaScript(
        "String(window.getSelection?.() || '')",
        true,
      );
      if (selectedText !== capture.quote) {
        lensCaptures.delete(d.id);
        throw Error("Выделение изменилось. Выберите текст ещё раз.");
      }
      const hadTables = owner.lensTables !== undefined;
      const hadEvidence = owner.lensEvidence !== undefined;
      const previousTables = hadTables
        ? structuredClone(owner.lensTables)
        : undefined;
      const previousEvidence = hadEvidence
        ? structuredClone(owner.lensEvidence)
        : undefined;
      try {
        const result = lens.addEvidence(owner, {
          tableId: d.tableId,
          rowId: d.rowId,
          columnId: d.columnId,
          url: capture.url,
          pageTitle: capture.pageTitle,
          quote: capture.quote,
          capturedAt: capture.capturedAt,
          value: d.value,
          comment: d.comment,
        });
        recordMetric("first_project");
        recordMetric("first_fact");
        lensCaptures.delete(d.id);
        publish();
        return result;
      } catch (error) {
        if (hadTables) owner.lensTables = previousTables;
        else delete owner.lensTables;
        if (hadEvidence) owner.lensEvidence = previousEvidence;
        else delete owner.lensEvidence;
        throw error;
      }
    }
    case "bookmarkImport":
    case "importWorkspace":
    case "switchImportPreview":
      return createSwitchImportPreview();
    case "switchImportCancel":
      if (typeof d.id === "string") switchImportPreviews.delete(d.id);
      return true;
    case "switchImportCommit": {
      const entry = switchImportPreviews.get(d.id);
      if (
        !entry ||
        Date.now() - entry.createdAt > 10 * 60 * 1000 ||
        entry.ownerId !== ws().id ||
        !state.workspaces.some((workspace) => workspace.id === entry.ownerId) ||
        d.hash !== entry.hash
      ) {
        switchImportPreviews.delete(d.id);
        throw Error("Предпросмотр импорта устарел. Выберите файл ещё раз.");
      }
      if (
        !Array.isArray(d.selectedIds) ||
        d.selectedIds.length > 20000 ||
        d.selectedIds.some((id) => typeof id !== "string") ||
        new Set(d.selectedIds).size !== d.selectedIds.length
      )
        throw Error("Некорректный выбор элементов импорта");
      const selected = new Set(d.selectedIds);
      const items = entry.preview.items.filter((item) => selected.has(item.id));
      if (items.length !== selected.size)
        throw Error("Состав импорта изменился. Откройте preview заново.");
      if (!items.length)
        throw Error("Выберите хотя бы один элемент для импорта");
      const name = String(d.name || "").trim();
      if (!name || name.length > 40)
        throw Error(
          "Название пространства должно содержать от 1 до 40 символов",
        );
      if (items.some((item) => item.overLimit))
        throw Error("Снимите выбор с элементов, которые превышают лимиты");
      const counts = {};
      for (const item of items)
        counts[item.type] = (counts[item.type] || 0) + 1;
      for (const [type, limit] of Object.entries({
        tab: 1000,
        bookmark: 1000,
        shortcut: 40,
        note: 200,
        task: 1000,
        knowledge: 100,
        lensTable: 100,
      }))
        if ((counts[type] || 0) > limit)
          throw Error(`Для ${type} превышен лимит ${limit}`);
      if (
        (counts.tab || 0) + (counts.bookmark || 0) + (counts.shortcut || 0) >
        1000
      )
        throw Error("Выбрано больше 1000 ссылок");

      let selectedCapsule = null;
      if (entry.preview.format === "capsule-v2") {
        selectedCapsule = buildSelectedCapsule(
          entry.preview,
          d.selectedIds,
          name,
        );
      }
      const id = selectedCapsule?.workspace.id || randomUUID();
      const landing = tab(home);
      const importedTabs = items
        .filter((item) => item.type === "tab")
        .map((item) => {
          const imported = tab(item.url);
          imported.title = item.title;
          imported.group = item.group || "";
          imported.pinned = !!item.pinned;
          imported.deferred = true;
          return imported;
        });
      const notes = items.filter((item) => item.type === "note");
      const w = {
        id,
        name,
        color: selectedCapsule?.workspace.color || "#27c9e8",
        tabs: [landing, ...importedTabs],
        active: landing.id,
        bookmarks: items
          .filter((item) => item.type === "bookmark")
          .map((item) => ({
            url: item.url,
            title: item.title,
            folderPath: item.folderPath || [],
            order: item.order,
          })),
        shortcuts: items
          .filter((item) => item.type === "shortcut")
          .map((item) => ({ url: item.url, name: item.title.slice(0, 40) })),
        shortcutsSeedVersion: 1,
        notes: notes
          .map((item) =>
            item.title ? `${item.title}\n${item.text}` : item.text,
          )
          .join("\n\n"),
        importedNotes: notes.map((item) => ({
          id: item.capsuleItemId || item.id,
          title: item.title || "",
          text: item.text,
        })),
        tasks: items
          .filter((item) => item.type === "task")
          .map((item) => ({
            id: randomUUID(),
            text: item.text,
            done: !!item.done,
          })),
        lensTables: selectedCapsule
          ? structuredClone(selectedCapsule.lens.tables).map((table) => ({
              ...table,
              workspaceId: id,
            }))
          : [],
        lensEvidence: selectedCapsule
          ? structuredClone(selectedCapsule.lens.evidence)
          : [],
      };
      const documents = [];
      for (const item of items.filter((entry) => entry.type === "knowledge"))
        knowledge.addDocument(
          documents,
          item.name,
          item.text,
          item.source || "",
        );
      if (documents.length) knowledgeFor(w.id).write(documents);
      if (selectedCapsule) {
        const capsuleStore = new CapsuleStore(app.getPath("userData"));
        capsuleStore.write(selectedCapsule);
        w.capsuleId = selectedCapsule.id;
      }
      const previous = ws();
      for (const viewId of [...views.keys()]) removeView(viewId);
      if (previous !== w) unloadWorkspaceExtensions(previous);
      state.workspaces.push(w);
      state.current = w.id;
      logs = [];
      state.onboardingStatus = "complete";
      recordMetric("first_project");
      if (selectedCapsule) recordMetric("imported_capsule");
      ensure(active());
      switchImportPreviews.delete(d.id);
      publish();
      return {
        ok: true,
        workspaceId: w.id,
        name: w.name,
        imported: items.length,
      };
    }
    case "bookmarkExport": {
      const owner = ws();
      const pick = await dialog.showSaveDialog(win, {
        defaultPath: "atom-bookmarks.html",
        filters: [{ name: "HTML", extensions: ["html"] }],
      });
      if (!pick.canceled)
        fs.writeFileSync(
          pick.filePath,
          exportBookmarks(owner.bookmarks || []),
          "utf8",
        );
      break;
    }
    case "privateTab":
      add("atom://new", true);
      break;
    case "revokePermission": {
      if (ws().permissions) delete ws().permissions[d.key];
      temporaryPermissions
        .get(session.fromPartition("persist:atom-" + ws().id))
        ?.delete(d.key);
      publish();
      break;
    }
    case "clearSiteData": {
      const ses = session.fromPartition("persist:atom-" + ws().id);
      await ses.clearStorageData();
      await ses.clearCache();
      publish();
      break;
    }
    case "select":
      select(d.id);
      break;
    case "close":
      close(d.id);
      break;
    case "navigate":
      navigate(d.url);
      break;
    case "pin": {
      const t = ws().tabs.find((t) => t.id === d.id);
      if (t) t.pinned = !t.pinned;
      publish();
      break;
    }
    case "group": {
      const t = ws().tabs.find((t) => t.id === d.id);
      if (t) t.group = String(d.name || "").slice(0, 40);
      publish();
      break;
    }
    case "moveTab": {
      const list = ws().tabs,
        from = list.findIndex((t) => t.id === d.id),
        to = list.findIndex((t) => t.id === d.to);
      if (from >= 0 && to >= 0 && from !== to) {
        const [t] = list.splice(from, 1);
        list.splice(to, 0, t);
        publish();
      }
      break;
    }
    case "openDownload": {
      const item = state.downloads?.find((x) => x.id === d.id);
      if (item?.status === "completed" && item.path)
        shell.showItemInFolder(item.path);
      break;
    }
    case "addExtension":
      await installExtension("folder");
      break;
    case "importExtension":
      await installExtension("file");
      break;
    case "storeExtension":
      await installExtension("store", d.value);
      break;
    case "extensionPopup":
      await openExtensionPopup(d.id);
      break;
    case "extensionPin": {
      const ext = ws().extensions?.find((x) => x.id === d.id);
      if (ext) {
        ext.pinned = !ext.pinned;
        publish();
      }
      break;
    }
    case "extensionToggle": {
      const owner = ws(),
        ext = owner.extensions?.find((x) => x.id === d.id);
      if (!ext) break;
      const ses = session.fromPartition("persist:atom-" + owner.id);
      if (ext.enabled === false) {
        await loadExtensionFor(owner, ext);
        ext.enabled = true;
      } else {
        if (ext.runtimeId && ses.extensions.getExtension(ext.runtimeId))
          ses.extensions.removeExtension(ext.runtimeId);
        ext.enabled = false;
      }
      const popup = extensionPopups.get(ext.id);
      if (popup && !popup.isDestroyed()) popup.close();
      publish();
      break;
    }
    case "removeExtension": {
      const w = ws(),
        ext = w.extensions?.find((x) => x.id === d.id);
      if (ext) {
        const answer = await dialog.showMessageBox(win, {
          type: "question",
          buttons: ["Отмена", "Удалить"],
          defaultId: 0,
          cancelId: 0,
          message: "Удалить расширение?",
          detail: ext.name,
        });
        if (answer.response !== 1) break;
        const ses = session.fromPartition("persist:atom-" + w.id);
        if (ext.runtimeId && ses.extensions.getExtension(ext.runtimeId))
          ses.extensions.removeExtension(ext.runtimeId);
        const popup = extensionPopups.get(ext.id);
        if (popup && !popup.isDestroyed()) popup.close();
        if (ext.managed)
          extensions.removeManaged(app.getPath("userData"), w.id, ext.path);
        w.extensions = w.extensions.filter((x) => x.id !== d.id);
        publish();
      }
      break;
    }
    case "duplicate": {
      const t = ws().tabs.find((t) => t.id === d.id);
      if (t) add(t.url, t.private);
      break;
    }
    case "restore": {
      const t = ws().closed?.pop();
      if (t) add(t.url);
      else publish();
      break;
    }
    case "back":
      traverse(-1);
      break;
    case "forward":
      traverse(1);
      break;
    case "reloadHard":
      views.get(active()?.id)?.webContents.reloadIgnoringCache();
      break;
    case "reload":
    case "stop":
    case "devtools": {
      const t = active(),
        wc = views.get(t?.id)?.webContents;
      if (wc) {
        if (type === "reload") {
          if (t.error) {
            delete t.error;
            wc.loadURL(t.url).catch(() => {});
            publish();
          } else wc.reload();
        }
        if (type === "stop") wc.stop();
        if (type === "devtools") wc.openDevTools({ mode: "detach" });
      }
      break;
    }
    case "bookmark": {
      toggleBookmark();
      break;
    }
    case "cycleTab":
      cycleTab(d.backward ? -1 : 1);
      break;
    case "workspace": {
      for (const id of [...views.keys()]) removeView(id);
      let w = state.workspaces.find((w) => w.id === d.id);
      if (!w && d.name) {
        const t = tab("atom://new");
        w = {
          id: randomUUID(),
          name: String(d.name).slice(0, 40),
          color: "#27c9e8",
          tabs: [t],
          active: t.id,
        };
        state.workspaces.push(w);
        recordMetric("first_project");
      }
      if (w) {
        if (w !== ws()) unloadWorkspaceExtensions(ws());
        state.current = w.id;
        logs = [];
        ensure(active());
        publish();
      }
      break;
    }
    case "editWorkspace": {
      const w = ws();
      if (d.name?.trim()) w.name = String(d.name).trim().slice(0, 40);
      if (/^#[0-9a-f]{6}$/i.test(d.color || "")) w.color = d.color;
      publish();
      break;
    }
    case "exportWorkspace": {
      const w = ws(),
        pick = await dialog.showSaveDialog(win, {
          defaultPath: w.name + ".atom.json",
          filters: [{ name: "Atom workspace", extensions: ["json"] }],
        });
      if (pick.canceled) break;
      const data = {
        format: "atom-workspace-1",
        name: w.name,
        color: w.color,
        tabs: w.tabs
          .filter((t) => !t.private)
          .map((t) => ({
            url: t.url,
            title: t.title,
            group: t.group,
            pinned: t.pinned,
          })),
        bookmarks: w.bookmarks || [],
        shortcuts: sanitizeShortcuts(w.shortcuts),
        notes: w.notes || "",
        tasks: w.tasks || [],
        knowledge: knowledgeFor(w.id)
          .read()
          .map((d) => ({
            name: d.name,
            source: d.source,
            text: d.parts.join("\n"),
          })),
      };
      fs.writeFileSync(pick.filePath, JSON.stringify(data, null, 2));
      break;
    }
    case "deleteWorkspace": {
      if (state.workspaces.length < 2) break;
      const id = d.id;
      const owner = state.workspaces.find((w) => w.id === id);
      if (!owner) break;
      unloadWorkspaceExtensions(owner);
      for (const ext of owner.extensions || []) {
        if (ext.managed)
          extensions.removeManaged(app.getPath("userData"), owner.id, ext.path);
      }
      knowledgeFor(id).remove();
      if (id === ws().id) {
        for (const k of [...views.keys()]) removeView(k);
        state.current = state.workspaces.find((w) => w.id !== id).id;
      }
      state.workspaces = state.workspaces.filter((w) => w.id !== id);
      ensure(active());
      publish();
      break;
    }
    case "settings": {
      if (d.searchEngine && !Object.hasOwn(engines, d.searchEngine))
        throw Error("Неизвестный поисковик");
      const patch = browserPatch(d);
      const nextAiNetworkMode =
        patch.aiNetworkMode || state.settings.aiNetworkMode || "local";
      const nextAiEndpoint = d.endpoint || state.settings.endpoint;
      if (d.endpoint || patch.aiNetworkMode)
        validateAiUrl(parseAiEndpoint(nextAiEndpoint), nextAiNetworkMode);
      if (
        nextAiNetworkMode === "external" &&
        state.settings.aiNetworkMode !== "external"
      ) {
        const answer = await dialog.showMessageBox(win, {
          type: "warning",
          buttons: ["Отмена", "Разрешить внешний AI"],
          defaultId: 0,
          cancelId: 0,
          message: "Разрешить передачу данных внешнему AI-провайдеру?",
          detail:
            "Сообщения, выбранный контекст страниц и запросы к базе знаний будут отправляться через HTTPS на настроенный адрес провайдера. API-ключ также будет передан этому endpoint. Продолжайте только если доверяете провайдеру.",
        });
        if (answer.response !== 1) throw Error("Внешний AI не включён");
      }
      if (d.endpoint) {
        const u = parseAiEndpoint(d.endpoint);
        const endpoint = u.href.replace(/\/$/, "");
        if (endpoint !== state.settings.endpoint && typeof d.key !== "string")
          apiKey = "";
        state.settings.endpoint = endpoint;
      }
      if (["dark", "light", "system"].includes(d.theme)) {
        state.settings.theme = d.theme;
        nativeTheme.themeSource = d.theme;
      }
      if (patch.sidebarMode && patch.sidebarMode !== "hidden")
        state.settings.sidebarLastMode = patch.sidebarMode;
      Object.assign(state.settings, patch);
      if (patch.accentColor || d.theme) refreshWebScrollbars();
      if (patch.defaultZoom) {
        for (const w of state.workspaces)
          for (const t of w.tabs)
            if (!t.zoom)
              views.get(t.id)?.webContents.setZoomFactor(patch.defaultZoom);
      }
      if (d.searchEngine) state.settings.searchEngine = d.searchEngine;
      if (typeof d.context === "boolean") state.settings.context = d.context;
      if (d.model) state.settings.model = String(d.model).slice(0, 100);
      if (typeof d.key === "string") apiKey = d.key;
      publish();
      break;
    }
    case "themeExport": {
      const pick = await dialog.showSaveDialog(win, {
        defaultPath: "Atom-theme.json",
        filters: [{ name: "Тема Atom", extensions: ["json"] }],
      });
      if (!pick.canceled)
        fs.writeFileSync(
          pick.filePath,
          JSON.stringify(exportTheme(state.settings), null, 2),
        );
      break;
    }
    case "themeImport": {
      const pick = await dialog.showOpenDialog(win, {
        properties: ["openFile"],
        filters: [{ name: "Тема Atom", extensions: ["json"] }],
      });
      if (pick.canceled) break;
      const file = pick.filePaths[0];
      if (fs.statSync(file).size > 16384)
        throw Error("Файл темы слишком большой");
      const patch = importTheme(JSON.parse(fs.readFileSync(file, "utf8")));
      Object.assign(state.settings, patch);
      if (patch.theme) nativeTheme.themeSource = patch.theme;
      if (patch.accentColor || patch.theme) refreshWebScrollbars();
      publish();
      break;
    }
    case "downloadDirectory": {
      const pick = await dialog.showOpenDialog(win, {
        properties: ["openDirectory", "createDirectory"],
        title: "Папка загрузок",
      });
      if (!pick.canceled) {
        state.settings.downloadDir = pick.filePaths[0];
        publish();
      }
      break;
    }
    case "downloadDirectoryReset":
      state.settings.downloadDir = "";
      publish();
      break;
    case "downloadControl": {
      const item = downloadItems.get(d.id);
      if (!item) break;
      if (d.action === "cancel") {
        item.cancel();
        break;
      }
      if (d.action === "pause" && item.canResume()) item.pause();
      if (d.action === "resume" && item.canResume()) item.resume();
      const entry = state.downloads?.find((x) => x.id === d.id);
      if (entry) entry.status = item.isPaused() ? "paused" : "progress";
      publish();
      break;
    }
    case "downloadsClear":
      state.downloads = (state.downloads || []).filter((x) =>
        downloadItems.has(x.id),
      );
      publish();
      break;
    case "downloadRemove":
      if (!downloadItems.has(d.id)) {
        state.downloads = (state.downloads || []).filter((x) => x.id !== d.id);
        publish();
      }
      break;
    case "print":
      printPage();
      break;
    case "savePdf": {
      const t = active(),
        wc = views.get(t?.id)?.webContents;
      if (!wc) throw Error("Сохранение PDF доступно для веб-страниц");
      const pick = await dialog.showSaveDialog(win, {
        defaultPath:
          (t.title || "Page").replace(/[<>:"/\\|?*]/g, "_").slice(0, 100) +
          ".pdf",
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (!pick.canceled)
        fs.writeFileSync(pick.filePath, await wc.printToPDF({}));
      break;
    }
    case "muteTab": {
      const t = ws().tabs.find((x) => x.id === d.id);
      if (t) {
        t.muted = !t.muted;
        views.get(t.id)?.webContents.setAudioMuted(t.muted);
        publish();
      }
      break;
    }
    case "discardOthers": {
      const owner = ws(),
        candidates = owner.tabs.filter(
          (t) => t.id !== owner.active && !t.private && views.has(t.id),
        );
      if (!candidates.length) break;
      const answer = await dialog.showMessageBox(win, {
        type: "question",
        buttons: ["Отмена", "Выгрузить"],
        defaultId: 0,
        cancelId: 0,
        message: "Выгрузить фоновые вкладки?",
        detail:
          "Страницы будут загружены заново при открытии. Несохранённые изменения могут быть потеряны.",
      });
      if (answer.response === 1 && ws() === owner) {
        for (const t of candidates)
          if (t.id !== owner.active && views.has(t.id)) {
            removeView(t.id);
            t.discarded = true;
          }
        publish();
      }
      break;
    }
    case "clearBrowsing": {
      const owner = ws(),
        ses = session.fromPartition("persist:atom-" + owner.id);
      const since =
        d.range === "hour"
          ? Date.now() - 3600000
          : d.range === "day"
            ? Date.now() - 86400000
            : d.range === "week"
              ? Date.now() - 604800000
              : 0;
      if (d.history)
        owner.history = (owner.history || []).filter(
          (x) => since && x.at < since,
        );
      if (d.cookies)
        await ses.clearStorageData({
          storages: [
            "cookies",
            "localstorage",
            "indexdb",
            "serviceworkers",
            "cachestorage",
          ],
        });
      if (d.cache) await ses.clearCache();
      publish();
      break;
    }
    case "historyRemove":
      ws().history = (ws().history || []).filter((x) => x.id !== d.id);
      publish();
      break;
    case "historyClear": {
      const owner = ws(),
        cutoff = historyCutoff(d.range || "all");
      const answer = await dialog.showMessageBox(win, {
        type: "question",
        buttons: ["Отмена", "Очистить"],
        defaultId: 0,
        cancelId: 0,
        message: "Очистить историю посещений?",
        detail:
          "Записи выбранного периода будут удалены из текущего пространства.",
      });
      if (answer.response === 1 && state.workspaces.includes(owner)) {
        owner.history = (owner.history || []).filter((x) => x.at < cutoff);
        publish();
      }
      break;
    }
    case "note": {
      const owner = ws();
      owner.notes = String(d.text).slice(0, 200000);
      delete owner.importedNotes;
      publish();
      break;
    }
    case "tasks": {
      if (!Array.isArray(d.tasks)) break;
      if (d.tasks.length > 1000) throw Error("Список задач больше лимита 1000");
      if (
        d.tasks.some(
          (task) =>
            !task ||
            typeof task.id !== "string" ||
            typeof task.text !== "string" ||
            task.text.length > 2000,
        )
      )
        throw Error("Задача должна содержать не больше 2000 символов");
      ws().tasks = d.tasks.map((task) => ({
        id: task.id.slice(0, 80),
        text: task.text,
        done: !!task.done,
      }));
      publish();
      break;
    }
    case "chatNew":
      if (controller) throw Error("Сначала остановите генерацию");
      chat.newThread(ws());
      publish();
      break;
    case "chatSelect":
      if (controller) throw Error("Сначала остановите генерацию");
      chat.selectThread(ws(), d.id);
      publish();
      break;
    case "chatRename": {
      const thread = ws().threads?.find((x) => x.id === d.id),
        title = String(d.title || "")
          .trim()
          .slice(0, 80);
      if (!thread || !title) throw Error("Укажите название");
      thread.title = title;
      publish();
      break;
    }
    case "chatDelete": {
      if (controller) throw Error("Сначала остановите генерацию");
      const owner = ws(),
        thread = owner.threads?.find((x) => x.id === d.id);
      if (!thread) break;
      const answer = await dialog.showMessageBox(win, {
        type: "question",
        buttons: ["Отмена", "Удалить"],
        defaultId: 0,
        cancelId: 0,
        message: "Удалить диалог?",
        detail: thread.title,
      });
      if (answer.response !== 1 || !state.workspaces.includes(owner)) break;
      owner.threads = owner.threads.filter((x) => x.id !== d.id);
      if (!owner.threads.length) owner.conversations = [];
      chat.ensureThreads(owner);
      publish();
      break;
    }
    case "chatAttach": {
      if (active()?.private)
        throw Error("Файлы недоступны в приватной вкладке");
      const pick = await dialog.showOpenDialog(win, {
        properties: ["openFile", "multiSelections"],
        filters: [
          {
            name: "Текст и код",
            extensions: [
              "txt",
              "md",
              "json",
              "csv",
              "js",
              "ts",
              "jsx",
              "tsx",
              "py",
              "css",
              "html",
              "yaml",
              "yml",
              "rs",
              "c",
              "cpp",
              "sql",
            ],
          },
        ],
      });
      if (pick.canceled) return [];
      const files = [];
      for (const file of pick.filePaths.slice(0, 4)) {
        if (fs.statSync(file).size > 100000)
          throw Error("Файл слишком большой");
        files.push({
          name: path.basename(file),
          text: fs.readFileSync(file, "utf8"),
        });
      }
      return chat.attachments(files);
    }
    case "copyText":
      clipboard.writeText(String(d.text || "").slice(0, 100000));
      return;
    case "clearChat":
      if (controller) throw Error("Сначала остановите генерацию");
      chat.ensureThreads(ws()).messages.length = 0;
      publish();
      break;
    case "contextPreview": {
      const owner = ws();
      const t = d.id ? owner.tabs.find((tab) => tab.id === d.id) : active();
      if (!state.settings.context || !t || t.private)
        throw Error("Передача контекста выключена");
      let text = t.url + "\n" + t.title;
      if (t.url.startsWith("atom://")) {
        if (t.url === home) text += "\nСтраница новой вкладки Atom.";
        if (t.url === "atom://plan")
          text +=
            "\n" +
            (owner.tasks || [])
              .map((task) => (task.done ? "✓ " : "○ ") + task.text)
              .join("\n");
      } else {
        const wc = ensure(t)?.webContents;
        if (wc?.isLoadingMainFrame()) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(
              () => reject(Error("Страница загружается слишком долго")),
              10000,
            );
            wc.once("did-finish-load", () => {
              clearTimeout(timer);
              resolve();
            });
            wc.once("did-fail-load", () => {
              clearTimeout(timer);
              reject(Error("Не удалось загрузить страницу"));
            });
          });
        }
        if (ws() !== owner || wc?.isDestroyed())
          throw Error("Пространство изменилось");
        if (wc)
          text +=
            "\n" +
            String(await wc.executeJavaScript("document.body.innerText")).slice(
              0,
              24000,
            );
      }
      return { id: t.id, title: t.title, text };
    }
    case "readPage": {
      const t = active(),
        wc = views.get(t.id)?.webContents;
      if (!wc) throw Error("Режим чтения доступен для веб-страниц");
      const data = await wc.executeJavaScript(
        "(()=>{const e=document.querySelector('article, main, [role=main]')||document.body;return {text:e.innerText,headings:[...e.querySelectorAll('h1,h2,h3')].map(x=>x.innerText).slice(0,40)}})()",
      );
      return {
        title: t.title,
        url: t.url,
        text: String(data.text).slice(0, 100000),
        headings: data.headings,
      };
    }
    case "agentPlan": {
      const urls = (Array.isArray(d.urls) ? d.urls : [])
        .slice(0, 20)
        .map((u) => {
          let parsed;
          try {
            parsed = new URL(u);
          } catch {
            throw Error("Нужны HTTP(S) URL");
          }
          if (!["http:", "https:"].includes(parsed.protocol))
            throw Error("Нужны HTTP(S) URL");
          return normalize(parsed.href);
        });
      if (!urls.length) throw Error("Добавьте адреса");
      ws().agent = {
        status: "ready",
        steps: urls.map((url) =>
          validateStep({ tool: "open_url", args: { url } }),
        ),
      };
      publish();
      break;
    }
    case "agentPlanAI": {
      if (active()?.private)
        throw Error("Агент недоступен в приватной вкладке");
      if (agentController) throw Error("План уже создаётся");
      const goal = String(d.goal || "")
        .trim()
        .slice(0, 8000);
      if (!goal) throw Error("Опишите задачу");
      const owner = ws();
      agentController = new AbortController();
      try {
        const response = await aiFetch(
          fetch,
          state.settings.endpoint,
          state.settings.aiNetworkMode || "local",
          "/chat/completions",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(apiKey ? { Authorization: "Bearer " + apiKey } : {}),
            },
            body: JSON.stringify({
              model: state.settings.model,
              stream: false,
              messages: [
                {
                  role: "system",
                  content:
                    'Составь план задачи. Верни только JSON вида {"steps":[{"tool":"имя","args":{}}]}. От 1 до 8 шагов. Доступные инструменты и параметры: ' +
                    JSON.stringify(agentTools) +
                    ". Не утверждай, что действия уже выполнены.",
                },
                { role: "user", content: goal },
              ],
            }),
            signal: AbortSignal.any([
              agentController.signal,
              AbortSignal.timeout(45000),
            ]),
            redirect: "error",
          },
        );
        if (!response.ok) throw Error("API: " + response.status);
        const data = await response.json();
        const steps = parsePlan(data.choices?.[0]?.message?.content);
        if (!state.workspaces.includes(owner))
          throw Error("Пространство удалено");
        owner.agent = { goal, status: "ready", steps };
        publish();
      } finally {
        agentController = null;
      }
      break;
    }
    case "agentStep": {
      if (active()?.private)
        throw Error("Агент недоступен в приватной вкладке");
      const a = ws().agent;
      if (!a || a.status !== "ready") throw Error("План остановлен");
      const step = a.steps.find((x) => x.status === "pending");
      if (!step) break;
      const owner = ws(),
        t = active();
      const checked = validateStep(
        step.tool ? step : { tool: "open_url", args: { url: step.url } },
      );
      step.tool = checked.tool;
      step.args = checked.args;
      step.status = "running";
      a.status = "running";
      publish();
      try {
        if (step.tool === "open_url") {
          add(step.args.url);
          step.result = "Вкладка открыта";
        }
        if (step.tool === "search") {
          const engine = engines[state.settings.searchEngine] || engines.google;
          add(engine.url + encodeURIComponent(step.args.query));
          step.result = "Поиск открыт";
        }
        if (step.tool === "list_tabs")
          step.result = owner.tabs
            .filter((x) => !x.private)
            .map((x) => x.title + " · " + x.url)
            .join("\n")
            .slice(0, 16000);
        if (step.tool === "read_page") {
          if (t.private) throw Error("Приватная страница недоступна");
          const wc = views.get(t.id)?.webContents;
          step.result =
            t.url +
            "\n" +
            (wc
              ? String(
                  await wc.executeJavaScript("document.body.innerText"),
                ).slice(0, 16000)
              : t.title);
        }
        if (step.tool === "create_note") {
          owner.notes = ((owner.notes || "") + "\n\n" + step.args.text).slice(
            0,
            200000,
          );
          delete owner.importedNotes;
          step.result = "Заметка сохранена";
        }
        if (step.tool === "format_json")
          step.result = JSON.stringify(
            JSON.parse(step.args.text),
            null,
            2,
          ).slice(0, 16000);
        step.status = "done";
        step.at = Date.now();
        if (a.status !== "stopped")
          a.status = a.steps.some((x) => x.status === "pending")
            ? "ready"
            : "completed";
      } catch (e) {
        step.status = "failed";
        step.result = e.message;
        a.status = "stopped";
        throw e;
      } finally {
        publish();
      }
      break;
    }
    case "agentStop": {
      agentController?.abort();
      if (ws().agent) ws().agent.status = "stopped";
      publish();
      break;
    }
    case "httpRequest": {
      if (httpController) throw Error("Запрос уже выполняется");
      httpController = new AbortController();
      try {
        return await requestHttp(
          d,
          AbortSignal.any([httpController.signal, AbortSignal.timeout(30000)]),
        );
      } finally {
        httpController = null;
      }
    }
    case "httpCancel":
      httpController?.abort();
      return;
    case "cancelAI":
      controller?.abort();
      break;
    case "ai": {
      if (active()?.private) throw Error("AI недоступен в приватной вкладке");
      if (controller) throw Error("Запрос уже выполняется");
      const prompt = String(d.prompt || "").slice(0, 16000);
      if (!prompt) break;
      const target = ws();
      const thread = chat.ensureThreads(target);
      if (thread.title === "Новый диалог") thread.title = prompt.slice(0, 60);
      thread.updatedAt = Date.now();
      thread.messages.push({
        role: "user",
        content: prompt,
        attachments: chat.attachments(d.attachments),
      });
      if (thread.messages.length > 100)
        thread.messages.splice(0, thread.messages.length - 100);
      publish();
      controller = new AbortController();
      let answer = "";
      try {
        const mode = Object.hasOwn(chat.modes, d.mode)
          ? d.mode
          : state.settings.aiMode;
        const messages = chat.requestMessages(
          thread.messages,
          mode,
          state.settings.context ? d.context : "",
        );
        const model =
          state.settings.aiModeModels?.[mode] || state.settings.model;
        const res = await aiFetch(
          fetch,
          state.settings.endpoint,
          state.settings.aiNetworkMode || "local",
          "/chat/completions",
          {
            method: "POST",
            redirect: "error",
            headers: {
              "Content-Type": "application/json",
              ...(apiKey ? { Authorization: "Bearer " + apiKey } : {}),
            },
            body: JSON.stringify({
              model,
              messages,
              stream: true,
              ...(Number.isFinite(state.settings.aiTemperature)
                ? { temperature: state.settings.aiTemperature }
                : {}),
            }),
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(180000),
            ]),
          },
        );
        if (!res.ok) throw Error("API: " + res.status);
        answer = await chat.readChatResponse(res, (text) => {
          answer = text;
          if (win && !win.isDestroyed())
            win.webContents.send("atom:stream", {
              text,
              workspaceId: target.id,
              threadId: thread.id,
            });
        });
      } catch (err) {
        answer += answer
          ? "\n[Запрос остановлен]"
          : "Ошибка запроса: " + err.message + ". Проверьте настройки AI.";
      } finally {
        thread.messages.push({
          role: "assistant",
          content: answer || "Пустой ответ",
        });
        controller = null;
        publish();
        win.webContents.send("atom:stream", null);
      }
      break;
    }
    default:
      throw Error("Unknown action");
  }
  return snapshot();
});
