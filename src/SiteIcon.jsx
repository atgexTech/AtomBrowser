import React, { useEffect, useState } from "react";
import { Globe, Search, ListChecks, History, Download } from "lucide-react";
import { ServiceIcon } from "./ServiceIcon";

export function iconFor(url, icons = {}) {
  try {
    return icons[new URL(url).origin] || "";
  } catch {
    return "";
  }
}

export function SiteIcon({ url, icon = "", size = 20 }) {
  const [failed, F] = useState(false);
  useEffect(() => F(false), [icon]);
  if (url === "atom://new" || url === "atom://react")
    return <Search size={size} />;
  if (url === "atom://plan") return <ListChecks size={size} />;
  if (url === "atom://history") return <History size={size} />;
  if (url === "atom://downloads") return <Download size={size} />;
  const service = ServiceIcon({ url, size });
  if (service) return service;
  return icon.startsWith("data:image/") && !failed ? (
    <img
      className="siteIcon"
      src={icon}
      width={size}
      height={size}
      alt=""
      draggable={false}
      onError={() => F(true)}
    />
  ) : (
    <Globe size={size} />
  );
}
