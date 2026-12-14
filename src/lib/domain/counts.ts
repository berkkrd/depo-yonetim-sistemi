import { canApproveGeneralCount, canMoveStock } from "./constants";
import { applyMovement, type MovementContext } from "./movements";
import {
  CountConfirmInputSchema,
  GeneralCountInputSchema,
  firstZodError,
  type CountConfirmInput,
  type CountRecord,
  type GeneralCountInput,
  type MovementInput,
  type Result,
  type Snapshot,
} from "./types";

/**
 * Sayım onayı (TS). Supabase'deki confirm_stock_count / confirm_general_count ile aynı kuralları uygular.
 * Saf fonksiyonlardır; hepsi ya da hiçbiri — bir düzeltme reddedilirse sayım kaydı oluşmaz.
 */

/** Tek depo sayımı: farkları ADJUST olarak yazar ve o deponun sayacını sıfırlar. */
export function confirmCount(
  snapshot: Snapshot,
  raw: CountConfirmInput,
  ctx: MovementContext,
): Result<{ snapshot: Snapshot; record: CountRecord }> {
  const actor = snapshot.personnel.find((p) => p.id === ctx.actorId);
  if (!actor?.active || !canMoveStock(actor.role)) {
    return { ok: false, error: "Sayım onayı yalnızca Yönetici ve Depo Sorumlusu rollerindedir." };
  }
  const parsed = CountConfirmInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstZodError(parsed.error) };
  const input = parsed.data;
  if (!snapshot.locations.some((l) => l.id === input.locationId)) return { ok: false, error: "Lokasyon bulunamadı." };
  if (input.countedLines === 0) return { ok: false, error: "Sayımı onaylamak için en az bir kalemin fiili adedini girin." };

  let next = snapshot;
  // Ham girdiler stok kapısına verilir; applyMovement kendi şemasıyla yeniden doğrular.
  for (const adj of raw.adjustments) {
    const onLocation = adj.fromLocationId === input.locationId || adj.toLocationId === input.locationId;
    if (adj.type !== "ADJUST" || !onLocation) {
      return { ok: false, error: "Sayım yalnızca seçili lokasyona ait Sayım Düzeltmesi içerebilir." };
    }
    const r = applyMovement(next, adj, ctx);
    if (!r.ok) return r;
    next = r.value.snapshot;
  }

  const record: CountRecord = {
    id: ctx.newId(),
    createdAt: ctx.now,
    locationId: input.locationId,
    kind: "location",
    personnelId: actor.id,
    personnelName: actor.fullName,
    countedLines: input.countedLines,
    adjustedLines: input.adjustments.length,
    note: input.note,
  };
  return { ok: true, value: { snapshot: { ...next, counts: [record, ...next.counts] }, record } };
}

/**
 * Genel Sayım Onayı: stok miktarlarını değiştirmez; tüm depoların kayıtlı miktarlarının
 * fiziksel sayımla doğrulandığını beyan eder ve her depo için bir sayım kaydı oluşturur.
 */
export function confirmGeneralCount(
  snapshot: Snapshot,
  raw: GeneralCountInput,
  ctx: MovementContext,
): Result<{ snapshot: Snapshot; records: CountRecord[] }> {
  const actor = snapshot.personnel.find((p) => p.id === ctx.actorId);
  if (!actor?.active || !canApproveGeneralCount(actor.role)) {
    return { ok: false, error: "Genel Sayım Onayı yalnızca Yönetici rolündedir." };
  }
  const parsed = GeneralCountInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstZodError(parsed.error) };
  const records: CountRecord[] = [...snapshot.locations]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((l) => ({
      id: ctx.newId(),
      createdAt: ctx.now,
      locationId: l.id,
      kind: "general",
      personnelId: actor.id,
      personnelName: actor.fullName,
      countedLines: 0,
      adjustedLines: 0,
      note: parsed.data.note,
    }));
  return { ok: true, value: { snapshot: { ...snapshot, counts: [...records, ...snapshot.counts] }, records } };
}

// ---------------------------------------------------------------------------
// Sayım ekranı planı: girilen değerler + "boş satırları sistemle aynı say"
// ---------------------------------------------------------------------------

/** Sayılan kutusunun değeri: boş → null, negatif olmayan tam sayı → sayı, diğerleri geçersiz. */
export function parseCountEntry(raw: string | undefined): number | null | "invalid" {
  const v = (raw ?? "").trim();
  if (v === "") return null;
  return /^\d+$/.test(v) ? Number.parseInt(v, 10) : "invalid";
}

export interface CountLine {
  productId: string;
  system: number;
  counted: number;
  /** counted − system */
  delta: number;
  /** Kullanıcı girmedi; "boş satırları sistemle aynı say" ile sistem adedi kabul edildi. */
  auto: boolean;
}

export interface CountPlan {
  /** Sayılmış kabul edilen tüm satırlar (girilen + otomatik eşitlenen). */
  lines: CountLine[];
  /** Fark çıkan satırlar — her biri bir ADJUST hareketi olur. */
  diffs: CountLine[];
  /** Sayım kaydına yazılacak sayılan kalem sayısı. */
  countedLines: number;
  /** Kullanıcının değer girdiği satır sayısı. */
  enteredLines: number;
  /** Değer girilmemiş (ve otomatik eşitlenmemiş) satır sayısı. */
  blankLines: number;
  /** Geçersiz değer girilen ürünler (negatif, ondalık, metin). */
  invalidIds: string[];
}

/**
 * Seçili lokasyondaki adet bazlı ürünler için sayım planı.
 * fillBlanks: değer girilmeyen satırlar sistem adediyle birebir aynı (fark 0) sayılır — böylece
 * yalnızca fark çıkan ürünü yazmak yeterli olur ve lokasyonun tamamı sayılmış kabul edilir.
 */
export function buildCountPlan(
  productIds: readonly string[],
  systemQuantity: (productId: string) => number,
  entries: Readonly<Record<string, string>>,
  fillBlanks: boolean,
): CountPlan {
  const lines: CountLine[] = [];
  const invalidIds: string[] = [];
  let enteredLines = 0;
  let blankLines = 0;
  for (const productId of productIds) {
    const system = systemQuantity(productId);
    const entry = parseCountEntry(entries[productId]);
    if (entry === "invalid") {
      invalidIds.push(productId);
      continue;
    }
    if (entry === null) {
      if (fillBlanks) lines.push({ productId, system, counted: system, delta: 0, auto: true });
      else blankLines++;
      continue;
    }
    enteredLines++;
    lines.push({ productId, system, counted: entry, delta: entry - system, auto: false });
  }
  const diffs = lines.filter((l) => l.delta !== 0);
  return { lines, diffs, countedLines: lines.length, enteredLines, blankLines, invalidIds };
}

/** Fark çıkan satırların Sayım Düzeltmesi (ADJUST) hareketleri. */
export function countAdjustments(plan: CountPlan, locationId: string, note: string, reference: string): MovementInput[] {
  return plan.diffs.map((d) => ({
    type: "ADJUST",
    productId: d.productId,
    quantity: Math.abs(d.delta),
    fromLocationId: d.delta < 0 ? locationId : null,
    toLocationId: d.delta > 0 ? locationId : null,
    serialNumbers: [],
    reference,
    note: `${note.trim()} (sistem ${d.system} → sayılan ${d.counted})`,
  }));
}

/** Farksız sayım kaydının açıklaması: "[Lokasyon] farksız sayıldı" (+ varsa kullanıcı notu). */
export function noDiffCountNote(locationName: string, userNote: string): string {
  const base = `${locationName} farksız sayıldı`;
  const extra = userNote.trim();
  return (extra ? `${base} — ${extra}` : base).slice(0, 300);
}

/** Her lokasyonun en son sayım kaydı (hiç sayılmamışsa listede yoktur). */
export function lastCountByLocation(snapshot: Snapshot): Map<string, CountRecord> {
  const map = new Map<string, CountRecord>();
  for (const c of snapshot.counts) {
    const prev = map.get(c.locationId);
    if (!prev || c.createdAt > prev.createdAt) map.set(c.locationId, c);
  }
  return map;
}

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });

/** İstanbul takvim günüyle geçen gün: bugün sayıldıysa 0, dün sayıldıysa 1. */
export function daysSince(iso: string, now: Date = new Date()): number {
  const a = Date.parse(dayKey.format(new Date(iso)));
  const b = Date.parse(dayKey.format(now));
  return Math.max(0, Math.round((b - a) / 86_400_000));
}
