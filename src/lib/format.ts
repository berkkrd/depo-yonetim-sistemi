const TZ = "Europe/Istanbul";

const numberFmt = new Intl.NumberFormat("tr-TR");
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
const dateFmt = new Intl.DateTimeFormat("tr-TR", { timeZone: TZ, dateStyle: "medium" });

export const formatNumber = (n: number) => numberFmt.format(n);
export const formatDateTime = (iso: string) => dateTimeFmt.format(new Date(iso));
export const formatDate = (iso: string) => dateFmt.format(new Date(iso));

/** "2 saat önce" gibi kısa göreli zaman. */
export function formatRelative(iso: string, now = Date.now()): string {
  const diff = Math.round((now - new Date(iso).getTime()) / 1000);
  if (diff < 60) return "az önce";
  if (diff < 3600) return `${Math.floor(diff / 60)} dk önce`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} sa önce`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} gün önce`;
  return formatDate(iso);
}

/** Türkçe duyarlı, büyük/küçük harf bağımsız arama anahtarı. */
export function searchKey(...parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ").toLocaleLowerCase("tr-TR");
}

export function matchesQuery(haystack: string, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("tr-TR");
  if (!q) return true;
  return q.split(/\s+/).every((term) => haystack.includes(term));
}

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}
