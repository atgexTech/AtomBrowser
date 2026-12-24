const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { unzipSync } = require("fflate");
const MAX_ARCHIVE = 64 * 1024 * 1024,
  MAX_TOTAL = 128 * 1024 * 1024,
  MAX_FILE = 16 * 1024 * 1024;
const { idPattern, storeId } = require("./store-links.cjs");
function protobuf(bytes) {
  const fields = new Map();
  let i = 0,
    count = 0;
  function varint() {
    let n = 0,
      shift = 0;
    for (let j = 0; j < 5 && i < bytes.length; j++) {
      const b = bytes[i++];
      n += (b & 127) * 2 ** shift;
      if (!(b & 128)) return n;
      shift += 7;
    }
    throw Error("Некорректный заголовок CRX");
  }
  while (i < bytes.length) {
    if (++count > 200) throw Error("Слишком много полей CRX");
    const tag = varint(),
      field = Math.floor(tag / 8),
      wire = tag & 7;
    if (!field) throw Error("Некорректный заголовок CRX");
    if (wire === 2) {
      const n = varint();
      if (n > bytes.length - i) throw Error("Некорректная длина CRX");
      const values = fields.get(field) || [];
      values.push(bytes.subarray(i, i + n));
      fields.set(field, values);
      i += n;
    } else if (wire === 0) varint();
    else if (wire === 1 || wire === 5) {
      i += wire === 1 ? 8 : 4;
      if (i > bytes.length) throw Error("Некорректный CRX");
    } else throw Error("Неподдерживаемый CRX");
  }
  return fields;
}
function extensionId(hash) {
  return [...hash.subarray(0, 16)]
    .map((b) => String.fromCharCode(97 + (b >> 4), 97 + (b & 15)))
    .join("");
}
function unpackCrx(bytes, expectedId) {
  const b = Buffer.from(bytes);
  if (
    b.length > MAX_ARCHIVE ||
    b.length < 12 ||
    b.toString("ascii", 0, 4) !== "Cr24" ||
    b.readUInt32LE(4) !== 3
  )
    throw Error("Поддерживается подписанный CRX3");
  const length = b.readUInt32LE(8);
  if (!length || length > 1024 * 1024 || 12 + length >= b.length)
    throw Error("Некорректный заголовок CRX");
  const header = protobuf(b.subarray(12, 12 + length)),
    signed = header.get(10000)?.[0];
  if (!signed) throw Error("Нет подписанного заголовка");
  const idBytes = protobuf(signed).get(1)?.[0];
  if (!idBytes || idBytes.length !== 16) throw Error("Некорректный ID CRX");
  const id = extensionId(idBytes);
  if (expectedId && id !== expectedId)
    throw Error("ID пакета не совпадает с запрошенным");
  const archive = b.subarray(12 + length),
    size = Buffer.alloc(4);
  size.writeUInt32LE(signed.length);
  const signedBytes = Buffer.concat([
    Buffer.from("CRX3 SignedData\0"),
    size,
    signed,
    archive,
  ]);
  let developerKey;
  for (const [field, type] of [
    [2, "rsa"],
    [3, "ec"],
  ])
    for (const proof of header.get(field) || []) {
      const p = protobuf(proof),
        key = p.get(1)?.[0],
        sig = p.get(2)?.[0];
      if (!key || !sig) throw Error("Некорректная подпись CRX");
      const publicKey = crypto.createPublicKey({
        key,
        format: "der",
        type: "spki",
      });
      if (
        publicKey.asymmetricKeyType !== type ||
        !crypto.verify("sha256", signedBytes, publicKey, sig)
      )
        throw Error("Подпись CRX недействительна");
      if (
        crypto
          .createHash("sha256")
          .update(key)
          .digest()
          .subarray(0, 16)
          .equals(idBytes)
      )
        developerKey = key;
    }
  if (!developerKey) throw Error("Нет действительной подписи разработчика");
  return { archive, id, key: developerKey.toString("base64") };
}
function safeName(name) {
  if (
    typeof name !== "string" ||
    !name ||
    name.length > 240 ||
    /[\\:\x00-\x1f<>"|?*]/.test(name) ||
    name.startsWith("/")
  )
    throw Error("Опасный путь в архиве");
  const parts = name.replace(/\/$/, "").split("/");
  if (
    parts.some(
      (p) =>
        !p ||
        p === "." ||
        p === ".." ||
        /[. ]$/.test(p) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(p),
    )
  )
    throw Error("Опасный путь в архиве");
  return name;
}
function unpackZip(bytes, destination) {
  if (bytes.length > MAX_ARCHIVE) throw Error("Архив слишком большой");
  let total = 0,
    count = 0;
  const names = new Set();
  const files = unzipSync(bytes, {
    filter(entry) {
      const name = safeName(entry.name),
        folded = name.replace(/\/$/, "").toLowerCase();
      if (
        names.has(folded) ||
        ++count > 5000 ||
        ((entry.attrs >>> 16) & 0xf000) === 0xa000 ||
        ![0, 8].includes(entry.compression) ||
        entry.originalSize > MAX_FILE ||
        (total += entry.originalSize) > MAX_TOTAL
      )
        throw Error("Недопустимый архив расширения");
      names.add(folded);
      return true;
    },
  });
  const keys = Object.keys(files),
    manifests = keys.filter(
      (x) => /(^|\/)manifest\.json$/i.test(x) && !x.endsWith("/"),
    );
  const manifest = manifests.includes("manifest.json")
    ? "manifest.json"
    : manifests.length === 1
      ? manifests[0]
      : "";
  if (!manifest || manifest.split("/").length > 2)
    throw Error("В архиве нужен manifest.json в корне");
  const prefix = manifest.slice(0, -"manifest.json".length);
  for (const name of keys) {
    if (name.endsWith("/") || !name.startsWith(prefix)) continue;
    const relative = name.slice(prefix.length);
    if (!relative) continue;
    const target = path.join(destination, ...relative.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, files[name], { flag: "wx" });
  }
}
function readManifest(dir) {
  const file = path.join(dir, "manifest.json");
  if (!fs.existsSync(file) || fs.statSync(file).size > 1024 * 1024)
    throw Error("Нет корректного manifest.json");
  const m = JSON.parse(fs.readFileSync(file, "utf8"));
  if (
    ![2, 3].includes(m.manifest_version) ||
    typeof m.name !== "string" ||
    typeof m.version !== "string"
  )
    throw Error("Нужен манифест Chrome версии 2 или 3");
  return m;
}
function extensionName(dir, manifest) {
  const name = String(manifest.name || "").slice(0, 100);
  const match = /^__MSG_([\w@]+)__$/i.exec(name);
  if (
    !match ||
    !/^[a-z]{2,3}(?:_[A-Z]{2})?$/i.test(manifest.default_locale || "")
  )
    return name;
  try {
    const file = path.join(
      dir,
      "_locales",
      manifest.default_locale,
      "messages.json",
    );
    if (fs.statSync(file).size > 1048576) return name;
    const messages = JSON.parse(fs.readFileSync(file, "utf8"));
    const key = Object.keys(messages).find(
      (k) => k.toLowerCase() === match[1].toLowerCase(),
    );
    return String(messages[key]?.message || name).slice(0, 100);
  } catch {
    return name;
  }
}
function compatibilityNotes(manifest) {
  const permissions = Array.isArray(manifest.permissions)
    ? manifest.permissions
    : [];
  const limited = [
    "tabs",
    "activeTab",
    "contextMenus",
    "fontSettings",
    "commands",
    "downloads",
    "bookmarks",
    "history",
    "cookies",
    "proxy",
    "privacy",
    "notifications",
    "sidePanel",
    "declarativeNetRequest",
    "webNavigation",
    "identity",
    "offscreen",
  ];
  return permissions
    .filter((p) => limited.includes(p))
    .map((p) => "API " + p + " может работать ограниченно");
}
function extensionIcon(dir, manifest) {
  const icons =
    manifest.icons ||
    manifest.action?.default_icon ||
    manifest.browser_action?.default_icon;
  const candidate =
    typeof icons === "string"
      ? icons
      : icons &&
        Object.entries(icons).sort(
          (a, b) => Number(b[0]) - Number(a[0]),
        )[0]?.[1];
  if (typeof candidate !== "string") return "";
  try {
    safeName(candidate);
    const file = path.join(dir, ...candidate.split("/")),
      ext = path.extname(file).toLowerCase();
    if (
      ![".png", ".jpg", ".jpeg", ".webp"].includes(ext) ||
      fs.statSync(file).size > 131072
    )
      return "";
    const type = ext === ".jpg" || ext === ".jpeg" ? "jpeg" : ext.slice(1);
    return (
      `data:image/${type};base64,` + fs.readFileSync(file).toString("base64")
    );
  } catch {
    return "";
  }
}
function copyFolder(source, destination) {
  if (fs.lstatSync(source).isSymbolicLink())
    throw Error("Ссылки на каталоги не поддерживаются");
  const relative = path.relative(
    fs.realpathSync(source),
    fs.realpathSync(destination),
  );
  if (
    !relative.startsWith(".." + path.sep) &&
    relative !== ".." &&
    !path.isAbsolute(relative)
  )
    throw Error("Каталог установки находится внутри источника");
  let count = 0,
    total = 0;
  function walk(dir, dest) {
    for (const name of fs.readdirSync(dir)) {
      safeName(name);
      const src = path.join(dir, name),
        dst = path.join(dest, name),
        stat = fs.lstatSync(src);
      if (
        ++count > 5000 ||
        stat.isSymbolicLink() ||
        (!stat.isDirectory() && !stat.isFile())
      )
        throw Error("Недопустимый файл расширения");
      if (stat.isDirectory()) {
        fs.mkdirSync(dst);
        walk(src, dst);
      } else {
        if (stat.size > MAX_FILE || (total += stat.size) > MAX_TOTAL)
          throw Error("Расширение слишком большое");
        fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL);
      }
    }
  }
  walk(source, destination);
}
function stage(root, workspaceId) {
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId))
    throw Error("Неверное пространство");
  const dir = path.join(root, "extensions", workspaceId, crypto.randomUUID());
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function removeManaged(root, workspaceId, dir) {
  const base = path.resolve(root, "extensions", workspaceId),
    resolved = path.resolve(dir);
  if (
    !/^[0-9a-f-]{36}$/i.test(workspaceId) ||
    path.dirname(resolved) !== base ||
    !/^[0-9a-f-]{36}$/i.test(path.basename(resolved))
  )
    throw Error("Недопустимый каталог расширения");
  fs.rmSync(resolved, { recursive: true, force: true });
}
async function downloadStore(id, chromeVersion, fetcher = fetch) {
  if (!idPattern.test(id)) throw Error("Неверный ID");
  let url = new URL("https://clients2.google.com/service/update2/crx");
  for (const [k, v] of Object.entries({
    response: "redirect",
    prod: "chromium",
    prodversion: chromeVersion,
    acceptformat: "crx3",
    x: `id=${id}&installsource=ondemand&uc`,
  }))
    url.searchParams.set(k, v);
  const signal = AbortSignal.timeout(45000);
  for (let n = 0; n < 6; n++) {
    const res = await fetcher(url.href, { redirect: "manual", signal });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const next = new URL(res.headers.get("location"), url),
        host = next.hostname;
      if (
        next.protocol !== "https:" ||
        next.username ||
        next.password ||
        next.port ||
        ![
          "google.com",
          "googleusercontent.com",
          "gvt1.com",
          "googleapis.com",
        ].some((d) => host === d || host.endsWith("." + d))
      )
        throw Error("Недопустимое перенаправление");
      url = next;
      continue;
    }
    if (!res.ok || !res.body)
      throw Error("Магазин не вернул пакет расширения · HTTP " + res.status);
    const reader = res.body.getReader(),
      chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_ARCHIVE) {
        await reader.cancel();
        throw Error("Пакет слишком большой");
      }
      chunks.push(Buffer.from(value));
    }
    return unpackCrx(Buffer.concat(chunks), id);
  }
  throw Error("Слишком много перенаправлений");
}
module.exports = {
  MAX_ARCHIVE,
  storeId,
  unpackCrx,
  unpackZip,
  readManifest,
  extensionName,
  compatibilityNotes,
  extensionIcon,
  copyFolder,
  stage,
  removeManaged,
  downloadStore,
  safeName,
};
