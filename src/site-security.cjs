const { createHash } = require("node:crypto");

const overridable = new Set([
  "ERR_CERT_AUTHORITY_INVALID",
  "ERR_CERT_COMMON_NAME_INVALID",
  "ERR_CERT_DATE_INVALID",
]);
function httpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.origin
      : "";
  } catch {
    return "";
  }
}
function certificateFingerprint(certificate) {
  if (typeof certificate?.data !== "string" || !certificate.data) return "";
  return createHash("sha256").update(certificate.data).digest("hex");
}
function canOverride(error, url, fingerprint) {
  return (
    overridable.has(error) &&
    !!httpsOrigin(url) &&
    /^[a-f0-9]{64}$/.test(fingerprint || "")
  );
}
function matchesGrant(grant, url, fingerprint) {
  return (
    !!grant &&
    !!fingerprint &&
    grant.origin === httpsOrigin(url) &&
    grant.fingerprint === fingerprint
  );
}
function httpAlternative(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    url.protocol = "http:";
    return url.href;
  } catch {
    return "";
  }
}
module.exports = {
  httpsOrigin,
  certificateFingerprint,
  canOverride,
  matchesGrant,
  httpAlternative,
};
