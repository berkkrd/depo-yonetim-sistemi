import { OPENING_STOCK_NOTE, canManageCatalog } from "./constants";
import { applyMovement, normalizeSerials, type MovementContext } from "./movements";
import {
  ProductInputSchema,
  firstZodError,
  type Movement,
  type MovementInput,
  type ParsedProductInput,
  type Product,
  type ProductInput,
  type Result,
  type Snapshot,
} from "./types";

/** Doğrulanmış açılış stoğu: hedef lokasyon + miktar (seri takipte seri sayısı) + seri numaraları. */
export interface OpeningStock {
  locationId: string;
  quantity: number;
  serialNumbers: string[];
  reference: string | null;
}

/** Ürün kartı doğrulaması — her iki veri kaynağı da yazmadan önce çağırır. */
export function validateProduct(
  snapshot: Snapshot,
  raw: ProductInput,
  actorId: string,
): Result<{ input: ParsedProductInput; existing: Product | null; opening: OpeningStock | null }> {
  const actor = snapshot.personnel.find((p) => p.id === actorId);
  if (!actor?.active || actor.deletedAt || !canManageCatalog(actor.role)) {
    return { ok: false, error: "Ürün kartı yönetimi yalnızca Yönetici rolündedir." };
  }
  const parsed = ProductInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstZodError(parsed.error) };
  const input = parsed.data;

  const existing = input.id ? (snapshot.products.find((p) => p.id === input.id) ?? null) : null;
  if (input.id && !existing) return { ok: false, error: "Ürün bulunamadı." };
  if (!snapshot.categories.some((c) => c.key === input.category)) return { ok: false, error: "Kategori bulunamadı." };

  if (snapshot.products.some((p) => p.sku === input.sku && p.id !== input.id)) {
    return { ok: false, error: `Bu SKU zaten kullanılıyor: ${input.sku}` };
  }
  if (
    existing &&
    (existing.isSerialized !== input.isSerialized || existing.unit !== input.unit) &&
    snapshot.movements.some((m) => m.productId === existing.id)
  ) {
    return { ok: false, error: "Hareketi olan ürünün takip modeli veya birimi değiştirilemez." };
  }

  let opening: OpeningStock | null = null;
  if (input.opening) {
    if (existing) return { ok: false, error: "Açılış stoğu yalnızca yeni ürün kartında girilir; mevcut ürüne Stok Girişi yapın." };
    if (!input.active) return { ok: false, error: "Pasif ürüne açılış stoğu girilemez." };
    if (!snapshot.locations.some((l) => l.id === input.opening!.locationId)) return { ok: false, error: "Açılış stoğu için geçerli bir hedef lokasyon seçin." };
    const serialNumbers = input.isSerialized ? normalizeSerials(input.opening.serialNumbers) : [];
    if (input.isSerialized) {
      if (serialNumbers.length === 0) return { ok: false, error: "Açılış stoğu için en az bir seri numarası girin veya bölümü boş bırakın." };
      const duplicate = serialNumbers.find((s, i) => serialNumbers.indexOf(s) !== i);
      if (duplicate) return { ok: false, error: `Seri numarası listede birden fazla kez geçiyor: ${duplicate}` };
    } else if (input.opening.quantity < 1) {
      return { ok: false, error: "Açılış miktarı en az 1 olmalı veya bölümü boş bırakın." };
    }
    opening = {
      locationId: input.opening.locationId,
      quantity: input.isSerialized ? serialNumbers.length : input.opening.quantity,
      serialNumbers,
      reference: input.opening.reference,
    };
  }
  return { ok: true, value: { input, existing, opening } };
}

/** Açılış stoğunun Stok Girişi (IN) hareket girdisi. */
export function openingMovementInput(productId: string, opening: OpeningStock): MovementInput {
  return {
    type: "IN",
    productId,
    quantity: opening.quantity,
    fromLocationId: null,
    toLocationId: opening.locationId,
    serialNumbers: opening.serialNumbers,
    reference: opening.reference ?? "",
    note: OPENING_STOCK_NOTE,
  };
}

/**
 * Ürün kartını kaydeder. Yeni kartta açılış stoğu girildiyse kart + IN hareketi birlikte yazılır;
 * hareket reddedilirse (ör. seri no başka üründe kayıtlı) kart da oluşturulmaz.
 * Supabase karşılığı: yeni kart create_product(), düzenleme products tablosu (Yönetici RLS).
 */
export function saveProduct(
  snapshot: Snapshot,
  raw: ProductInput,
  ctx: MovementContext,
): Result<{ snapshot: Snapshot; product: Product; movement: Movement | null }> {
  const v = validateProduct(snapshot, raw, ctx.actorId);
  if (!v.ok) return v;
  const { input, existing, opening } = v.value;
  const product: Product = {
    id: existing?.id ?? ctx.newId(),
    sku: input.sku,
    name: input.name,
    brand: input.brand,
    model: input.model,
    category: input.category,
    unit: input.unit,
    criticalThreshold: input.criticalThreshold,
    unitCost: input.unitCost,
    isSerialized: input.isSerialized,
    description: input.description,
    active: input.active,
    createdAt: existing?.createdAt ?? ctx.now,
    updatedAt: ctx.now,
  };
  const products = existing
    ? snapshot.products.map((p) => (p.id === product.id ? product : p))
    : [...snapshot.products, product];
  const next: Snapshot = { ...snapshot, products };
  if (!opening) return { ok: true, value: { snapshot: next, product, movement: null } };

  const moved = applyMovement(next, openingMovementInput(product.id, opening), ctx);
  if (!moved.ok) return { ok: false, error: `Açılış stoğu kaydedilemedi: ${moved.error}` };
  return { ok: true, value: { snapshot: moved.value.snapshot, product, movement: moved.value.movement } };
}
