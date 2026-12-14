import { describe, expect, it } from "vitest";
import { buildSeedSnapshot } from "../seed";
import { applyMovement } from "./movements";
import { catalogCoverage, categoryOps, locationOps } from "./overview";
import { buildStockIndex } from "./stock";
import { DEFAULT_CATEGORIES } from "./constants";
import type { Snapshot } from "./types";

const ctx = (s: Snapshot) => ({ actorId: s.personnel.find((p) => p.role === "warehouse")!.id, now: "2026-12-03T12:00:00.000Z", newId: () => crypto.randomUUID() });

describe("depo operasyon metrikleri", () => {
  it("kalem, birim, cihaz ve kritik sayılarını depo bazında verir", () => {
    const s = buildSeedSnapshot("catalog-with-stock");
    const index = buildStockIndex(s);
    const ops = locationOps(s, index, s.locations);
    expect(ops).toHaveLength(4);
    const d1 = ops.find((o) => o.location.code === "D1")!;
    expect(d1.items).toBeGreaterThan(0);
    expect(d1.units + d1.meters).toBeGreaterThanOrEqual(d1.items);
    // Metre bazlı kalemler adet toplamına karışmaz
    const metreAtD1 = s.products.filter((p) => p.active && p.unit === "metre").reduce((n, p) => n + (index.get(p.id)?.get(d1.location.id) ?? 0), 0);
    expect(d1.meters).toBe(metreAtD1);
    expect(d1.devices).toBe(s.serials.filter((x) => x.status === "in_stock" && x.locationId === d1.location.id).length);
    expect(d1.lastMovementAt).not.toBeNull();
    // Cihazlar toplam birimin içindedir; tüm depoların cihaz toplamı stoktaki seri sayısına eşit
    expect(ops.reduce((n, o) => n + o.devices, 0)).toBe(s.serials.filter((x) => x.status === "in_stock").length);
  });

  it("tükenen kalemi, son stoğunun bulunduğu depoya yazar", () => {
    const s = buildSeedSnapshot("catalog-with-stock");
    const index = buildStockIndex(s);
    // Stoğu yalnızca tek depoda olan adet bazlı bir ürün
    const pick = s.products
      .filter((p) => p.active && !p.isSerialized)
      .map((p) => ({ p, at: s.locations.filter((l) => (index.get(p.id)?.get(l.id) ?? 0) > 0) }))
      .find((x) => x.at.length === 1)!;
    const loc = pick.at[0]!.id;
    const qty = index.get(pick.p.id)!.get(loc)!;
    const before = locationOps(s, index, s.locations).find((o) => o.location.id === loc)!;
    const o = applyMovement(s, { type: "OUT", productId: pick.p.id, quantity: qty, fromLocationId: loc, toLocationId: null, serialNumbers: [], reference: "", note: "Saha" }, ctx(s));
    if (!o.ok) throw new Error(o.error);
    const after = locationOps(o.value.snapshot, buildStockIndex(o.value.snapshot), s.locations).find((x) => x.location.id === loc)!;
    expect(after.out).toBe(before.out + 1);
    expect(after.items).toBe(before.items - 1);
    expect(after.units + after.meters).toBe(before.units + before.meters - qty);
  });
});

describe("kategori ve katalog", () => {
  it("7 kategorinin tamamını listeler ve aktif kalemleri sayar", () => {
    const s = buildSeedSnapshot("catalog-with-stock");
    const rows = categoryOps(s, buildStockIndex(s));
    expect(rows.map((r) => r.category)).toEqual(DEFAULT_CATEGORIES.map((c) => c.key));
    expect(rows.reduce((n, r) => n + r.items, 0)).toBe(s.products.filter((p) => p.active).length);
    expect(rows.every((r) => r.stocked <= r.items)).toBe(true);
  });

  it("aktif/pasif oranını hesaplar", () => {
    const s = buildSeedSnapshot("catalog-with-stock");
    const one = { ...s, products: s.products.map((p, i) => (i === 0 ? { ...p, active: false } : p)) };
    const c = catalogCoverage(one);
    expect(c.active + c.inactive).toBe(s.products.length);
    expect(c.inactive).toBe(1);
    expect(c.activePercent).toBe(Math.round(((s.products.length - 1) / s.products.length) * 100));
    expect(catalogCoverage({ ...s, products: [] }).activePercent).toBe(0);
  });
});
