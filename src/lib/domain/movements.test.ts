import { describe, expect, it } from "vitest";
import { buildSeedSnapshot } from "../seed";
import { saveProduct } from "./catalog";
import { applyMovement, parseSerialText } from "./movements";
import { buildStockIndex, quantityAt, stockStatus, suggestSku, totalQuantity } from "./stock";
import { toCsv } from "./csv";
import type { MovementInput, Snapshot } from "./types";

let counter = 0;
const ctxFor = (snapshot: Snapshot, role: "admin" | "warehouse" | "viewer" = "warehouse") => ({
  actorId: snapshot.personnel.find((p) => p.role === role)!.id,
  now: "2026-12-03T10:00:00.000Z",
  newId: () => `id-${++counter}`,
});

function setup() {
  const s = buildSeedSnapshot("catalog-with-stock");
  const loc = (code: string) => s.locations.find((l) => l.code === code)!.id;
  const product = (sku: string) => s.products.find((p) => p.sku === sku)!;
  return { s, loc, product };
}

const base = (over: Partial<MovementInput>): MovementInput => ({
  type: "IN",
  productId: "",
  quantity: 0,
  fromLocationId: null,
  toLocationId: null,
  serialNumbers: [],
  reference: "",
  note: "",
  ...over,
});

describe("seed", () => {
  it("açılış stoğunu hareketlerle tutarlı oluşturur", () => {
    const { s, loc, product } = setup();
    const index = buildStockIndex(s);
    expect(quantityAt(index, product("STK-AG-0008").id, loc("D1"))).toBe(30);
    expect(quantityAt(index, product("STK-AG-0001").id, loc("D1"))).toBe(2);
    expect(s.movements.every((m) => m.type === "IN")).toBe(true);
    expect(totalQuantity(index, product("STK-AG-0011").id)).toBe(0);
  });

  it("boş modda yalnızca lokasyon ve personel içerir", () => {
    const s = buildSeedSnapshot("empty");
    expect(s.locations).toHaveLength(4);
    expect(s.products).toHaveLength(0);
  });
});

describe("adet bazlı hareketler", () => {
  it("transfer kaynaktan düşer, hedefe ekler", () => {
    const { s, loc, product } = setup();
    const p = product("STK-AG-0008");
    const r = applyMovement(s, base({ type: "TRANSFER", productId: p.id, quantity: 5, fromLocationId: loc("D1"), toLocationId: loc("MRK") }), ctxFor(s));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const index = buildStockIndex(r.value.snapshot);
    expect(quantityAt(index, p.id, loc("D1"))).toBe(25);
    expect(quantityAt(index, p.id, loc("MRK"))).toBe(17);
    expect(r.value.movement.personnelName).toBe("Depo Sorumlusu");
    expect(r.value.snapshot.movements[0]).toBe(r.value.movement);
  });

  it("stok negatife düşemez", () => {
    const { s, loc, product } = setup();
    const p = product("STK-AG-0008");
    const r = applyMovement(s, base({ type: "OUT", productId: p.id, quantity: 31, fromLocationId: loc("D1"), note: "Saha kurulumu" }), ctxFor(s));
    expect(r).toEqual({ ok: false, error: "Yetersiz stok: kaynakta 30 var, 31 istendi." });
  });

  it("aynı lokasyona transfer reddedilir", () => {
    const { s, loc, product } = setup();
    const r = applyMovement(s, base({ type: "TRANSFER", productId: product("STK-AG-0008").id, quantity: 1, fromLocationId: loc("D1"), toLocationId: loc("D1") }), ctxFor(s));
    expect(r.ok).toBe(false);
  });

  it("çıkış ve düzeltme açıklama ister", () => {
    const { s, loc, product } = setup();
    const r = applyMovement(s, base({ type: "OUT", productId: product("STK-AG-0008").id, quantity: 1, fromLocationId: loc("D1") }), ctxFor(s));
    expect(r).toEqual({ ok: false, error: "Bu işlem için açıklama zorunludur." });
  });

  it("sayım düzeltmesi tek lokasyonda azaltır", () => {
    const { s, loc, product } = setup();
    const p = product("STK-KB-0002");
    const r = applyMovement(s, base({ type: "ADJUST", productId: p.id, quantity: 4, fromLocationId: loc("MRK"), note: "Sayım farkı" }), ctxFor(s));
    expect(r.ok).toBe(true);
    if (r.ok) expect(quantityAt(buildStockIndex(r.value.snapshot), p.id, loc("MRK"))).toBe(36);
  });

  it("görüntüleyici stok işlemi yapamaz", () => {
    const { s, loc, product } = setup();
    const r = applyMovement(s, base({ productId: product("STK-AG-0008").id, quantity: 1, toLocationId: loc("D1") }), ctxFor(s, "viewer"));
    expect(r).toEqual({ ok: false, error: "Görüntüleyici rolü stok işlemi yapamaz." });
  });
});

describe("seri numaralı hareketler", () => {
  it("transfer seri numarasının lokasyonunu taşır", () => {
    const { s, loc, product } = setup();
    const p = product("STK-AG-0001");
    const r = applyMovement(s, base({ type: "TRANSFER", productId: p.id, fromLocationId: loc("D1"), toLocationId: loc("D3"), serialNumbers: ["fg100ftk23002217"] }), ctxFor(s));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const item = r.value.snapshot.serials.find((x) => x.serialNumber === "FG100FTK23002217")!;
    expect(item.locationId).toBe(loc("D3"));
    expect(r.value.movement.quantity).toBe(1);
  });

  it("başka lokasyondaki seri numarası çıkarılamaz", () => {
    const { s, loc, product } = setup();
    const r = applyMovement(s, base({ type: "OUT", productId: product("STK-AG-0001").id, fromLocationId: loc("D2"), serialNumbers: ["FG100FTK23002217"], note: "Müşteri kurulumu" }), ctxFor(s));
    expect(r).toEqual({ ok: false, error: "Seri numarası kaynak lokasyonda stokta değil: FG100FTK23002217" });
  });

  it("stoktaki seri numarası tekrar girilemez, çıkışı yapılan geri girilebilir", () => {
    const { s, loc, product } = setup();
    const p = product("STK-AG-0001");
    const dup = applyMovement(s, base({ productId: p.id, toLocationId: loc("MRK"), serialNumbers: ["FG100FTK23001842"] }), ctxFor(s));
    expect(dup.ok).toBe(false);

    const out = applyMovement(s, base({ type: "OUT", productId: p.id, fromLocationId: loc("MRK"), serialNumbers: ["FG100FTK23001842"], note: "Sahaya gönderildi" }), ctxFor(s));
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const back = applyMovement(out.value.snapshot, base({ productId: p.id, toLocationId: loc("D1"), serialNumbers: ["FG100FTK23001842"], note: "Sahadan iade" }), ctxFor(s));
    expect(back.ok).toBe(true);
    if (back.ok) {
      const items = back.value.snapshot.serials.filter((x) => x.serialNumber === "FG100FTK23001842");
      expect(items).toHaveLength(1);
      expect(items[0]!.locationId).toBe(loc("D1"));
    }
  });

  it("seri numaralı üründe sayım düzeltmesi reddedilir", () => {
    const { s, loc, product } = setup();
    const r = applyMovement(s, base({ type: "ADJUST", productId: product("STK-AG-0001").id, fromLocationId: loc("D1"), serialNumbers: ["FG100FTK23002217"], note: "Sayım" }), ctxFor(s));
    expect(r.ok).toBe(false);
  });

  it("seri metnini satır/virgül ile ayırır", () => {
    expect(parseSerialText(" ab1 \n,cd2;; ef3\n")).toEqual(["AB1", "CD2", "EF3"]);
  });
});

describe("katalog", () => {
  it("SKU benzersizdir ve yalnızca yönetici kart yönetir", () => {
    const { s } = setup();
    const input = {
      sku: "stk-ag-0001", name: "Deneme", brand: "", model: "", category: "network" as const, unit: "adet" as const,
      criticalThreshold: null, unitCost: null, isSerialized: false, description: "", active: true,
    };
    expect(saveProduct(s, input, ctxFor(s, "admin"))).toEqual({ ok: false, error: "Bu SKU zaten kullanılıyor: STK-AG-0001" });
    expect(saveProduct(s, { ...input, sku: "STK-AG-0100" }, ctxFor(s, "warehouse")).ok).toBe(false);
    expect(saveProduct(s, { ...input, sku: "STK-AG-0100" }, ctxFor(s, "admin")).ok).toBe(true);
  });

  it("hareketi olan ürünün takip modeli değişmez", () => {
    const { s, product } = setup();
    const p = product("STK-AG-0008");
    const r = saveProduct(s, { ...p, brand: p.brand ?? "", model: p.model ?? "", description: "", isSerialized: true }, ctxFor(s, "admin"));
    expect(r.ok).toBe(false);
  });

  it("SKU önerisi kategori önekinde bir sonraki numarayı verir", () => {
    expect(suggestSku("AG", ["STK-AG-0009", "STK-AG-0011", "STK-SV-0040"])).toBe("STK-AG-0012");
  });
});

describe("durum ve CSV", () => {
  it("kritik eşik toplam üzerinden değerlendirilir", () => {
    expect(stockStatus({ criticalThreshold: 4 }, 0)).toBe("out");
    expect(stockStatus({ criticalThreshold: 4 }, 4)).toBe("critical");
    expect(stockStatus({ criticalThreshold: 4 }, 5)).toBe("ok");
    // Uyarı kapalı: yalnızca Tükendi çalışır, Kritik Stok üretilmez
    expect(stockStatus({ criticalThreshold: null }, 0)).toBe("out");
    expect(stockStatus({ criticalThreshold: null }, 1)).toBe("ok");
  });

  it("CSV BOM, noktalı virgül ve kaçış kullanır", () => {
    const csv = toCsv(["A", "B"], [["x;y", 1.5], ['"q"', null]]);
    expect(csv).toBe('﻿A;B\r\n"x;y";1,5\r\n"""q""";');
  });
});
