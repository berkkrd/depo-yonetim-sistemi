import { describe, expect, it } from "vitest";
import { buildSeedSnapshot } from "../seed";
import { buildCountPlan, confirmCount, confirmGeneralCount, countAdjustments, daysSince, lastCountByLocation, noDiffCountNote, parseCountEntry } from "./counts";
import { buildStockIndex, quantityAt } from "./stock";
import { SnapshotSchema, type MovementInput, type Snapshot } from "./types";

let counter = 0;
const ctxFor = (s: Snapshot, role: "admin" | "warehouse" | "viewer", now = "2026-12-03T10:00:00.000Z") => ({
  actorId: s.personnel.find((p) => p.role === role)!.id,
  now,
  newId: () => `c-${++counter}`,
});

function setup() {
  const s = buildSeedSnapshot("catalog-with-stock");
  const loc = (code: string) => s.locations.find((l) => l.code === code)!.id;
  const product = (sku: string) => s.products.find((p) => p.sku === sku)!;
  return { s, loc, product };
}

const adjust = (over: Partial<MovementInput>): MovementInput => ({
  type: "ADJUST",
  productId: "",
  quantity: 1,
  fromLocationId: null,
  toLocationId: null,
  serialNumbers: [],
  reference: "SAYIM",
  note: "Dönem sonu sayımı",
  ...over,
});

describe("depo sayımı", () => {
  it("farkları düzeltir ve yalnızca o deponun sayacını sıfırlar", () => {
    const { s, loc, product } = setup();
    const p = product("STK-AG-0008");
    const r = confirmCount(
      s,
      { locationId: loc("D1"), countedLines: 3, note: "Aralık sayımı", adjustments: [adjust({ productId: p.id, quantity: 2, fromLocationId: loc("D1") })] },
      ctxFor(s, "warehouse"),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { snapshot, record } = r.value;
    expect(quantityAt(buildStockIndex(snapshot), p.id, loc("D1"))).toBe(28);
    expect(snapshot.movements[0]!.type).toBe("ADJUST");
    expect(record).toMatchObject({ kind: "location", countedLines: 3, adjustedLines: 1, locationId: loc("D1") });
    const last = lastCountByLocation(snapshot);
    expect(last.get(loc("D1"))?.id).toBe(record.id);
    expect(last.has(loc("MRK"))).toBe(false);
  });

  it("fark çıkmasa da sayım kaydı oluşturur", () => {
    const { s, loc } = setup();
    const r = confirmCount(s, { locationId: loc("D2"), countedLines: 5, note: "Fark yok", adjustments: [] }, ctxFor(s, "warehouse"));
    expect(r.ok && r.value.snapshot.counts).toHaveLength(1);
    expect(r.ok && r.value.snapshot.movements.length).toBe(s.movements.length);
  });

  it("görüntüleyici sayım onaylayamaz; açıklama ve en az bir kalem zorunlu", () => {
    const { s, loc } = setup();
    expect(confirmCount(s, { locationId: loc("D2"), countedLines: 1, note: "Sayım", adjustments: [] }, ctxFor(s, "viewer")).ok).toBe(false);
    expect(confirmCount(s, { locationId: loc("D2"), countedLines: 1, note: " ", adjustments: [] }, ctxFor(s, "warehouse")).ok).toBe(false);
    expect(confirmCount(s, { locationId: loc("D2"), countedLines: 0, note: "Sayım", adjustments: [] }, ctxFor(s, "warehouse")).ok).toBe(false);
  });

  it("başka lokasyona ait veya stoğu aşan düzeltmede hiçbir şey kaydedilmez", () => {
    const { s, loc, product } = setup();
    const p = product("STK-AG-0008");
    const other = confirmCount(s, { locationId: loc("D2"), countedLines: 1, note: "Sayım", adjustments: [adjust({ productId: p.id, fromLocationId: loc("D1") })] }, ctxFor(s, "warehouse"));
    expect(other.ok).toBe(false);
    const tooMuch = confirmCount(s, { locationId: loc("D1"), countedLines: 1, note: "Sayım", adjustments: [adjust({ productId: p.id, quantity: 999, fromLocationId: loc("D1") })] }, ctxFor(s, "warehouse"));
    expect(tooMuch.ok).toBe(false);
  });
});

describe("genel sayım onayı", () => {
  it("stoğa dokunmadan 4 depo için kayıt oluşturur; yalnızca Yönetici", () => {
    const { s } = setup();
    expect(confirmGeneralCount(s, { note: "Yıl sonu" }, ctxFor(s, "warehouse")).ok).toBe(false);
    const r = confirmGeneralCount(s, { note: "Yıl sonu genel sayım" }, ctxFor(s, "admin"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.records).toHaveLength(4);
    expect(r.value.records.every((c) => c.kind === "general")).toBe(true);
    expect(r.value.snapshot.stock).toBe(s.stock);
    expect(r.value.snapshot.movements).toBe(s.movements);
    expect(lastCountByLocation(r.value.snapshot).size).toBe(4);
  });
});

describe("geçen gün", () => {
  it("İstanbul takvim gününe göre sayar", () => {
    const now = new Date("2026-12-03T10:00:00.000Z"); // 13:00 İstanbul
    expect(daysSince("2026-12-03T05:00:00.000Z", now)).toBe(0);
    expect(daysSince("2026-12-02T21:00:00.000Z", now)).toBe(0); // 3 Aralık 00:00 İstanbul
    expect(daysSince("2026-12-02T20:59:00.000Z", now)).toBe(1); // 2 Aralık 23:59 İstanbul
    expect(daysSince("2026-11-03T10:00:00.000Z", now)).toBe(30);
  });

  it("sayım alanı olmayan eski yerel veri okunabilir kalır", () => {
    const { s } = setup();
    const { counts: _, ...legacy } = s;
    const parsed = SnapshotSchema.safeParse(JSON.parse(JSON.stringify(legacy)));
    expect(parsed.success && parsed.data.counts).toEqual([]);
  });
});

describe("hızlı sayım planı", () => {
  const sys: Record<string, number> = { a: 40, b: 12, c: 0, d: 5 };
  const ids = Object.keys(sys);
  const system = (id: string) => sys[id]!;

  it("girdi ayrıştırma: boş, tam sayı, geçersiz", () => {
    expect(parseCountEntry(undefined)).toBeNull();
    expect(parseCountEntry("  ")).toBeNull();
    expect(parseCountEntry("037")).toBe(37);
    expect(parseCountEntry("-1")).toBe("invalid");
    expect(parseCountEntry("2.5")).toBe("invalid");
  });

  it("yalnızca fark girilir, boşlar sistemle aynı sayılır → tek ADJUST, tüm lokasyon sayılmış", () => {
    const plan = buildCountPlan(ids, system, { a: "37" }, true);
    expect(plan.countedLines).toBe(4);
    expect(plan.enteredLines).toBe(1);
    expect(plan.lines.filter((l) => l.auto)).toHaveLength(3);
    expect(plan.diffs).toEqual([{ productId: "a", system: 40, counted: 37, delta: -3, auto: false }]);
    const [adj] = countAdjustments(plan, "L1", "Aralık sayımı", "SAYIM-2026-12-04");
    expect(adj).toMatchObject({ type: "ADJUST", productId: "a", quantity: 3, fromLocationId: "L1", toLocationId: null, note: "Aralık sayımı (sistem 40 → sayılan 37)" });
  });

  it("seçenek kapalıyken boş satırlar sayılmaz", () => {
    const plan = buildCountPlan(ids, system, { a: "37", b: "12" }, false);
    expect(plan.countedLines).toBe(2);
    expect(plan.blankLines).toBe(2);
    expect(plan.diffs).toHaveLength(1);
  });

  it("hiç değer girilmeden farksız plan: fark yok, tüm kalemler sayılmış", () => {
    const plan = buildCountPlan(ids, system, {}, true);
    expect(plan.diffs).toHaveLength(0);
    expect(plan.countedLines).toBe(4);
    expect(countAdjustments(plan, "L1", "x", "r")).toEqual([]);
  });

  it("geçersiz değer plana girmez, ayrıca raporlanır; fazla sayım + yönüyle yazılır", () => {
    const plan = buildCountPlan(ids, system, { a: "-2", c: "3" }, true);
    expect(plan.invalidIds).toEqual(["a"]);
    expect(countAdjustments(plan, "L1", "Sayım", "r")[0]).toMatchObject({ productId: "c", quantity: 3, fromLocationId: null, toLocationId: "L1" });
  });

  it("farksız sayım: stok değişmez, sayaç sıfırlanır, kayıt '[Lokasyon] farksız sayıldı'", () => {
    const { s, loc } = setup();
    const quantityIds = s.products.filter((p) => !p.isSerialized && p.active).map((p) => p.id);
    const index = buildStockIndex(s);
    const plan = buildCountPlan(quantityIds, (id) => quantityAt(index, id, loc("D2")), {}, true);
    const name = s.locations.find((l) => l.code === "D2")!.name;
    const r = confirmCount(
      s,
      { locationId: loc("D2"), countedLines: plan.countedLines, note: noDiffCountNote(name, ""), adjustments: countAdjustments(plan, loc("D2"), "x", "r") },
      ctxFor(s, "warehouse", "2026-12-04T08:00:00.000Z"),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.snapshot.stock).toEqual(s.stock);
    expect(r.value.snapshot.movements).toHaveLength(s.movements.length);
    expect(r.value.record).toMatchObject({ kind: "location", adjustedLines: 0, countedLines: quantityIds.length, note: `${name} farksız sayıldı` });
    expect(daysSince(lastCountByLocation(r.value.snapshot).get(loc("D2"))!.createdAt, new Date("2026-12-04T15:00:00.000Z"))).toBe(0);
    expect(noDiffCountNote("Depo 2", " Yıl sonu ")).toBe("Depo 2 farksız sayıldı — Yıl sonu");
  });
});
