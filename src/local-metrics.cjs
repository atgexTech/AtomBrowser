const fs = require("node:fs");
const path = require("node:path");

const EVENT_NAMES = Object.freeze([
  "first_project",
  "first_fact",
  "saved_capsule",
  "resumed_capsule",
  "exported_capsule",
  "imported_capsule",
]);
const EVENT_SET = new Set(EVENT_NAMES);

function emptyData() {
  return {
    version: 1,
    enabled: false,
    elapsedMs: 0,
    events: Object.fromEntries(
      EVENT_NAMES.map((name) => [name, { count: 0, totalDurationMs: 0 }]),
    ),
  };
}

function cleanData(value) {
  const clean = emptyData();
  if (!value || typeof value !== "object" || Array.isArray(value)) return clean;
  clean.enabled = value.enabled === true;
  clean.elapsedMs = Number.isSafeInteger(value.elapsedMs)
    ? Math.max(0, value.elapsedMs)
    : 0;
  for (const name of EVENT_NAMES) {
    const item = value.events?.[name];
    if (!item || typeof item !== "object") continue;
    clean.events[name] = {
      count: Number.isSafeInteger(item.count)
        ? Math.max(0, Math.min(1_000_000, item.count))
        : 0,
      totalDurationMs: Number.isSafeInteger(item.totalDurationMs)
        ? Math.max(0, item.totalDurationMs)
        : 0,
    };
  }
  return clean;
}

class LocalMetrics {
  constructor(userDataPath, { now = Date.now } = {}) {
    this.file = path.join(userDataPath, "atom-local-metrics.json");
    this.now = now;
    this.data = emptyData();
    try {
      this.data = cleanData(JSON.parse(fs.readFileSync(this.file, "utf8")));
    } catch {}
    this.startedAt = this.data.enabled ? this.now() : null;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = this.file + ".tmp";
    fs.writeFileSync(temporary, JSON.stringify(this.data, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(temporary, this.file);
  }

  flushDuration() {
    if (this.startedAt === null) return;
    this.data.elapsedMs += Math.max(0, this.now() - this.startedAt);
    this.startedAt = this.now();
  }

  setEnabled(enabled) {
    if (typeof enabled !== "boolean")
      throw Error("Некорректная настройка метрик");
    if (this.data.enabled === enabled) return this.status();
    if (enabled) this.startedAt = this.now();
    else this.flushDuration();
    this.data.enabled = enabled;
    if (!enabled) this.startedAt = null;
    this.save();
    return this.status();
  }

  record(name) {
    if (!this.data.enabled || !EVENT_SET.has(name)) return false;
    const item = this.data.events[name];
    if ((name === "first_project" || name === "first_fact") && item.count)
      return false;
    const elapsed =
      this.data.elapsedMs +
      (this.startedAt === null ? 0 : Math.max(0, this.now() - this.startedAt));
    item.count = Math.min(1_000_000, item.count + 1);
    item.totalDurationMs = Math.min(
      Number.MAX_SAFE_INTEGER,
      item.totalDurationMs + elapsed,
    );
    this.save();
    return true;
  }

  clear() {
    const enabled = this.data.enabled;
    this.data = emptyData();
    this.data.enabled = enabled;
    this.startedAt = enabled ? this.now() : null;
    this.save();
    return this.status();
  }

  status() {
    const events = Object.fromEntries(
      EVENT_NAMES.map((name) => [name, { ...this.data.events[name] }]),
    );
    return {
      enabled: this.data.enabled,
      totalEvents: EVENT_NAMES.reduce(
        (sum, name) => sum + events[name].count,
        0,
      ),
      events,
    };
  }

  report() {
    return {
      format: "atgex-atom-local-metrics",
      version: 1,
      events: this.status().events,
    };
  }

  close() {
    if (!this.data.enabled || this.startedAt === null) return;
    this.flushDuration();
    this.save();
  }
}

module.exports = { EVENT_NAMES, LocalMetrics, cleanData };
