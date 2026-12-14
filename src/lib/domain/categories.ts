import { CATEGORY_PREFIX_PATTERN, canManageCatalog, customCategoryKey } from "./constants";
import { activityEvent } from "./activity";
import {
  CategoryInputSchema,
  firstZodError,
  type ActivityEvent,
  type Category,
  type CategoryInput,
  type Result,
  type Snapshot,
} from "./types";
import type { MovementContext } from "./movements";

/** Kategoriler görüntüleme sırasıyla (varsayılanlar önce, eklenenler eklenme sırasıyla). */
export function sortedCategories(categories: readonly Category[]): Category[] {
  return [...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, "tr"));
}

/** Kategori adı; bilinmeyen anahtar (bozuk/eski veri) olduğu gibi gösterilir. */
export function categoryLabel(categories: readonly Category[], key: string): string {
  return categories.find((c) => c.key === key)?.label ?? key;
}

const TR_MAP: Record<string, string> = { Ç: "C", Ğ: "G", İ: "I", I: "I", Ö: "O", Ş: "S", Ü: "U" };

/** Kategori adını SKU önekine uygun harflere çevirir: "Güvenlik Sistemleri" → ["GUVENLIK", "SISTEMLERI"]. */
function prefixWords(label: string): string[] {
  const upper = label
    .toLocaleUpperCase("tr-TR")
    .replace(/[ÇĞİIÖŞÜ]/g, (c) => TR_MAP[c] ?? c)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  return upper.split(/[^A-Z]+/).filter(Boolean);
}

/**
 * Kategori adından kullanılmayan bir SKU öneki önerir (2-4 harf).
 * Çok kelimede baş harfler (Güvenlik Sistemleri → GS), tek kelimede ilk harfler (Kamera → KA).
 * Çakışmada daha uzun/farklı kombinasyonlar denenir. Ad harf içermiyorsa null.
 */
export function suggestCategoryPrefix(label: string, taken: Iterable<string>): string | null {
  const used = new Set([...taken].map((p) => p.toUpperCase()));
  const words = prefixWords(label);
  const letters = words.join("");
  if (letters.length === 0) return null;
  const candidates: string[] = [];
  const initials = words.map((w) => w[0]!).join("").slice(0, 4);
  if (initials.length >= 2) candidates.push(initials);
  // İlk kelimenin baş harfleri + sonraki kelimelerin ikinci harfi gibi varyasyonlar
  if (words.length >= 2) {
    candidates.push(words[0]!.slice(0, 2) + words[1]![0]!, words[0]![0]! + words[1]!.slice(0, 2), words[0]!.slice(0, 2) + words[1]!.slice(0, 2));
  }
  candidates.push(letters.slice(0, 2), letters.slice(0, 3), letters.slice(0, 4));
  // Son çare: ilk harf + kelimedeki diğer harfler, ardından ilk harf + A-Z
  for (const c of letters.slice(1)) candidates.push(letters[0]! + c);
  for (let i = 65; i <= 90; i++) candidates.push(letters[0]! + String.fromCharCode(i));
  for (let i = 65; i <= 90; i++) for (let j = 65; j <= 90; j++) candidates.push(letters[0]! + String.fromCharCode(i) + String.fromCharCode(j));
  return candidates.find((c) => CATEGORY_PREFIX_PATTERN.test(c) && !used.has(c)) ?? null;
}

/**
 * Yeni kategori doğrulaması — yalnızca Yönetici. Ad (büyük/küçük harf duyarsız) ve SKU öneki benzersizdir;
 * önek boşsa addan önerilir. Supabase karşılığı: create_category().
 */
export function validateCategory(
  snapshot: Snapshot,
  raw: CategoryInput,
  actorId: string,
): Result<{ label: string; skuPrefix: string; key: string }> {
  const actor = snapshot.personnel.find((p) => p.id === actorId);
  if (!actor?.active || actor.deletedAt || !canManageCatalog(actor.role)) {
    return { ok: false, error: "Kategori ekleme yalnızca Yönetici rolündedir." };
  }
  const parsed = CategoryInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstZodError(parsed.error) };
  const { label } = parsed.data;
  const nameKey = label.toLocaleLowerCase("tr-TR");
  if (snapshot.categories.some((c) => c.label.toLocaleLowerCase("tr-TR") === nameKey)) {
    return { ok: false, error: `Bu adla bir kategori zaten var: ${label}` };
  }
  const prefixes = snapshot.categories.map((c) => c.skuPrefix);
  const skuPrefix = parsed.data.skuPrefix ?? suggestCategoryPrefix(label, prefixes);
  if (!skuPrefix) return { ok: false, error: "Kategori adından SKU öneki üretilemedi; öneki elle girin (2-4 büyük harf)." };
  if (prefixes.includes(skuPrefix)) {
    const owner = snapshot.categories.find((c) => c.skuPrefix === skuPrefix)!;
    return { ok: false, error: `Bu SKU öneki zaten "${owner.label}" kategorisinde kullanılıyor: ${skuPrefix}` };
  }
  const key = customCategoryKey(skuPrefix);
  if (snapshot.categories.some((c) => c.key === key)) return { ok: false, error: `Bu SKU öneki kullanılamaz: ${skuPrefix}` };
  return { ok: true, value: { label, skuPrefix, key } };
}

export function createCategory(
  snapshot: Snapshot,
  raw: CategoryInput,
  ctx: MovementContext,
): Result<{ snapshot: Snapshot; category: Category; events: ActivityEvent[] }> {
  const v = validateCategory(snapshot, raw, ctx.actorId);
  if (!v.ok) return v;
  const actor = snapshot.personnel.find((p) => p.id === ctx.actorId)!;
  const category: Category = {
    key: v.value.key,
    label: v.value.label,
    skuPrefix: v.value.skuPrefix,
    sortOrder: Math.max(0, ...snapshot.categories.map((c) => c.sortOrder)) + 1,
    isSystem: false,
    createdAt: ctx.now,
  };
  const events = [activityEvent(ctx, "CATEGORY_CREATED", actor, { id: category.key, label: category.label }, `SKU öneki: ${category.skuPrefix}`)];
  return { ok: true, value: { snapshot: { ...snapshot, categories: [...snapshot.categories, category] }, category, events } };
}
