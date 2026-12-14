/**
 * Tarayıcı ikonlarını üretir (Next.js app/ dosya kuralı):
 *   src/app/icon.svg       — modern tarayıcılar
 *   src/app/favicon.ico    — Safari ve eski tarayıcılar (16/32/48 px PNG gömülü ICO)
 *   src/app/apple-icon.png — iOS/macOS apple-touch-icon (180 px)
 * Kaynak: src/components/brand-logo-paths.ts → brandIconSvg(). Logo/renk değişince: npm run icons
 */
import { writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { brandIconSvg } from "../src/components/brand-logo-paths.ts";

const out = (p: string) => new URL(`../src/app/${p}`, import.meta.url);
const png = (svg: string, size: number) => new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();

function ico(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // 1 = ikon
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + images.length * 16;
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt16LE(1, 4); // renk düzlemi
    e.writeUInt16LE(32, 6); // bit derinliği
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

const rounded = brandIconSvg();
writeFileSync(out("icon.svg"), rounded + "\n");
writeFileSync(out("favicon.ico"), ico([16, 32, 48].map((size) => ({ size, data: png(rounded, size) }))));
writeFileSync(out("apple-icon.png"), png(brandIconSvg({ rounded: false }), 180));
console.log("İkonlar üretildi: src/app/icon.svg, favicon.ico, apple-icon.png");
