import { sortedCategories } from "./categories";
import { quantityAt, stockStatus, totalQuantity, type StockIndex } from "./stock";
import type { Location, Snapshot } from "./types";

/**
 * Genel Bakış operasyon metrikleri (parasal değer içermez).
 * Kritik/Tükendi durumu karar Q4 gereği tüm lokasyonların toplamından hesaplanır;
 * depo kartında bir kalem, o depoyu ilgilendiriyorsa sayılır (aşağıya bakın).
 */
export interface LocationOps {
  location: Location;
  /** Bu depoda stoğu olan aktif kalem sayısı. */
  items: number;
  /** Bu depodaki sayılabilir stok birimi (adet/kutu/makara; cihazlar adet). */
  units: number;
  /** Metre ile izlenen kalemlerin toplam uzunluğu — adetle toplanmaz, ayrı gösterilir. */
  meters: number;
  /** Bu depodaki seri numaralı cihaz sayısı. */
  devices: number;
  /** Bu depoda stoğu olan ve toplamı kritik eşikte/altında olan kalemler. */
  critical: number;
  /** Toplam stoğu bitmiş ve geçmişte bu depoda hareket görmüş kalemler. */
  out: number;
  /** En son bu depoya giren/çıkan hareketin zamanı. */
  lastMovementAt: string | null;
}

export function locationOps(snapshot: Snapshot, index: StockIndex, locations: Location[]): LocationOps[] {
  const touched = new Map<string, Set<string>>(); // locationId → productId
  const lastMove = new Map<string, string>();
  for (const m of snapshot.movements) {
    for (const loc of [m.fromLocationId, m.toLocationId]) {
      if (!loc) continue;
      if (!touched.has(loc)) touched.set(loc, new Set());
      touched.get(loc)!.add(m.productId);
      // movements en yeni başta: ilk görülen en yenisidir
      if (!lastMove.has(loc)) lastMove.set(loc, m.createdAt);
    }
  }
  const active = snapshot.products.filter((p) => p.active);
  const totals = new Map(active.map((p) => [p.id, totalQuantity(index, p.id)]));

  return locations.map((location) => {
    const ops: LocationOps = { location, items: 0, units: 0, meters: 0, devices: 0, critical: 0, out: 0, lastMovementAt: lastMove.get(location.id) ?? null };
    for (const p of active) {
      const q = quantityAt(index, p.id, location.id);
      const status = stockStatus(p, totals.get(p.id)!);
      if (q > 0) {
        ops.items++;
        if (p.unit === "metre") ops.meters += q;
        else ops.units += q;
        if (p.isSerialized) ops.devices += q;
        if (status === "critical") ops.critical++;
      } else if (status === "out" && touched.get(location.id)?.has(p.id)) {
        ops.out++;
      }
    }
    return ops;
  });
}

export interface CategoryOps {
  /** Kategori anahtarı. */
  category: string;
  label: string;
  /** Katalogdaki aktif kalem sayısı. */
  items: number;
  /** Stoğu olan aktif kalem sayısı. */
  stocked: number;
  /** Tüm lokasyonlardaki sayılabilir stok birimi (adet/kutu/makara). */
  units: number;
  /** Metre ile izlenen kalemlerin toplam uzunluğu (ayrı gösterilir). */
  meters: number;
}

/**
 * Tüm kategoriler (sonradan eklenenler dahil), katalog sırasıyla; kalemi olmayan kategori 0 ile listelenir.
 * Kategori listesinde olmayan anahtarlı ürün (bozuk veri) kendi satırında sona eklenir.
 */
export function categoryOps(snapshot: Snapshot, index: StockIndex): CategoryOps[] {
  const map = new Map<string, CategoryOps>(
    sortedCategories(snapshot.categories).map((c) => [c.key, { category: c.key, label: c.label, items: 0, stocked: 0, units: 0, meters: 0 }]),
  );
  for (const p of snapshot.products) {
    if (!p.active) continue;
    let row = map.get(p.category);
    if (!row) map.set(p.category, (row = { category: p.category, label: p.category, items: 0, stocked: 0, units: 0, meters: 0 }));
    const total = totalQuantity(index, p.id);
    row.items++;
    if (p.unit === "metre") row.meters += total;
    else row.units += total;
    if (total > 0) row.stocked++;
  }
  return [...map.values()];
}

/** Katalog kapsamı: aktif/pasif kalem sayısı ve aktif oranı (%). */
export function catalogCoverage(snapshot: Snapshot): { active: number; inactive: number; activePercent: number } {
  const active = snapshot.products.filter((p) => p.active).length;
  const inactive = snapshot.products.length - active;
  return { active, inactive, activePercent: snapshot.products.length === 0 ? 0 : Math.round((active / snapshot.products.length) * 100) };
}
