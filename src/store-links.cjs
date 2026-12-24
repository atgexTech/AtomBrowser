const idPattern = /^[a-p]{32}$/;
function storeListingId(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return "";
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    return "";
  const parts = url.pathname.split("/").filter(Boolean);
  const detail =
    url.hostname === "chromewebstore.google.com" && parts[0] === "detail"
      ? parts.slice(1)
      : url.hostname === "chrome.google.com" &&
          parts[0] === "webstore" &&
          parts[1] === "detail"
        ? parts.slice(2)
        : [];
  return detail.find((part) => idPattern.test(part)) || "";
}
function storeId(value) {
  const s = String(value || "").trim();
  if (idPattern.test(s)) return s;
  const id = storeListingId(s);
  if (!id) throw Error("Введите ID или ссылку на расширение Chrome Web Store");
  return id;
}
function storeListing(id) {
  if (!idPattern.test(id)) throw Error("Неверный ID расширения");
  return "https://chromewebstore.google.com/detail/" + id;
}
function storeSearch(query) {
  const text = String(query || "")
    .trim()
    .slice(0, 150);
  return text
    ? "https://chromewebstore.google.com/search/" + encodeURIComponent(text)
    : "https://chromewebstore.google.com/";
}
module.exports = {
  idPattern,
  storeListingId,
  storeId,
  storeListing,
  storeSearch,
};
