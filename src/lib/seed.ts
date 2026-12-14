import { newUuid } from "./uuid";
import { applyMovement } from "./domain/movements";
import { withDefaultCategories, type Location, type Personnel, type Product, type Snapshot } from "./domain/types";
import {
  SEED_LOCATIONS,
  SEED_OPENING_NOTE,
  SEED_OPENING_REFERENCE,
  SEED_PERSONNEL,
  SEED_PRODUCTS,
} from "./seed-data";

export type SeedMode = "catalog-with-stock" | "empty";

/**
 * Başlangıç snapshot'ı.
 * - "catalog-with-stock": katalog + açılış stoğu (her açılış bir IN hareketi olarak kaydedilir).
 * - "empty": yalnızca lokasyonlar ve rol kayıtları — gerçek açılış sayımı için temiz başlangıç.
 */
export function buildSeedSnapshot(mode: SeedMode, newId: () => string = newUuid): Snapshot {
  const now = new Date().toISOString();

  const locations: Location[] = SEED_LOCATIONS.map((l) => ({
    id: newId(),
    code: l.code,
    name: l.name,
    shortName: l.shortName,
    description: l.description,
    sortOrder: l.sortOrder,
  }));
  // Başlangıç rol kayıtlarının giriş hesabı yoktur: ilk kurulumda Yönetici kaydı sahiplenilir,
  // diğerlerine Personel ekranından kullanıcı adı ve şifre verilir.
  const personnel: Personnel[] = SEED_PERSONNEL.map((p) => ({
    id: newId(),
    fullName: p.fullName,
    title: p.title,
    email: null,
    username: null,
    role: p.role,
    active: true,
    hasLogin: false,
    deletedAt: null,
    createdAt: now,
  }));

  const admin = personnel.find((p) => p.role === "admin");
  if (!admin) throw new Error("Seed: yönetici hesabı yok");
  return withSeedCatalog({ locations, categories: withDefaultCategories([]), personnel, products: [], stock: [], serials: [], movements: [], counts: [] }, mode, admin.id, now, newId);
}

/**
 * Yerel Mod sıfırlaması: lokasyonlar, kategoriler (sonradan eklenenler dahil) ve kullanıcı hesapları korunur;
 * katalog, stok, hareket ve sayım kayıtları silinir. "catalog-with-stock" örnek kataloğu ve açılış
 * stoğunu işlemi yapan Yönetici adına yeniden yükler. Eksik başlangıç lokasyonu varsa geri eklenir.
 */
export function resetSnapshot(current: Snapshot, mode: SeedMode, actorId: string, newId: () => string = newUuid): Snapshot {
  const now = new Date().toISOString();
  const locations = [...current.locations];
  for (const l of SEED_LOCATIONS) {
    if (locations.some((x) => x.code === l.code)) continue;
    locations.push({ id: newId(), code: l.code, name: l.name, shortName: l.shortName, description: l.description, sortOrder: l.sortOrder });
  }
  const base: Snapshot = { locations, categories: withDefaultCategories(current.categories), personnel: current.personnel, products: [], stock: [], serials: [], movements: [], counts: [] };
  return withSeedCatalog(base, mode, actorId, now, newId);
}

function withSeedCatalog(base: Snapshot, mode: SeedMode, actorId: string, now: string, newId: () => string): Snapshot {
  let snapshot = base;
  if (mode === "empty") return snapshot;

  const products: Product[] = SEED_PRODUCTS.map((p) => ({
    id: newId(),
    sku: p.sku,
    name: p.name,
    brand: p.brand,
    model: p.model,
    category: p.category,
    unit: p.unit,
    criticalThreshold: p.criticalThreshold,
    unitCost: p.unitCost,
    isSerialized: p.serials !== undefined,
    description: p.description ?? null,
    active: true,
    createdAt: now,
    updatedAt: now,
  }));
  snapshot = { ...snapshot, products };

  const locationByCode = new Map(snapshot.locations.map((l) => [l.code, l.id]));

  SEED_PRODUCTS.forEach((seed, i) => {
    const product = products[i]!;
    const entries = Object.entries(seed.serials ?? seed.stock ?? {}) as [string, number | string[]][];
    for (const [code, value] of entries) {
      const serialNumbers = Array.isArray(value) ? value : [];
      const quantity = Array.isArray(value) ? 0 : value;
      if (serialNumbers.length === 0 && quantity === 0) continue;
      const result = applyMovement(
        snapshot,
        {
          type: "IN",
          productId: product.id,
          quantity,
          fromLocationId: null,
          toLocationId: locationByCode.get(code) ?? "",
          serialNumbers,
          reference: SEED_OPENING_REFERENCE,
          note: SEED_OPENING_NOTE,
        },
        { actorId, now, newId },
      );
      if (!result.ok) throw new Error(`Seed hatası (${seed.sku}): ${result.error}`);
      snapshot = result.value.snapshot;
    }
  });
  return snapshot;
}
