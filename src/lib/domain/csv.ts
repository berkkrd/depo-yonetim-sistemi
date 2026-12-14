/** Türkçe Excel uyumlu CSV: UTF-8 BOM, `;` ayraç, CRLF satır sonu. */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const escape = (value: string | number | null | undefined): string => {
    if (value === null || value === undefined) return "";
    const s = typeof value === "number" ? String(value).replace(".", ",") : value;
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers, ...rows].map((row) => row.map(escape).join(";"));
  return "﻿" + lines.join("\r\n");
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function csvFilename(base: string, now = new Date()): string {
  const stamp = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  return `ornek-depo-${base}-${stamp}.csv`;
}
