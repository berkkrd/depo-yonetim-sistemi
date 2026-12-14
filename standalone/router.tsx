import { createContext, useContext, useSyncExternalStore } from "react";

/**
 * Tek dosyalık sürüm için hash tabanlı yönlendirici.
 * Adres biçimi: Ornek-Depo.html#/envanter/<id>?q=...  — file:// altında sunucu gerektirmez.
 */

export interface HashLocation {
  pathname: string;
  search: string;
}

function readHash(): HashLocation {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [path = "/", search = ""] = raw.split("?", 2) as [string?, string?];
  const pathname = "/" + path.split("/").filter(Boolean).map(decodeURIComponent).join("/");
  return { pathname, search };
}

let current = readHash();
const listeners = new Set<() => void>();

function onHashChange() {
  current = readHash();
  listeners.forEach((l) => l());
}

if (typeof window !== "undefined") window.addEventListener("hashchange", onHashChange);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useHashLocation(): HashLocation {
  return useSyncExternalStore(subscribe, () => current);
}

/** "/envanter?q=x" → "#/envanter?q=x" */
export function toHash(href: string): string {
  if (href.startsWith("#")) return href;
  return "#" + (href.startsWith("/") ? href : "/" + href);
}

export function navigate(href: string, replace = false): void {
  const hash = toHash(href);
  if (replace) {
    history.replaceState(null, "", hash);
    onHashChange();
  } else if (window.location.hash !== hash) {
    window.location.hash = hash;
  }
}

/** Dinamik segment değerleri (ör. /envanter/[id]). */
export const RouteParamsContext = createContext<Record<string, string>>({});
export const useRouteParams = () => useContext(RouteParamsContext);
