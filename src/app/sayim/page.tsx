"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, CalendarClock, Check, CheckCheck, ClipboardCheck, History, Lock, Search, ShieldCheck, Tag } from "lucide-react";
import { useInventory } from "@/components/store";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Modal, PageHeader } from "@/components/ui";
import { COUNT_DUE_DAYS, COUNT_KIND_LABEL, UNIT_LABEL, canMoveStock } from "@/lib/domain/constants";
import {
  buildCountPlan,
  countAdjustments,
  daysSince,
  lastCountByLocation,
  noDiffCountNote,
  parseCountEntry,
  type CountPlan,
} from "@/lib/domain/counts";
import { quantityAt } from "@/lib/domain/stock";
import { cn, formatDateTime, formatNumber, matchesQuery, searchKey } from "@/lib/format";

/** Sayım geçmişi kartında gösterilen kayıt sayısı. */
const HISTORY_LIMIT = 5;

export default function CountPage() {
  return (
    <Suspense>
      <CountScreen />
    </Suspense>
  );
}

const signed = (n: number) => (n > 0 ? `+${formatNumber(n)}` : n < 0 ? `−${formatNumber(Math.abs(n))}` : "0");

function CountScreen() {
  const inv = useInventory();
  const toast = useToast();
  // Genel Bakış'taki "Sayım Yap" bağlantısı: /sayim?lokasyon=<id>
  const requested = useSearchParams().get("lokasyon") ?? "";
  const [locationId, setLocationId] = useState(() => (inv.locationById.has(requested) ? requested : ""));
  const [counts, setCounts] = useState<Record<string, string>>({});
  /** "Boş satırları sistem stoğuyla aynı say" — girilmeyen satırlar fark 0 kabul edilir. */
  const [fillBlanks, setFillBlanks] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [onlyStocked, setOnlyStocked] = useState(true);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canMove = canMoveStock(inv.activeUser.role);
  const location = inv.locationById.get(locationId);
  const lastCount = locationId ? lastCountByLocation(inv.snapshot).get(locationId) : undefined;

  const products = useMemo(
    () =>
      inv.snapshot.products
        .filter((p) => p.active || (locationId && quantityAt(inv.stockIndex, p.id, locationId) > 0))
        .sort((a, b) => a.sku.localeCompare(b.sku, "tr-TR", { numeric: true })),
    [inv.snapshot.products, inv.stockIndex, locationId],
  );
  const quantityProducts = useMemo(() => products.filter((p) => !p.isSerialized), [products]);
  const serializedProducts = products.filter((p) => p.isSerialized && locationId && quantityAt(inv.stockIndex, p.id, locationId) > 0);
  const productIds = useMemo(() => quantityProducts.map((p) => p.id), [quantityProducts]);
  const systemOf = (productId: string) => (locationId ? quantityAt(inv.stockIndex, productId, locationId) : 0);

  /** Kullanıcının seçimine göre plan ("boş satırlar" seçeneği açık/kapalı). */
  const plan = useMemo(
    () => buildCountPlan(productIds, (id) => quantityAt(inv.stockIndex, id, locationId), counts, fillBlanks),
    [productIds, inv.stockIndex, locationId, counts, fillBlanks],
  );
  /** Lokasyonun tamamı: boş satırlar sistemle aynı. "Farksız Sayımı Onayla" bu planı yazar. */
  const fullPlan = useMemo(
    () => buildCountPlan(productIds, (id) => quantityAt(inv.stockIndex, id, locationId), counts, true),
    [productIds, inv.stockIndex, locationId, counts],
  );
  const invalid = plan.invalidIds.length > 0;
  const noDiffAvailable = canMove && !!location && !invalid && productIds.length > 0 && fullPlan.diffs.length === 0;
  const partialBlanks = plan.enteredLines > 0 && plan.blankLines > 0;

  const visible = quantityProducts.filter((p) => {
    const entry = parseCountEntry(counts[p.id]);
    // Stoksuz ürün yalnızca 0 dışında bir değer girildiyse (veya geçersizse) listede kalır.
    const keep = quantityAt(inv.stockIndex, p.id, locationId) > 0 || (entry !== null && entry !== 0);
    return (!category || p.category === category) && (!onlyStocked || keep) && matchesQuery(searchKey(p.sku, p.name, p.brand, p.model), query);
  });

  const history = useMemo(
    () => (locationId ? inv.snapshot.counts.filter((c) => c.locationId === locationId).slice(0, HISTORY_LIMIT) : []),
    [inv.snapshot.counts, locationId],
  );

  function changeLocation(id: string) {
    if (plan.enteredLines > 0 && !window.confirm("Girilen sayım değerleri silinecek. Lokasyon değiştirilsin mi?")) return;
    setLocationId(id);
    setCounts({});
    setFillBlanks(false);
    setError(null);
  }

  function setRow(productId: string, value: string) {
    setCounts((c) => ({ ...c, [productId]: value }));
  }

  /** Tüm satırların SAYILAN kutusunu SİSTEM adediyle doldurur (girilmiş farklar da sistemle değişir). */
  function equalizeAll() {
    const overwritten = plan.lines.filter((l) => !l.auto && l.delta !== 0).length + plan.invalidIds.length;
    if (overwritten > 0 && !window.confirm(`Fark girilmiş ${overwritten} satır sistem adediyle değiştirilecek. Devam edilsin mi?`)) return;
    setCounts(Object.fromEntries(productIds.map((id) => [id, String(systemOf(id))])));
    setError(null);
  }

  /** Yalnızca boş satırları SİSTEM adediyle doldurur; girilen değerler korunur. */
  function equalizeRemaining() {
    setCounts((c) => {
      const next = { ...c };
      for (const id of productIds) if (parseCountEntry(c[id]) === null) next[id] = String(systemOf(id));
      return next;
    });
    setError(null);
  }

  async function persist(target: CountPlan, recordNote: string, success: string) {
    setSaving(true);
    setError(null);
    const reference = `SAYIM-${new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" })}`;
    // Düzeltmeler + sayım kaydı tek işlemde; deponun "son sayım" sayacı sıfırlanır.
    const r = await inv.confirmCount({
      locationId,
      countedLines: target.countedLines,
      note: recordNote,
      adjustments: countAdjustments(target, locationId, recordNote, reference),
    });
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    toast("success", success);
    setConfirming(false);
    setCounts({});
    setFillBlanks(false);
    setNote("");
    return true;
  }

  /** Lokasyonun tamamı sistemle aynı: stok değişmez, sayım kaydı "[Lokasyon] farksız sayıldı" olarak yazılır. */
  function confirmNoDiff() {
    if (!location) return;
    void persist(
      fullPlan,
      noDiffCountNote(location.name, note),
      `${location.name} farksız sayıldı: ${fullPlan.countedLines} kalem sistemle aynı, sayım sayacı sıfırlandı.`,
    );
  }

  function review() {
    if (invalid) return setError("Geçersiz sayılan değeri var; yalnızca 0 veya pozitif tam sayı girin.");
    if (note.trim().length < 3) return setError("Sayım açıklaması zorunludur (en az 3 karakter).");
    setError(null);
    setConfirming(true);
  }

  function saveReviewed() {
    if (!location) return;
    const whole = fillBlanks ? " (boş satırlar sistemle aynı sayıldı)" : "";
    void persist(
      plan,
      note.trim(),
      plan.diffs.length > 0
        ? `${location.name}: ${plan.countedLines} kalem sayıldı${whole}, ${plan.diffs.length} düzeltme kaydedildi.`
        : `${location.name}: ${plan.countedLines} kalem sayıldı, fark yok.`,
    );
  }

  const netDelta = plan.diffs.reduce((s, d) => s + d.delta, 0);
  const productById = inv.productById;

  return (
    <>
      <PageHeader
        title="Sayım"
        description="Lokasyon seçin; yalnızca fark çıkan kalemleri yazın, kalanını tek tıkla sistemle eşitleyin. Farklar onayınızla Sayım Düzeltmesi olarak kaydedilir."
      />

      {!canMove && (
        <p className="mb-4 flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200 ring-inset">
          <Lock className="size-4 shrink-0" aria-hidden />
          Görüntüleyici rolü sayım kaydedemez. Sayım için Depo Sorumlusu veya Yönetici hesabıyla giriş yapın.
        </p>
      )}

      <Card className="mb-5 p-4">
        <div className="grid gap-4 md:grid-cols-[minmax(0,20rem)_1fr] md:items-end">
          <Field label="Sayım Lokasyonu" required>
            {(id) => (
              <select id={id} className="input" value={locationId} onChange={(e) => changeLocation(e.target.value)}>
                <option value="">Lokasyon seçin…</option>
                {inv.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            )}
          </Field>
          {location && (
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="flex items-center gap-1 text-xs text-slate-500"><CalendarClock className="size-3.5" aria-hidden /> Son sayım</dt>
                <dd className={cn("font-mono font-semibold", (!lastCount || daysSince(lastCount.createdAt) > COUNT_DUE_DAYS) && "text-amber-700")}>
                  {lastCount ? `${daysSince(lastCount.createdAt)} gün önce` : "Kayıt yok"}
                </dd>
                {lastCount && (
                  <dd className="text-[11px] text-slate-500">{formatDateTime(lastCount.createdAt)} · {COUNT_KIND_LABEL[lastCount.kind]}</dd>
                )}
              </div>
              <div>
                <dt className="text-xs text-slate-500">Sayılan kalem</dt>
                <dd className="font-mono font-semibold">
                  {plan.countedLines}
                  <span className="font-sans text-xs font-normal text-slate-500"> / {productIds.length}</span>
                </dd>
              </div>
              <div><dt className="text-xs text-slate-500">Farklı çıkan</dt><dd className={cn("font-mono font-semibold", plan.diffs.length > 0 && "text-amber-700")}>{plan.diffs.length}</dd></div>
              <div>
                <dt className="text-xs text-slate-500">Net fark</dt>
                <dd className={cn("font-mono font-semibold", netDelta > 0 ? "text-emerald-700" : netDelta < 0 && "text-red-700")}>{signed(netDelta)}</dd>
              </div>
            </dl>
          )}
        </div>
      </Card>

      {!location ? (
        <Card><EmptyState icon={ClipboardCheck} title="Sayıma başlamak için lokasyon seçin" /></Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader
              title="Adet Bazlı Kalemler"
              description={
                fillBlanks
                  ? "Boş satırlar sistem stoğuyla aynı sayılır; yalnızca fark çıkanları yazın."
                  : "Boş bırakılan satırlar sayılmamış kabul edilir ve değiştirilmez."
              }
            />
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
              <div className="relative min-w-0 flex-[1_1_18rem]">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input type="search" className="input pl-9" placeholder="SKU veya ürün ara / okut" aria-label="Sayım listesinde ara" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <select className="input w-full sm:w-48" aria-label="Kategori" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Tüm kategoriler</option>
                {inv.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <Button icon={CheckCheck} disabled={!canMove || productIds.length === 0} onClick={equalizeAll} title="Tüm satırların Sayılan değerini Sistem adediyle doldurur">
                Tümünü Sistemle Eşitle
              </Button>
              <label className="flex cursor-pointer items-center gap-2 text-xs whitespace-nowrap text-slate-600">
                <input type="checkbox" className="size-4 accent-brand-700" checked={onlyStocked} onChange={(e) => setOnlyStocked(e.target.checked)} />
                Yalnızca stokta olanlar
              </label>
            </div>
            {visible.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-500">Listelenecek kalem yok. "Yalnızca stokta olanlar" filtresini kapatabilirsiniz.</p>
            ) : (
              <div className="max-h-[60vh] overflow-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Ürün</th>
                      <th className="text-right">Sistem</th>
                      <th className="w-44 text-right">Sayılan</th>
                      <th className="w-24 text-right">Fark</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((p) => {
                      const system = systemOf(p.id);
                      const raw = counts[p.id] ?? "";
                      const entry = parseCountEntry(raw);
                      const delta = typeof entry === "number" ? entry - system : null;
                      const auto = entry === null && fillBlanks;
                      return (
                        <tr
                          key={p.id}
                          className={cn(
                            delta !== null && delta > 0 && "bg-emerald-50/70",
                            delta !== null && delta < 0 && "bg-red-50/70",
                            entry === "invalid" && "bg-amber-50/70",
                          )}
                        >
                          <td>
                            <p className="font-medium text-slate-900">{p.name}</p>
                            <p className="font-mono text-[11px] text-slate-500">{p.sku} · {UNIT_LABEL[p.unit]}</p>
                          </td>
                          <td className="text-right font-mono text-slate-700">{formatNumber(system)}</td>
                          <td className="text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <input
                                type="number"
                                inputMode="numeric"
                                min={0}
                                step={1}
                                disabled={!canMove}
                                aria-label={`${p.sku} sayılan miktar`}
                                aria-invalid={entry === "invalid"}
                                className={cn("input w-24 text-right font-mono", entry === "invalid" && "border-amber-400")}
                                value={raw}
                                placeholder={auto ? String(system) : undefined}
                                onChange={(e) => setRow(p.id, e.target.value)}
                              />
                              <button
                                type="button"
                                disabled={!canMove}
                                onClick={() => setRow(p.id, String(system))}
                                aria-label={`${p.sku} sistemle aynı`}
                                title="Sistemle Aynı"
                                className={cn(
                                  "grid size-9 shrink-0 cursor-pointer place-items-center rounded-md border transition-colors focus-visible:ring-2 focus-visible:ring-brand-600/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
                                  delta === 0 ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-white text-slate-500 hover:border-emerald-300 hover:text-emerald-700",
                                )}
                              >
                                <Check className="size-4" aria-hidden />
                              </button>
                            </div>
                          </td>
                          <td className="text-right">
                            {entry === "invalid" ? (
                              <span className="text-xs font-medium text-amber-700">Geçersiz</span>
                            ) : delta === null ? (
                              <span className={cn("text-xs", auto ? "text-slate-500" : "text-slate-300")}>{auto ? "= sistem" : "—"}</span>
                            ) : delta === 0 ? (
                              <Badge tone="green"><Check className="size-3" aria-hidden />Eşit</Badge>
                            ) : (
                              <span className={cn("font-mono font-semibold", delta > 0 ? "text-emerald-700" : "text-red-700")}>{signed(delta)}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="space-y-5">
            <Card className="p-4">
              <h2 className="text-sm font-semibold text-slate-900">Sayımı Tamamla</h2>
              <p className="mt-1 text-xs text-slate-500" aria-live="polite">
                {invalid
                  ? `${plan.invalidIds.length} satırda geçersiz değer var; 0 veya pozitif tam sayı girin.`
                  : plan.enteredLines === 0 && !fillBlanks
                    ? "Raf sistemle birebir aynıysa doğrudan Farksız Sayımı Onayla'ya basın; değilse yalnızca fark çıkan kalemleri yazın."
                    : plan.diffs.length === 0
                      ? `${plan.countedLines} kalem sayıldı, fark yok.`
                      : `${plan.countedLines} kalem sayıldı; ${plan.diffs.length} kalem için Sayım Düzeltmesi yazılacak.`}
              </p>

              {partialBlanks && (
                <div className="mt-3 space-y-2 rounded-md bg-slate-50 p-3 ring-1 ring-slate-200 ring-inset">
                  <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-brand-700"
                      checked={fillBlanks}
                      disabled={!canMove}
                      onChange={(e) => setFillBlanks(e.target.checked)}
                    />
                    <span>
                      <span className="font-medium text-slate-900">Boş satırları sistem stoğuyla aynı say</span>
                      <span className="block text-slate-500">
                        Değer girilmeyen {plan.blankLines} kalem fark 0 kabul edilir; lokasyonun tamamı sayılmış olur.
                      </span>
                    </span>
                  </label>
                  <Button size="sm" className="w-full" icon={CheckCheck} disabled={!canMove} onClick={equalizeRemaining}>
                    Kalanları Sistemle Eşitle ({plan.blankLines})
                  </Button>
                </div>
              )}
              {fillBlanks && plan.enteredLines > 0 && !partialBlanks && (
                <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" className="size-4 accent-brand-700" checked={fillBlanks} onChange={(e) => setFillBlanks(e.target.checked)} />
                  Boş satırlar sistem stoğuyla aynı sayılıyor
                </label>
              )}

              <Field
                label="Sayım Açıklaması"
                required={plan.diffs.length > 0}
                hint={plan.diffs.length > 0 ? "Fark çıkan sayımda zorunludur." : "Farksız sayımda isteğe bağlıdır."}
                className="mt-3"
              >
                {(id) => (
                  <textarea id={id} className="input min-h-20" value={note} maxLength={250} disabled={!canMove} onChange={(e) => setNote(e.target.value)} placeholder="Örn. Aralık ayı dönem sonu sayımı" />
                )}
              </Field>

              {plan.diffs.length > 0 ? (
                <Button variant="primary" className="mt-3 w-full" icon={ClipboardCheck} disabled={!canMove || saving || invalid} onClick={review}>
                  Sayımı İncele ve Onayla
                </Button>
              ) : (
                <>
                  <Button
                    variant="primary"
                    className="mt-3 w-full"
                    icon={ShieldCheck}
                    disabled={!noDiffAvailable || saving}
                    onClick={confirmNoDiff}
                    title={`${productIds.length} kalemin tamamı sistem adediyle aynı kabul edilir`}
                  >
                    {saving ? "Kaydediliyor…" : "Farksız Sayımı Onayla"}
                  </Button>
                  {noDiffAvailable && (
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Stok değişmez; {productIds.length} kalem sistemle aynı sayılır, "{location.name} farksız sayıldı" kaydı oluşur ve sayım sayacı sıfırlanır.
                    </p>
                  )}
                  {partialBlanks && !fillBlanks && !invalid && (
                    <button
                      type="button"
                      className="mt-2 w-full cursor-pointer text-center text-xs font-medium text-brand-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={!canMove || saving}
                      onClick={review}
                    >
                      Yalnızca girilen {plan.enteredLines} kalemi onayla
                    </button>
                  )}
                </>
              )}
              {error && !confirming && <p className="mt-2 text-xs text-red-700" role="alert">{error}</p>}
            </Card>

            <Card>
              <CardHeader title="Sayım Geçmişi" description="Bu lokasyonun son sayım kayıtları (değiştirilemez)." />
              {history.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-slate-500">Bu lokasyon henüz sayılmadı.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {history.map((c) => (
                    <li key={c.id} className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <History className="size-3.5 shrink-0 text-slate-400" aria-hidden />
                        <span className="font-mono text-xs text-slate-700">{formatDateTime(c.createdAt)}</span>
                        <span className="ml-auto">
                          {c.kind === "general" ? (
                            <Badge tone="brand">{COUNT_KIND_LABEL.general}</Badge>
                          ) : c.adjustedLines === 0 ? (
                            <Badge tone="green">Farksız</Badge>
                          ) : (
                            <Badge tone="amber">{c.adjustedLines} düzeltme</Badge>
                          )}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-600" title={c.note ?? undefined}>
                        {c.personnelName}
                        {c.kind === "location" && ` · ${c.countedLines} kalem`}
                        {c.note && ` · ${c.note}`}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader title="Seri Numaralı Cihazlar" description="Sayım düzeltmesine dahil değildir; seri bazında giriş/çıkış ile düzeltilir." />
              {serializedProducts.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-slate-500">Bu lokasyonda seri numaralı cihaz yok.</p>
              ) : (
                <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                  {serializedProducts.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                      <Tag className="size-3.5 shrink-0 text-brand-600" aria-hidden />
                      <Link href={`/envanter/${p.id}`} className="min-w-0 flex-1 truncate text-sm text-slate-800 hover:text-brand-700 hover:underline">{p.name} <span className="text-slate-500">· {p.model}</span></Link>
                      <Badge tone="brand">{quantityAt(inv.stockIndex, p.id, locationId)} cihaz</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Sayımı Onayla"
        description={`${location?.name ?? ""} · ${plan.countedLines} kalem sayıldı · ${plan.diffs.length} fark`}
        icon={ClipboardCheck}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>Geri Dön</Button>
            <Button variant="primary" onClick={saveReviewed} disabled={saving}>{saving ? "Kaydediliyor…" : "Sayımı Onayla"}</Button>
          </>
        }
      >
        {fillBlanks && (
          <p className="mb-3 flex items-start gap-2 rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-900 ring-1 ring-sky-200 ring-inset">
            <CheckCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            Değer girilmeyen {plan.lines.filter((l) => l.auto).length} kalem sistem stoğuyla aynı sayılacak; lokasyonun tamamı sayılmış kabul edilir.
          </p>
        )}
        {plan.diffs.length === 0 ? (
          <p className="rounded-md bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 ring-1 ring-emerald-200 ring-inset">
            Sayılan {plan.countedLines} kalemin tamamı sistemle aynı. Stok değişmez; yalnızca sayım kaydı oluşur ve bu deponun sayacı sıfırlanır.
          </p>
        ) : (
          <table className="table-base">
            <thead>
              <tr><th>Ürün</th><th className="text-right">Sistem</th><th className="text-right">Sayılan</th><th className="text-right">Düzeltme</th></tr>
            </thead>
            <tbody>
              {plan.diffs.map((d) => {
                const p = productById.get(d.productId);
                return (
                  <tr key={d.productId}>
                    <td><span className="mr-1.5 font-mono text-xs text-slate-500">{p?.sku}</span>{p?.name}</td>
                    <td className="text-right font-mono">{d.system}</td>
                    <td className="text-right font-mono">{d.counted}</td>
                    <td className={cn("text-right font-mono font-semibold", d.delta > 0 ? "text-emerald-700" : "text-red-700")}>{signed(d.delta)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {plan.diffs.some((d) => d.counted === 0) && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-amber-800">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
            Sayılan değeri 0 olan kalemler bu lokasyonda tükenmiş olarak kaydedilecek.
          </p>
        )}
        <p className="mt-3 text-xs text-slate-500">Açıklama: <span className="text-slate-800">{note.trim() || "—"}</span> · İşlemi yapan: <span className="text-slate-800">{inv.activeUser.fullName}</span></p>
        {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 ring-inset" role="alert">{error}</p>}
      </Modal>
    </>
  );
}
