import { describe, expect, it } from "vitest";
import { buildSeedSnapshot, resetSnapshot } from "../seed";
import { categoryLabel, createCategory, sortedCategories, suggestCategoryPrefix, validateCategory } from "./categories";
import { saveProduct } from "./catalog";
import { DEFAULT_CATEGORIES, OPENING_STOCK_NOTE } from "./constants";
import { categoryOps } from "./overview";
import { buildStockIndex, quantityAt, stockStatus, suggestSku, totalQuantity } from "./stock";
import { SnapshotSchema, type ProductInput, type Snapshot } from "./types";

let counter = 0;
const ctx = (actorId: string) => ({ actorId, now: "2026-12-04T10:00:00.000Z", newId: () => `k-${++counter}` });

function setup() {
  const s = buildSeedSnapshot("catalog-with-stock");
  const admin = s.personnel.find((p) => p.role === "admin")!.id;
  const warehouse = s.personnel.find((p) => p.role === "warehouse")!.id;
  const loc = (code: string) => s.locations.find((l) => l.code === code)!.id;
  return { s, admin, warehouse, loc };
}

const product = (over: Partial<ProductInput> = {}): ProductInput => ({
  sku: "STK-GS-0001",
  name: "IP Kamera 4MP",
  brand: "",
  model: "",
  category: "network",
  unit: "adet",
  criticalThreshold: null,
  unitCost: null,
  isSerialized: false,
  description: "",
  active: true,
  ...over,
});

describe("dinamik kategori", () => {
  it("varsayılan 7 kategori her snapshot'ta vardır; eski veri tamamlanır", () => {
    const { s } = setup();
    expect(s.categories.map((c) => c.key)).toEqual(DEFAULT_CATEGORIES.map((c) => c.key));
    const { categories: _, ...legacy } = s;
    const parsed = SnapshotSchema.parse(JSON.parse(JSON.stringify(legacy)));
    expect(parsed.categories).toHaveLength(7);
    expect(parsed.categories.every((c) => c.isSystem)).toBe(true);
  });

  it("önek addan önerilir; Türkçe karakter ve çakışma yönetilir", () => {
    expect(suggestCategoryPrefix("Güvenlik Sistemleri", [])).toBe("GS");
    expect(suggestCategoryPrefix("Kamera", [])).toBe("KA");
    expect(suggestCategoryPrefix("İklimlendirme Ünitesi", [])).toBe("IU");
    expect(suggestCategoryPrefix("Güvenlik Sistemleri", ["GS"])).toBe("GUS");
    expect(suggestCategoryPrefix("— 123 —", [])).toBeNull();
  });

  it("Yönetici kategori ekler: önek boşsa önerilir, kayıt + etkinlik logu", () => {
    const { s, admin } = setup();
    const r = createCategory(s, { label: "Güvenlik Sistemleri", skuPrefix: "" }, ctx(admin));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.category).toMatchObject({ key: "cat_gs", label: "Güvenlik Sistemleri", skuPrefix: "GS", isSystem: false, sortOrder: 8 });
    expect(r.value.events[0]).toMatchObject({ type: "CATEGORY_CREATED", targetLabel: "Güvenlik Sistemleri", detail: "SKU öneki: GS" });
    expect(sortedCategories(r.value.snapshot.categories).at(-1)!.key).toBe("cat_gs");
    expect(categoryLabel(r.value.snapshot.categories, "cat_gs")).toBe("Güvenlik Sistemleri");
    expect(suggestSku("GS", r.value.snapshot.products.map((p) => p.sku))).toBe("STK-GS-0001");
    // Genel Bakış dağılımına 0 kalemle girer
    expect(categoryOps(r.value.snapshot, buildStockIndex(r.value.snapshot)).find((c) => c.category === "cat_gs")).toMatchObject({ label: "Güvenlik Sistemleri", items: 0 });
  });

  it("ad/önek benzersiz, önek 2-4 büyük harf; yalnızca Yönetici", () => {
    const { s, admin, warehouse } = setup();
    expect(validateCategory(s, { label: "ağ ekipmanı", skuPrefix: "" }, admin).ok).toBe(false);
    const dup = validateCategory(s, { label: "Ağ Cihazları", skuPrefix: "ag" }, admin);
    expect(!dup.ok && dup.error).toContain("Ağ Ekipmanı");
    expect(validateCategory(s, { label: "Test", skuPrefix: "A" }, admin).ok).toBe(false);
    expect(validateCategory(s, { label: "Test", skuPrefix: "ABCDE" }, admin).ok).toBe(false);
    expect(validateCategory(s, { label: "Test", skuPrefix: "Ş1" }, admin).ok).toBe(false);
    expect(validateCategory(s, { label: "Güvenlik", skuPrefix: "" }, warehouse).ok).toBe(false);
  });

  it("sıfırlama eklenen kategorileri korur", () => {
    const { s, admin } = setup();
    const r = createCategory(s, { label: "Güvenlik Sistemleri", skuPrefix: "GS" }, ctx(admin));
    if (!r.ok) throw new Error(r.error);
    expect(resetSnapshot(r.value.snapshot, "empty", admin).categories.some((c) => c.key === "cat_gs")).toBe(true);
  });

  it("ürün yeni kategoriyle açılır; bilinmeyen kategori reddedilir", () => {
    const { s, admin } = setup();
    const c = createCategory(s, { label: "Güvenlik Sistemleri", skuPrefix: "GS" }, ctx(admin));
    if (!c.ok) throw new Error(c.error);
    expect(saveProduct(c.value.snapshot, product({ category: "cat_gs" }), ctx(admin)).ok).toBe(true);
    const bad = saveProduct(s, product({ category: "cat_yok" }), ctx(admin));
    expect(!bad.ok && bad.error).toBe("Kategori bulunamadı.");
  });
});

describe("ürün kartı açılış stoğu", () => {
  it("açılış girilmezse kart 0 stokla açılır, hareket yazılmaz", () => {
    const { s, admin } = setup();
    const r = saveProduct(s, product(), ctx(admin));
    expect(r.ok && r.value.movement).toBeNull();
    expect(r.ok && r.value.snapshot.movements.length).toBe(s.movements.length);
  });

  it("adet bazlı: hedef lokasyona IN hareketi", () => {
    const { s, admin, loc } = setup();
    const r = saveProduct(s, product({ opening: { locationId: loc("D1"), quantity: 12, serialNumbers: [], reference: "IRS-77" } }), ctx(admin));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.movement).toMatchObject({ type: "IN", quantity: 12, toLocationId: loc("D1"), fromLocationId: null, reference: "IRS-77", note: OPENING_STOCK_NOTE });
    expect(quantityAt(buildStockIndex(r.value.snapshot), r.value.product.id, loc("D1"))).toBe(12);
  });

  it("seri takipli: seri numaraları seçilen lokasyona stok olarak girer", () => {
    const { s, admin, loc } = setup();
    const r = saveProduct(
      s,
      product({ isSerialized: true, opening: { locationId: loc("MRK"), quantity: 0, serialNumbers: [" fg100a1 ", "FG100A2", ""] } }),
      ctx(admin),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.movement).toMatchObject({ quantity: 2, serialNumbers: ["FG100A1", "FG100A2"] });
    const serials = r.value.snapshot.serials.filter((x) => x.productId === r.value.product.id);
    expect(serials.map((x) => [x.serialNumber, x.locationId, x.status])).toEqual([
      ["FG100A1", loc("MRK"), "in_stock"],
      ["FG100A2", loc("MRK"), "in_stock"],
    ]);
    expect(totalQuantity(buildStockIndex(r.value.snapshot), r.value.product.id)).toBe(2);
  });

  it("hatalı açılışta kart da oluşmaz (hepsi ya da hiçbiri)", () => {
    const { s, admin, loc } = setup();
    const cases: ProductInput[] = [
      product({ isSerialized: true, opening: { locationId: loc("MRK"), quantity: 0, serialNumbers: [] } }),
      product({ isSerialized: true, opening: { locationId: loc("MRK"), quantity: 0, serialNumbers: ["A1", "a1"] } }),
      product({ opening: { locationId: loc("MRK"), quantity: 0, serialNumbers: [] } }),
      product({ opening: { locationId: "yok", quantity: 3, serialNumbers: [] } }),
    ];
    for (const c of cases) expect(saveProduct(s, c, ctx(admin)).ok).toBe(false);
  });

  it("mevcut karta açılış stoğu girilemez", () => {
    const { s, admin, loc } = setup();
    const p = s.products.find((x) => !x.isSerialized)!;
    const r = saveProduct(s, { ...p, brand: p.brand ?? "", model: p.model ?? "", description: p.description ?? "", opening: { locationId: loc("D2"), quantity: 1, serialNumbers: [] } }, ctx(admin));
    expect(r.ok).toBe(false);
  });
});

describe("kritik stok eşiği", () => {
  it("uyarı açıkken en az 1; 0 kabul edilmez", () => {
    const { s, admin } = setup();
    const zero = saveProduct(s, product({ criticalThreshold: 0 }), ctx(admin));
    expect(!zero.ok && zero.error).toBe("Kritik stok uyarısı açıkken eşik en az 1 olmalıdır.");
    expect(saveProduct(s, product({ criticalThreshold: 1 }), ctx(admin)).ok).toBe(true);
    expect(saveProduct(s, product({ criticalThreshold: 2.5 }), ctx(admin)).ok).toBe(false);
  });

  it("uyarı kapalı (null): stok 0'da yalnızca Tükendi, aksi hâlde Kritik üretmez", () => {
    const { s, admin, loc } = setup();
    const r = saveProduct(s, product({ criticalThreshold: null, opening: { locationId: loc("D3"), quantity: 1, serialNumbers: [] } }), ctx(admin));
    if (!r.ok) throw new Error(r.error);
    expect(r.value.product.criticalThreshold).toBeNull();
    expect(stockStatus(r.value.product, 1)).toBe("ok");
    expect(stockStatus(r.value.product, 0)).toBe("out");
  });

  it("eski verideki 0 eşiği 'uyarı kapalı' olarak okunur; seed eşikleri en az 1", () => {
    const { s } = setup();
    const legacy = JSON.parse(JSON.stringify(s)) as Snapshot;
    legacy.products[0]!.criticalThreshold = 0;
    expect(SnapshotSchema.parse(legacy).products[0]!.criticalThreshold).toBeNull();
    expect(s.products.every((p) => p.criticalThreshold !== null && p.criticalThreshold >= 1)).toBe(true);
  });
});
