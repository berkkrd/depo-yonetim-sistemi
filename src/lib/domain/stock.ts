import type { Product, Snapshot } from "./types";

/** productId → (locationId → adet). Seri numaralı ürünlerde stoktaki seri kayıtlarından sayılır. */
export type StockIndex = Map<string, Map<string, number>>;

export function buildStockIndex(snapshot: Pick<Snapshot, "products" | "stock" | "serials">): StockIndex {
  const index: StockIndex = new Map();
  const serialized = new Set(snapshot.products.filter((p) => p.isSerialized).map((p) => p.id));
  const add = (productId: string, locationId: string, qty: number) => {
    let byLocation = index.get(productId);
    if (!byLocation) {
      byLocation = new Map();
      index.set(productId, byLocation);
    }
    byLocation.set(locationId, (byLocation.get(locationId) ?? 0) + qty);
  };

  for (const level of snapshot.stock) {
    if (!serialized.has(level.productId)) add(level.productId, level.locationId, level.quantity);
  }
  for (const item of snapshot.serials) {
    if (item.status === "in_stock" && item.locationId) add(item.productId, item.locationId, 1);
  }
  return index;
}

export function quantityAt(index: StockIndex, productId: string, locationId: string): number {
  return index.get(productId)?.get(locationId) ?? 0;
}

export function totalQuantity(index: StockIndex, productId: string): number {
  let total = 0;
  for (const qty of index.get(productId)?.values() ?? []) total += qty;
  return total;
}

export type StockStatus = "ok" | "critical" | "out";

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = {
  ok: "Normal",
  critical: "Kritik Stok",
  out: "Tükendi",
};

/** Karar Q4: ürün başına tek eşik, tüm lokasyonların toplamı üzerinden. */
/** Toplam 0 → Tükendi; eşik tanımlıysa toplam ≤ eşik → Kritik Stok. Eşik null ise kritik uyarısı üretilmez. */
export function stockStatus(product: Pick<Product, "criticalThreshold">, total: number): StockStatus {
  if (total <= 0) return "out";
  if (product.criticalThreshold !== null && total <= product.criticalThreshold) return "critical";
  return "ok";
}

/** Kategori öneki ile bir sonraki boş SKU: STK-AG-0012 */
export function suggestSku(prefix: string, existingSkus: Iterable<string>): string {
  const head = `STK-${prefix}-`;
  let max = 0;
  for (const sku of existingSkus) {
    if (!sku.startsWith(head)) continue;
    const n = Number.parseInt(sku.slice(head.length), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${head}${String(max + 1).padStart(4, "0")}`;
}

/** Ürünün stoğu (> 0) olan lokasyonlar, verilen lokasyon sırasıyla. */
export function stockedLocationIds(index: StockIndex, productId: string, locationIds: readonly string[]): string[] {
  return locationIds.filter((id) => quantityAt(index, productId, id) > 0);
}

export type SourceSuggestion =
  | { kind: "auto"; locationId: string }
  | { kind: "choose"; locationIds: string[] }
  | { kind: "none" };

/**
 * Transfer/çıkışta kaynak lokasyon önerisi: stok tek lokasyondaysa o lokasyon otomatik seçilir,
 * birden fazlaysa kullanıcı seçer, hiçbirinde yoksa işlem yapılamaz.
 */
export function suggestSourceLocation(index: StockIndex, productId: string, locationIds: readonly string[]): SourceSuggestion {
  const stocked = stockedLocationIds(index, productId, locationIds);
  if (stocked.length === 0) return { kind: "none" };
  if (stocked.length === 1) return { kind: "auto", locationId: stocked[0]! };
  return { kind: "choose", locationIds: stocked };
}
