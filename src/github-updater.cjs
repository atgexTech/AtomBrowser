const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { pipeline } = require("node:stream/promises");
const { Readable, Transform } = require("node:stream");
const MAX_ZIP = 1024 * 1024 * 1024;
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
function versionOf(tag) {
  const v = String(tag || "").replace(/^v/, "");
  return VERSION.test(v) ? v : "";
}
function compareVersions(a, b) {
  if (!VERSION.test(a) || !VERSION.test(b)) throw Error("Некорректная версия");
  const x = a.split(".").map(Number),
    y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}
function repository(value) {
  const s = String(value || "").trim();
  const match =
    /^(?:https:\/\/github\.com\/)?([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)\/([a-z0-9_.-]{1,100}?)(?:\.git)?\/?$/i.exec(
      s,
    );
  if (!match || [".", ".."].includes(match[2]))
    throw Error("Некорректный репозиторий GitHub");
  return match[1] + "/" + match[2];
}
function assetName(version, baseVersion = "") {
  if (!VERSION.test(version)) throw Error("Некорректная версия");
  if (baseVersion) {
    if (
      !VERSION.test(baseVersion) ||
      compareVersions(baseVersion, version) >= 0
    )
      throw Error("Некорректная базовая версия обновления");
    return `AtomBrowser-${version}-win-x64-from-${baseVersion}.zip`;
  }
  return `AtomBrowser-${version}-win-x64.zip`;
}
function releaseInfo(data, repo, current) {
  repo = repository(repo);
  if (
    !data ||
    data.draft ||
    data.prerelease ||
    !String(data.tag_name || "").startsWith("v")
  )
    return null;
  const version = versionOf(data.tag_name);
  if (!version || compareVersions(version, current) <= 0) return null;
  const name = assetName(version);
  function asset(n) {
    const a = (data.assets || []).find(
      (x) => x.name === n && x.state === "uploaded",
    );
    const expected = `https://github.com/${repo}/releases/download/v${version}/${n}`;
    if (
      !a ||
      String(a.browser_download_url).toLowerCase() !== expected.toLowerCase() ||
      !Number.isSafeInteger(a.size) ||
      a.size <= 0
    )
      throw Error("В релизе отсутствует корректный пакет " + n);
    return a;
  }
  const zip = asset(name);
  let selected = zip;
  let baseVersion = "";
  const deltaName = assetName(version, current);
  const deltaAsset = (data.assets || []).find(
    (x) => x.name === deltaName && x.state === "uploaded",
  );
  if (deltaAsset) {
    const expected = `https://github.com/${repo}/releases/download/v${version}/${deltaName}`;
    if (
      String(deltaAsset.browser_download_url).toLowerCase() !==
        expected.toLowerCase() ||
      !Number.isSafeInteger(deltaAsset.size) ||
      deltaAsset.size <= 0
    )
      throw Error("В релизе отсутствует корректный пакет " + deltaName);
    if (deltaAsset.size < zip.size) {
      selected = deltaAsset;
      baseVersion = current;
    }
  }
  const sum = asset(selected.name + ".sha256");
  if (selected.size > MAX_ZIP || sum.size > 1024)
    throw Error("Недопустимый размер пакета");
  const digest =
    /^sha256:([a-f0-9]{64})$/i
      .exec(selected.digest || "")?.[1]
      ?.toLowerCase() || "";
  return {
    version,
    name: selected.name,
    zipUrl: selected.browser_download_url,
    sumUrl: sum.browser_download_url,
    size: selected.size,
    digest,
    baseVersion,
    releaseUrl: `https://github.com/${repo}/releases/tag/v${version}`,
  };
}
function allowedDownload(url) {
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.port &&
    [
      "github.com",
      "release-assets.githubusercontent.com",
      "objects.githubusercontent.com",
      "github-releases.githubusercontent.com",
    ].includes(url.hostname.toLowerCase())
  );
}
async function downloadResponse(input, fetcher, signal, headers = {}) {
  let url = new URL(input);
  for (let i = 0; i < 6; i++) {
    if (!allowedDownload(url)) throw Error("Недопустимый адрес загрузки");
    const res = await fetcher(url.href, {
      redirect: "manual",
      signal,
      headers: { "User-Agent": "AtomBrowser-Updater", ...headers },
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get("location");
      if (!location) throw Error("Некорректное перенаправление");
      await res.body?.cancel().catch(() => {});
      url = new URL(location, url);
      continue;
    }
    if (!res.ok || !res.body) throw Error("GitHub вернул HTTP " + res.status);
    return res;
  }
  throw Error("Слишком много перенаправлений");
}
async function smallText(response, max) {
  const reader = response.body?.getReader();
  if (!reader) throw Error("Пустой ответ");
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > max)
        throw Error("Ответ GitHub слишком большой");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally {
    await reader.cancel().catch(() => {});
  }
}
async function hashFile(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
async function downloadPackage(
  info,
  expected,
  target,
  fetcher,
  onProgress = () => {},
) {
  const hash = crypto.createHash("sha256");
  const idleTimeoutMs = 120000;
  const controller = new AbortController();
  let idleTimer,
    bytes = 0,
    last = 0;
  const resetIdleTimeout = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(), idleTimeoutMs);
    idleTimer.unref?.();
  };
  const totalSize = Number(info.size);
  if (!Number.isSafeInteger(totalSize) || totalSize <= 0 || totalSize > MAX_ZIP)
    throw Error("Недопустимый размер пакета");
  let existing = 0;
  try {
    existing = fs.statSync(target).size;
    if (existing === 0 || existing > totalSize) {
      fs.rmSync(target, { force: true });
      existing = 0;
    }
  } catch {}
  if (existing === totalSize) {
    const existingHash = await hashFile(target);
    if (
      existingHash === expected &&
      (!info.digest || existingHash === info.digest)
    )
      return existingHash;
    fs.rmSync(target, { force: true });
    existing = 0;
  }
  resetIdleTimeout();
  let res;
  try {
    res = await downloadResponse(
      info.zipUrl,
      fetcher,
      controller.signal,
      existing ? { Range: `bytes=${existing}-` } : {},
    );
    resetIdleTimeout();
    if (existing) {
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(
        res.headers.get("content-range") || "",
      );
      if (
        res.status !== 206 ||
        !range ||
        Number(range[1]) !== existing ||
        Number(range[2]) < existing ||
        Number(range[3]) !== totalSize
      ) {
        await res.body?.cancel().catch(() => {});
        fs.rmSync(target, { force: true });
        existing = 0;
        resetIdleTimeout();
        res = await downloadResponse(info.zipUrl, fetcher, controller.signal);
        resetIdleTimeout();
      }
    }
    if ((!existing && res.status !== 200) || !res.body) {
      await res.body?.cancel().catch(() => {});
      throw Error("Некорректный ответ GitHub при загрузке пакета");
    }
  } catch (error) {
    clearTimeout(idleTimer);
    if (controller.signal.aborted)
      throw Error(
        "GitHub не передавал данные 2 минуты. Повторите проверку: загрузка продолжится с сохранённого места.",
      );
    throw error;
  }
  if (existing) {
    for await (const chunk of fs.createReadStream(target)) hash.update(chunk);
    bytes = existing;
    onProgress(Math.floor((bytes * 100) / totalSize));
  }
  const meter = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (bytes > totalSize || bytes > MAX_ZIP)
        return callback(Error("Пакет превышает заявленный размер"));
      resetIdleTimeout();
      hash.update(chunk);
      if (Date.now() - last > 700) {
        last = Date.now();
        onProgress(Math.floor((bytes * 100) / totalSize));
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(res.body),
      meter,
      fs.createWriteStream(target, { flags: existing ? "a" : "wx" }),
      { signal: controller.signal },
    );
  } catch (error) {
    if (controller.signal.aborted)
      throw Error(
        "GitHub не передавал данные 2 минуты. Повторите проверку: загрузка продолжится с сохранённого места.",
      );
    try {
      if (fs.statSync(target).size > totalSize)
        fs.rmSync(target, { force: true });
    } catch {}
    throw error;
  } finally {
    clearTimeout(idleTimer);
  }
  if (bytes !== totalSize)
    throw Error("Пакет загружен не полностью; его часть сохранена для повтора");
  const actual = hash.digest("hex");
  if (actual !== expected || (info.digest && actual !== info.digest)) {
    fs.rmSync(target, { force: true });
    throw Error("Контрольная сумма пакета не совпала");
  }
  return actual;
}
function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function writeJson(file, value) {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}
function launchHelper({
  helper,
  installDir,
  archive,
  sha256,
  version,
  baseVersion = "",
  updatesDir,
  pid,
}) {
  return new Promise((resolve, reject) => {
    const handshake = path.join(
      updatesDir,
      "helper-" + crypto.randomUUID() + ".ready",
    );
    const args = [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      helper,
      "-InstallDir",
      installDir,
      "-Archive",
      archive,
      "-Sha256",
      sha256,
      "-Version",
      version,
    ];
    if (baseVersion) args.push("-BaseVersion", baseVersion);
    args.push(
      "-UpdatesDir",
      updatesDir,
      "-ParentPid",
      String(pid),
      "-Handshake",
      handshake,
    );
    const child = spawn("powershell.exe", args, {
      cwd: updatesDir,
      windowsHide: true,
      stdio: "ignore",
    });
    let done = false;
    let poll, timeout;
    const ready = () => {
      try {
        return fs.readFileSync(handshake, "utf8").trim() === "ready";
      } catch {
        return false;
      }
    };
    const finish = (error) => {
      if (done) return;
      done = true;
      clearInterval(poll);
      clearTimeout(timeout);
      try {
        fs.rmSync(handshake, { force: true });
      } catch {}
      if (error) {
        try {
          child.kill();
        } catch {}
        reject(error);
      } else {
        child.unref();
        resolve();
      }
    };
    const finishWhenReady = () => {
      if (ready()) finish();
    };
    poll = setInterval(finishWhenReady, 50);
    timeout = setTimeout(
      () => finish(Error("Установщик не запустился")),
      15000,
    );
    child.once("spawn", finishWhenReady);
    child.once("error", finish);
    child.once("exit", (code, signal) => {
      if (ready()) {
        finish();
        return;
      }
      const status = code === null ? signal : code;
      finish(
        Error(
          "Обновление завершилось до подтверждения запуска" +
            (status === null || status === undefined ? "" : " · " + status),
        ),
      );
    });
  });
}
class GitHubUpdater {
  constructor({
    repo,
    current,
    dir,
    canInstall,
    installDir = "",
    helperSource = "",
    fetcher = fetch,
    onChange = () => {},
    launch = launchHelper,
  }) {
    this.repo = repository(repo);
    this.current = current;
    this.dir = dir;
    this.canInstall = canInstall;
    this.installDir = installDir;
    this.helperSource = helperSource;
    this.fetcher = fetcher;
    this.onChange = onChange;
    this.launch = launch;
    this.inFlight = null;
    this.timer = null;
    fs.mkdirSync(dir, { recursive: true });
    this.configFile = path.join(dir, "settings.json");
    this.pendingFile = path.join(dir, "pending.json");
    this.archive = path.join(dir, "package.zip");
    this.failureFile = path.join(dir, "failure.json");
    const savedSettings = readJson(this.configFile, {});
    this.auto =
      savedSettings.policyVersion === 2
        ? savedSettings.auto === true
        : savedSettings.auto !== false;
    this.state = "idle";
    this.message = "";
    this.progress = 0;
    this.info = null;
  }
  status() {
    return {
      repository: this.repo,
      current: this.current,
      auto: this.auto,
      canInstall: this.canInstall,
      channel: "controlled-beta",
      publisherSignatureVerified: false,
      state: this.state,
      message: this.message,
      progress: this.progress,
      version: this.info?.version || "",
      releaseUrl: this.info?.releaseUrl || "",
    };
  }
  set(state, message = "", progress = 0) {
    this.state = state;
    this.message = message;
    this.progress = progress;
    this.onChange(this.status());
  }
  setAuto(value) {
    this.auto = !!value;
    writeJson(this.configFile, { policyVersion: 2, auto: this.auto });
    this.onChange(this.status());
    if (this.auto && this.canInstall) this.check().catch(() => {});
  }
  async pending() {
    const p = readJson(this.pendingFile, null);
    if (
      !p ||
      typeof p.repo !== "string" ||
      p.repo.toLowerCase() !== this.repo.toLowerCase() ||
      !VERSION.test(p.version || "") ||
      !/^[a-f0-9]{64}$/.test(p.sha256 || "") ||
      !Number.isSafeInteger(p.size) ||
      p.size <= 0 ||
      p.size > MAX_ZIP ||
      (p.baseVersion !== undefined &&
        (!VERSION.test(p.baseVersion || "") ||
          compareVersions(p.baseVersion, p.version) >= 0 ||
          compareVersions(p.baseVersion, this.current) !== 0)) ||
      compareVersions(p.version, this.current) <= 0
    )
      return null;
    try {
      const stat = fs.statSync(this.archive);
      if (stat.size !== p.size || (await hashFile(this.archive)) !== p.sha256)
        return null;
      return p;
    } catch {
      return null;
    }
  }
  async applyPending() {
    if (!this.canInstall) throw Error("Установка доступна в Windows-сборке");
    const p = await this.pending();
    if (!p) throw Error("Проверенное обновление не найдено");
    const helper = path.join(this.dir, "apply-update.ps1");
    fs.copyFileSync(this.helperSource, helper);
    await this.launch({
      helper,
      installDir: this.installDir,
      archive: this.archive,
      sha256: p.sha256,
      version: p.version,
      baseVersion: p.baseVersion || "",
      updatesDir: this.dir,
      pid: process.pid,
    });
    return true;
  }
  async applyOnStartup() {
    if (!this.canInstall) return false;
    const failure = readJson(this.failureFile, null);
    if (failure)
      this.set(
        "error",
        String(failure.message || "Не удалось установить обновление").slice(
          0,
          400,
        ),
      );
    const p = await this.pending();
    if (!p) {
      if (fs.existsSync(this.pendingFile)) {
        fs.rmSync(this.pendingFile, { force: true });
        fs.rmSync(this.archive, { force: true });
      }
      return false;
    }
    this.info = {
      version: p.version,
      baseVersion: p.baseVersion || "",
      releaseUrl: `https://github.com/${this.repo}/releases/tag/v${p.version}`,
    };
    this.set("ready", "Обновление готово к установке", 100);
    if (!this.auto) return false;
    try {
      return await this.applyPending();
    } catch (e) {
      this.set("error", e.message);
      return false;
    }
  }
  start() {
    if (!this.canInstall) {
      this.set("unsupported", "Установка доступна в Windows-сборке");
      return;
    }
    if (this.auto) this.check().catch(() => {});
    this.timer = setInterval(() => {
      if (this.auto) this.check().catch(() => {});
    }, 6 * 3600000);
    this.timer.unref?.();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
  }
  check({ manual = false } = {}) {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.runCheck(manual)
      .catch((e) => {
        this.set("error", String(e.message || e).slice(0, 400));
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }
  async runCheck(manual = false) {
    this.set("checking", "Проверка GitHub");
    const res = await this.fetcher(
      `https://api.github.com/repos/${this.repo}/releases/latest`,
      {
        redirect: "error",
        signal: AbortSignal.timeout(30000),
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "AtomBrowser-Updater",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      },
    );
    if (res.status === 404) {
      this.set("idle", "Опубликованные релизы не найдены");
      return;
    }
    if (!res.ok) throw Error("GitHub вернул HTTP " + res.status);
    const data = JSON.parse(await smallText(res, 1048576));
    const info = releaseInfo(data, this.repo, this.current);
    if (!info) {
      this.info = null;
      this.set("current", "Установлена актуальная версия");
      return;
    }
    this.info = info;
    const failure = readJson(this.failureFile, null);
    if (!manual && failure?.version === info.version) {
      this.set(
        "error",
        "Предыдущая установка не удалась. Повторите проверку вручную.",
      );
      return;
    }
    const pending = await this.pending();
    if (pending?.version === info.version) {
      this.set("ready", "Обновление готово к установке", 100);
      return;
    }
    if (!this.canInstall) {
      this.set("available", "Доступна новая версия");
      return;
    }
    const sumResponse = await downloadResponse(
      info.sumUrl,
      this.fetcher,
      AbortSignal.timeout(30000),
    );
    const sum = (await smallText(sumResponse, 1024)).trim();
    const match = /^([a-f0-9]{64})(?:\s+\*?([^\r\n]+))?$/i.exec(sum);
    if (!match || (match[2] && match[2] !== info.name))
      throw Error("Некорректная контрольная сумма релиза");
    const sha256 = match[1].toLowerCase();
    if (info.digest && info.digest !== sha256)
      throw Error("Контрольные суммы GitHub не совпали");
    const part = path.join(this.dir, `download-${info.version}.part`);
    this.set("downloading", "Загрузка обновления");
    await downloadPackage(info, sha256, part, this.fetcher, (p) =>
      this.set("downloading", "Загрузка обновления", p),
    );
    fs.rmSync(this.pendingFile, { force: true });
    fs.rmSync(this.archive, { force: true });
    fs.renameSync(part, this.archive);
    writeJson(this.pendingFile, {
      repo: this.repo,
      version: info.version,
      sha256,
      size: info.size,
      ...(info.baseVersion ? { baseVersion: info.baseVersion } : {}),
    });
    fs.rmSync(this.failureFile, { force: true });
    this.set("ready", "Обновление готово к установке", 100);
  }
}
module.exports = {
  GitHubUpdater,
  versionOf,
  compareVersions,
  repository,
  assetName,
  releaseInfo,
  allowedDownload,
  downloadResponse,
  downloadPackage,
  hashFile,
  launchHelper,
};
