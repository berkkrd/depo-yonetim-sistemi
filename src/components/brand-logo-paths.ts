/**
 * Genel uygulama işareti — izometrik bir kutu (depo/stok). Kurumsal bir logo değildir;
 * kendi markanızı kullanmak için bu dosyadaki yolları ve renkleri değiştirip `npm run icons` çalıştırın.
 * Parçalar ayrı tutulur; renkler açık/koyu zemin varyantına göre brand.tsx'te atanır.
 */
export type LogoPart = "top" | "side";

/** İşaretin viewBox'ı (kare ikon için). */
export const MARK_VIEWBOX = "0 0 100 100";

export const LOGO_PATHS: { part: LogoPart; d: string }[] = [
  { part: "top", d: "M50 6 92 27 50 48 8 27Z" },
  { part: "side", d: "M8 35 46 54V94L8 75Z" },
  { part: "side", d: "M54 54 92 35V75L54 94Z" },
];

/** Uygulama renkleri. */
export const BRAND = { navy: "#1c478e", cyan: "#00bdf2", white: "#ffffff", /** Depo vurgu turuncusu */ orange: "#f57d27" } as const;

/**
 * Depo vurgusu: kutunun yan yüzlerinin alt şeridi bu y değerinden itibaren turuncu boyanır.
 * Değer viewBox koordinatlarındadır.
 */
export const DEPO_ACCENT_CUT_Y = 80;

/**
 * Uygulama ikonu (favicon / apple-touch-icon) SVG metni: lacivert zemin + kutu işareti + turuncu raf çizgisi.
 * Bağımlılıksızdır; hem scripts/generate-icons.ts hem standalone/vite.config.mts kullanır.
 * `rounded: false` iOS ana ekran ikonu içindir (köşeleri sistem yuvarlar).
 */
export function brandIconSvg({ rounded = true }: { rounded?: boolean } = {}): string {
  const [vx, vy, vw, vh] = MARK_VIEWBOX.split(" ").map(Number) as [number, number, number, number];
  const pad = 22;
  const side = Math.max(vw, vh) + pad * 2;
  const ox = vx - (side - vw) / 2;
  const shelf = { h: side * 0.065, gap: side * 0.05 };
  // İşaret + raf birlikte dikeyde ortalanır
  const groupH = vh + shelf.gap + shelf.h;
  const oy = vy - (side - groupH) / 2;
  const shelfY = vy + vh + shelf.gap;
  const path = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ox} ${oy} ${side} ${side}">`,
    `<defs><clipPath id="depo"><rect x="${ox}" y="${DEPO_ACCENT_CUT_Y}" width="${side}" height="${side}"/></clipPath></defs>`,
    `<rect x="${ox}" y="${oy}" width="${side}" height="${side}" rx="${rounded ? side * 0.2 : 0}" fill="${BRAND.navy}"/>`,
    ...LOGO_PATHS.map((p) => path(p.d, p.part === "top" ? BRAND.cyan : BRAND.white)),
    `<g clip-path="url(#depo)">${LOGO_PATHS.filter((p) => p.part === "side").map((p) => path(p.d, BRAND.orange)).join("")}</g>`,
    `<rect x="${vx + 8}" y="${shelfY}" width="${vw - 16}" height="${shelf.h}" rx="${shelf.h / 2}" fill="${BRAND.orange}"/>`,
    `</svg>`,
  ].join("");
}
