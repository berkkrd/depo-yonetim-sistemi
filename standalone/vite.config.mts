/**
 * `npm run build:standalone` → dist-standalone/Ornek-Depo.html
 * Tüm React bileşenleri, Tailwind stilleri, marka teması/logo, Lucide ikonları, yazı tipleri ve
 * localStorage veri katmanı tek bir HTML dosyasına gömülür; file:// üzerinden çift tıkla açılır.
 * Next.js projesine dokunmaz: next/link ve next/navigation yalnızca burada hash yönlendiriciye bağlanır.
 */
import { Resvg } from "@resvg/resvg-js";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { brandIconSvg } from "../src/components/brand-logo-paths";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Sekme ikonlarını data URI olarak gömer (ayrı dosya kalmaz, file:// ile de görünür).
 * Safari SVG favicon kullanmadığı için PNG sürümleri de eklenir; ikonlar Next.js tarafındaki
 * src/app/icon.svg · favicon.ico · apple-icon.png ile aynı kaynaktan (brandIconSvg) üretilir.
 * Yer tutucu index.html'deki <!-- app:icons --> yorumudur; bulunamazsa derleme hata verir.
 */
const inlineIcons: Plugin = {
  name: "inline-icons",
  transformIndexHtml: {
    order: "pre",
    handler(html) {
      const marker = "<!-- app:icons -->";
      if (!html.includes(marker)) throw new Error(`index.html içinde ${marker} yer tutucusu yok`);
      const png = (svg: string, size: number) =>
        `data:image/png;base64,${Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng()).toString("base64")}`;
      const rounded = brandIconSvg();
      const links = [
        `<link rel="icon" type="image/png" sizes="32x32" href="${png(rounded, 32)}" />`,
        `<link rel="icon" type="image/png" sizes="16x16" href="${png(rounded, 16)}" />`,
        `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${Buffer.from(rounded).toString("base64")}" />`,
        `<link rel="apple-touch-icon" sizes="180x180" href="${png(brandIconSvg({ rounded: false }), 180)}" />`,
      ];
      return html.replace(marker, links.join("\n    "));
    },
  },
};

export default defineConfig({
  root: here("./"),
  base: "./",
  publicDir: false,
  plugins: [inlineIcons, react(), tailwindcss(), viteSingleFile({ removeViteModuleLoader: true, outputFileName: "Ornek-Depo.html" })],
  resolve: {
    alias: [
      { find: /^next\/link$/, replacement: here("./next-link.tsx") },
      { find: /^next\/navigation$/, replacement: here("./next-navigation.ts") },
      { find: /^@\//, replacement: here("../src/") },
    ],
  },
  define: {
    // Tek dosyalık sürüm her zaman Yerel Mod'da (localStorage) çalışır ve test bandını gösterir.
    "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify(""),
    "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": JSON.stringify(""),
    "process.env.NEXT_PUBLIC_TEST_BANNER": JSON.stringify("1"),
  },
  build: {
    outDir: here("../dist-standalone"),
    emptyOutDir: true,
    target: "es2022",
    reportCompressedSize: false,
    chunkSizeWarningLimit: 4096,
  },
});
