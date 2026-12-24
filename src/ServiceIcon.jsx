import React from "react";
import icons from "./service-icons.json";

const hosts = {
  "instagram.com": "instagram",
  "open.spotify.com": "spotify",
  "web.telegram.org": "telegram",
  "youtube.com": "youtube",
  "web.whatsapp.com": "whatsapp",
  "discord.com": "discord",
  "mail.google.com": "gmail",
};
export function serviceColor(url) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return icons[hosts[host]]?.color || "";
  } catch {
    return "";
  }
}
export function ServiceIcon({ url, size = 20 }) {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {}
  const icon = icons[hosts[host]];
  return icon ? (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={icon.color}
      aria-hidden="true"
    >
      <path d={icon.path} />
    </svg>
  ) : null;
}
