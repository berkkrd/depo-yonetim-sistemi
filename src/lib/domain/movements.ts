import { canMoveStock } from "./constants";
import {
  MovementInputSchema,
  firstZodError,
  type Movement,
  type MovementInput,
  type Result,
  type SerialItem,
  type Snapshot,
  type StockLevel,
} from "./types";

export interface MovementContext {
  actorId: string;
  now: string;
  newId: () => string;
}

/** Seri numaralarını normalize eder: kırpar, büyük harfe çevirir, boşları atar. */
export function normalizeSerials(raw: string[]): string[] {
  return raw.map((s) => s.trim().toUpperCase()).filter((s) => s !== "");
}

/** Metin kutusundan seri listesi: satır, virgül veya noktalı virgül ile ayrılmış. */
export function parseSerialText(text: string): string[] {
  return normalizeSerials(text.split(/[\n,;]+/));
}

/**
 * Tek stok kapısı (TS). Supabase'deki apply_stock_movement ile aynı kuralları uygular.
 * Saf fonksiyondur: yeni bir snapshot döndürür, girdiyi değiştirmez.
 */
export function applyMovement(
  snapshot: Snapshot,
  rawInput: MovementInput,
  ctx: MovementContext,
): Result<{ snapshot: Snapshot; movement: Movement }> {
  const parsed = MovementInputSchema.safeParse(rawInput);
  if (!parsed.success) return fail(firstZodError(parsed.error));
  const input = parsed.data;
  const { type, fromLocationId: from, toLocationId: to } = input;

  const actor = snapshot.personnel.find((p) => p.id === ctx.actorId);
  if (!actor || !actor.active) return fail("İşlemi yapan personel bulunamadı veya pasif.");
  if (!canMoveStock(actor.role)) return fail("Görüntüleyici rolü stok işlemi yapamaz.");

  const product = snapshot.products.find((p) => p.id === input.productId);
  if (!product) return fail("Ürün bulunamadı.");
  if (!product.active && (type === "IN" || type === "TRANSFER")) {
    return fail("Pasif ürüne giriş veya transfer yapılamaz.");
  }

  const locationIds = new Set(snapshot.locations.map((l) => l.id));
  if ((from && !locationIds.has(from)) || (to && !locationIds.has(to))) return fail("Lokasyon bulunamadı.");

  if (type === "IN" && (!to || from)) return fail("Stok girişi için yalnızca hedef lokasyon seçilmelidir.");
  if (type === "OUT" && (!from || to)) return fail("Stok çıkışı için yalnızca kaynak lokasyon seçilmelidir.");
  if (type === "TRANSFER" && (!from || !to)) return fail("Transfer için kaynak ve hedef lokasyon seçilmelidir.");
  if (type === "TRANSFER" && from === to) return fail("Kaynak ve hedef lokasyon aynı olamaz.");
  if (type === "ADJUST" && (from === null) === (to === null)) return fail("Sayım düzeltmesi tek bir lokasyona uygulanır.");
  if ((type === "OUT" || type === "ADJUST") && (input.note ?? "").length < 3) {
    return fail("Bu işlem için açıklama zorunludur.");
  }

  let quantity: number;
  let serialNumbers: string[] = [];
  let stock = snapshot.stock;
  let serials = snapshot.serials;

  if (product.isSerialized) {
    if (type === "ADJUST") {
      return fail("Seri numaralı ürünler sayım düzeltmesiyle değil, seri bazında giriş/çıkış ile düzeltilir.");
    }
    const normalized = normalizeSerials(input.serialNumbers);
    serialNumbers = [...new Set(normalized)];
    if (serialNumbers.length === 0) return fail("En az bir seri numarası girilmelidir.");
    if (serialNumbers.length !== normalized.length) return fail("Seri numaraları tekrarlanamaz.");
    quantity = serialNumbers.length;

    const byNumber = new Map(
      snapshot.serials.filter((s) => s.productId === product.id).map((s) => [s.serialNumber, s]),
    );
    const updated = new Map<string, SerialItem>();
    for (const serialNumber of serialNumbers) {
      const existing = byNumber.get(serialNumber);
      if (type === "IN") {
        if (existing?.status === "in_stock") return fail(`Seri numarası zaten stokta: ${serialNumber}`);
        updated.set(serialNumber, {
          id: existing?.id ?? ctx.newId(),
          productId: product.id,
          serialNumber,
          locationId: to,
          status: "in_stock",
          updatedAt: ctx.now,
        });
      } else {
        if (!existing || existing.status !== "in_stock" || existing.locationId !== from) {
          return fail(`Seri numarası kaynak lokasyonda stokta değil: ${serialNumber}`);
        }
        updated.set(
          serialNumber,
          type === "OUT"
            ? { ...existing, status: "issued", locationId: null, updatedAt: ctx.now }
            : { ...existing, locationId: to, updatedAt: ctx.now },
        );
      }
    }
    const untouched = snapshot.serials.filter(
      (s) => !(s.productId === product.id && updated.has(s.serialNumber)),
    );
    serials = [...untouched, ...updated.values()];
  } else {
    if (input.serialNumbers.some((s) => s.trim() !== "")) return fail("Adet bazlı üründe seri numarası girilmez.");
    quantity = input.quantity;
    if (quantity <= 0) return fail("Miktar sıfırdan büyük olmalıdır.");

    const levels = new Map(
      snapshot.stock.filter((l) => l.productId === product.id).map((l) => [l.locationId, l.quantity]),
    );
    if (from) {
      const available = levels.get(from) ?? 0;
      if (available < quantity) {
        return fail(`Yetersiz stok: kaynakta ${available} var, ${quantity} istendi.`);
      }
      levels.set(from, available - quantity);
    }
    if (to) levels.set(to, (levels.get(to) ?? 0) + quantity);

    const others = snapshot.stock.filter((l) => l.productId !== product.id);
    const mine: StockLevel[] = [...levels].map(([locationId, q]) => ({
      productId: product.id,
      locationId,
      quantity: q,
    }));
    stock = [...others, ...mine];
  }

  const movement: Movement = {
    id: ctx.newId(),
    createdAt: ctx.now,
    type,
    productId: product.id,
    quantity,
    fromLocationId: from,
    toLocationId: to,
    serialNumbers,
    personnelId: actor.id,
    personnelName: actor.fullName,
    reference: input.reference,
    note: input.note,
  };

  return {
    ok: true,
    value: {
      movement,
      snapshot: { ...snapshot, stock, serials, movements: [movement, ...snapshot.movements] },
    },
  };
}

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}
