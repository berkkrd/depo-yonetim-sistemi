// supabase/seed.sql üretir — kaynak: src/lib/seed-data.ts (Yerel Mod ile aynı veri).
// Çalıştırma: node scripts/generate-seed-sql.ts
import { writeFileSync } from "node:fs";
import {
  SEED_OPENING_NOTE,
  SEED_OPENING_REFERENCE,
  SEED_PERSONNEL,
  SEED_PRODUCTS,
} from "../src/lib/seed-data.ts";

const q = (v: string | number | null | undefined): string =>
  v === null || v === undefined ? "null" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`;

const lines: string[] = [
  "-- OTOMATİK ÜRETİLDİ: node scripts/generate-seed-sql.ts (kaynak: src/lib/seed-data.ts)",
  "-- schema.sql'den sonra, BOŞ bir veritabanında bir kez çalıştırın.",
  "-- Yalnızca rol hesaplarını isterseniz '-- KATALOG' bölümünden sonrasını çalıştırmayın.",
  "begin;",
  "",
  "-- PERSONEL",
];
for (const p of SEED_PERSONNEL) {
  lines.push(`insert into public.personnel (full_name, title, role) values (${q(p.fullName)}, ${q(p.title)}, ${q(p.role)});`);
}

lines.push("", "-- KATALOG");
for (const p of SEED_PRODUCTS) {
  lines.push(
    `insert into public.products (sku, name, brand, model, category, unit, critical_threshold, unit_cost, is_serialized, description) values (` +
      [q(p.sku), q(p.name), q(p.brand), q(p.model), q(p.category), q(p.unit), q(p.criticalThreshold), q(p.unitCost), p.serials ? "true" : "false", q(p.description ?? null)].join(", ") +
      ");",
  );
}

lines.push("", "-- AÇILIŞ STOĞU (her biri apply_stock_movement ile IN hareketi olarak kaydedilir)");
const admin = SEED_PERSONNEL.find((p) => p.role === "admin")!;
const adminId = `(select id from public.personnel where full_name = ${q(admin.fullName)} limit 1)`;
for (const p of SEED_PRODUCTS) {
  for (const [code, value] of Object.entries(p.serials ?? p.stock ?? {})) {
    const serials = Array.isArray(value) ? `array[${value.map((s) => q(s)).join(", ")}]::text[]` : "'{}'::text[]";
    const qty = Array.isArray(value) ? 0 : value;
    lines.push(
      `select public.apply_stock_movement('IN', (select id from public.products where sku = ${q(p.sku)}), ${qty}, null, ` +
        `(select id from public.locations where code = ${q(code)}), ${serials}, ${adminId}, ${q(SEED_OPENING_REFERENCE)}, ${q(SEED_OPENING_NOTE)});`,
    );
  }
}
lines.push("", "commit;", "");

writeFileSync(new URL("../supabase/seed.sql", import.meta.url), lines.join("\n"));
console.log(`supabase/seed.sql yazıldı (${SEED_PRODUCTS.length} ürün).`);
