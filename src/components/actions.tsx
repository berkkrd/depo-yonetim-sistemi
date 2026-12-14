"use client";

import { createContext, useContext, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Check,
  Info,
  KeyRound,
  PackagePlus,
  Plus,
  ScanLine,
  Search,
  Tag,
  Trash2,
  UserCog,
  Warehouse,
} from "lucide-react";
import { PasswordInput, PasswordRules, passwordAcceptable } from "./auth-screens";
import { useInventory } from "./store";
import { useToast } from "./toast";
import { Button, Field, Modal } from "./ui";
import { deleteBlocker } from "@/lib/domain/accounts";
import {
  CRITICAL_THRESHOLD_MESSAGE,
  MOVEMENT_LABEL,
  ROLES,
  ROLE_LABEL,
  UNITS,
  UNIT_LABEL,
  type MovementType,
  type Role,
  type Unit,
} from "@/lib/domain/constants";
import { suggestCategoryPrefix, validateCategory } from "@/lib/domain/categories";
import { parseSerialText } from "@/lib/domain/movements";
import { quantityAt, suggestSku, suggestSourceLocation, totalQuantity, type SourceSuggestion } from "@/lib/domain/stock";
import type { Product } from "@/lib/domain/types";
import { cn, formatNumber, matchesQuery, searchKey } from "@/lib/format";

type StockMovementType = Exclude<MovementType, "ADJUST">;

/** Kategori listesindeki "+ Yeni kategori ekle…" seçeneğinin değeri. */
const NEW_CATEGORY = "__yeni-kategori__";

interface Actions {
  openMovement: (type: StockMovementType, opts?: { productId?: string; locationId?: string }) => void;
  openProduct: (productId?: string) => void;
  openPersonnel: (personnelId?: string) => void;
  openDeletePersonnel: (personnelId: string) => void;
  openLocation: () => void;
  openPassword: () => void;
}

type ModalState =
  | { kind: "movement"; type: StockMovementType; productId?: string; locationId?: string; key: number }
  | { kind: "product"; productId?: string; key: number }
  | { kind: "personnel"; personnelId?: string; key: number }
  | { kind: "delete-personnel"; personnelId: string; key: number }
  | { kind: "location"; key: number }
  | { kind: "password"; key: number }
  | null;

const ActionsContext = createContext<Actions | null>(null);

export function ActionsProvider({ children }: { children: ReactNode }) {
  const [modal, setModal] = useState<ModalState>(null);
  const actions = useMemo<Actions>(
    () => ({
      openMovement: (type, opts) => setModal({ kind: "movement", type, ...opts, key: Date.now() }),
      openProduct: (productId) => setModal({ kind: "product", productId, key: Date.now() }),
      openPersonnel: (personnelId) => setModal({ kind: "personnel", personnelId, key: Date.now() }),
      openDeletePersonnel: (personnelId) => setModal({ kind: "delete-personnel", personnelId, key: Date.now() }),
      openLocation: () => setModal({ kind: "location", key: Date.now() }),
      openPassword: () => setModal({ kind: "password", key: Date.now() }),
    }),
    [],
  );
  const close = () => setModal(null);

  return (
    <ActionsContext.Provider value={actions}>
      {children}
      {modal?.kind === "movement" && (
        <MovementModal key={modal.key} type={modal.type} initialProductId={modal.productId} initialLocationId={modal.locationId} onClose={close} />
      )}
      {modal?.kind === "product" && <ProductModal key={modal.key} productId={modal.productId} onClose={close} />}
      {modal?.kind === "personnel" && <PersonnelModal key={modal.key} personnelId={modal.personnelId} onClose={close} />}
      {modal?.kind === "delete-personnel" && <DeletePersonnelModal key={modal.key} personnelId={modal.personnelId} onClose={close} />}
      {modal?.kind === "location" && <LocationModal key={modal.key} onClose={close} />}
      {modal?.kind === "password" && <PasswordModal key={modal.key} onClose={close} />}
    </ActionsContext.Provider>
  );
}

export function useActions(): Actions {
  const ctx = useContext(ActionsContext);
  if (!ctx) throw new Error("useActions, ActionsProvider içinde kullanılmalı");
  return ctx;
}

// ===========================================================================
// Stok hareketi (Giriş / Çıkış / Transfer)
// ===========================================================================
const MOVEMENT_META: Record<StockMovementType, { icon: typeof ArrowDownToLine; description: string; submit: string }> = {
  IN: { icon: ArrowDownToLine, description: "Seçilen lokasyona stok ekler.", submit: "Girişi Kaydet" },
  OUT: { icon: ArrowUpFromLine, description: "Seçilen lokasyondan stok düşer (saha, müşteri, hurda…).", submit: "Çıkışı Kaydet" },
  TRANSFER: { icon: ArrowRightLeft, description: "Kaynaktan düşer, hedefe ekler. Tek kayıt olarak işlenir.", submit: "Transferi Kaydet" },
};

function MovementModal({
  type,
  initialProductId,
  initialLocationId,
  onClose,
}: {
  type: StockMovementType;
  initialProductId?: string;
  initialLocationId?: string;
  onClose: () => void;
}) {
  const inv = useInventory();
  const toast = useToast();
  const locationIds = inv.locations.map((l) => l.id);
  /**
   * Akıllı kaynak (Transfer/Çıkış): ürün yalnızca tek lokasyonda stoktaysa kaynak otomatik seçilir;
   * birden fazlaysa kullanıcı seçer (yalnızca lokasyon sayfasından açıldıysa o lokasyon, stoğu varsa, hazır gelir);
   * hiçbirinde yoksa uyarı gösterilir.
   */
  const sourceFor = (pid: string, preferred: string): { from: string; suggestion: SourceSuggestion | null } => {
    if (type === "IN" || !pid) return { from: type === "IN" ? "" : preferred, suggestion: null };
    const suggestion = suggestSourceLocation(inv.stockIndex, pid, locationIds);
    if (suggestion.kind === "auto") return { from: suggestion.locationId, suggestion };
    if (suggestion.kind === "choose") return { from: suggestion.locationIds.includes(preferred) ? preferred : "", suggestion };
    return { from: "", suggestion };
  };
  const initialSource = sourceFor(initialProductId ?? "", initialLocationId ?? "");
  const [productId, setProductId] = useState(initialProductId ?? "");
  const [suggestion, setSuggestion] = useState<SourceSuggestion | null>(initialSource.suggestion);
  const [fromId, setFromId] = useState(type !== "IN" ? initialSource.from : "");
  const [toId, setToId] = useState(type === "IN" ? (initialLocationId ?? "") : "");
  const [quantity, setQuantity] = useState("");
  const [serialText, setSerialText] = useState("");
  const [pickedSerials, setPickedSerials] = useState<string[]>([]);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const product = inv.productById.get(productId) ?? null;
  const serialized = product?.isSerialized ?? false;
  const unit = product ? UNIT_LABEL[product.unit].toLocaleLowerCase("tr-TR") : "adet";
  const meta = MOVEMENT_META[type];
  const needsFrom = type !== "IN";
  const needsTo = type !== "OUT";

  const available = product && fromId ? quantityAt(inv.stockIndex, product.id, fromId) : 0;
  const serialsAtSource = useMemo(
    () =>
      product && fromId
        ? inv.snapshot.serials
            .filter((s) => s.productId === product.id && s.status === "in_stock" && s.locationId === fromId)
            .map((s) => s.serialNumber)
            .sort()
        : [],
    [inv.snapshot.serials, product, fromId],
  );
  const enteredSerials = serialized ? (type === "IN" ? parseSerialText(serialText) : pickedSerials) : [];
  const qty = serialized ? enteredSerials.length : Number.parseInt(quantity, 10) || 0;

  const locationOption = (id: string) => {
    const l = inv.locationById.get(id)!;
    return product ? `${l.name} — ${formatNumber(quantityAt(inv.stockIndex, product.id, id))} ${unit}` : l.name;
  };

  const preview = (() => {
    if (!product || qty <= 0) return null;
    const parts: string[] = [];
    if (fromId) parts.push(`${inv.locationById.get(fromId)?.shortName}: ${available} → ${available - qty}`);
    if (toId) {
      const cur = quantityAt(inv.stockIndex, product.id, toId);
      parts.push(`${inv.locationById.get(toId)?.shortName}: ${cur} → ${cur + qty}`);
    }
    return parts.join("  ·  ");
  })();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!product) return setError("Ürün seçin.");
    setSaving(true);
    setError(null);
    const r = await inv.move({
      type,
      productId: product.id,
      quantity: serialized ? 0 : qty,
      fromLocationId: needsFrom ? fromId || null : null,
      toLocationId: needsTo ? toId || null : null,
      serialNumbers: enteredSerials,
      reference,
      note,
    });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    toast("success", `${MOVEMENT_LABEL[type]} kaydedildi: ${product.sku} · ${qty} ${unit}`);
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={MOVEMENT_LABEL[type]}
      description={meta.description}
      icon={meta.icon}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" type="submit" form="movement-form" disabled={saving || !product || qty <= 0 || (needsFrom && !fromId)}>
            {saving ? "Kaydediliyor…" : meta.submit}
          </Button>
        </>
      }
    >
      <form id="movement-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Ürün" required className="sm:col-span-2">
          {(id) => (
            <ProductPicker
              id={id}
              value={product}
              onChange={(p) => {
                // Ürün değişince önceki kaynak taşınmaz: çoklu stokta kullanıcı yeniden seçer.
                const next = sourceFor(p?.id ?? "", "");
                setProductId(p?.id ?? "");
                setSuggestion(next.suggestion);
                if (type !== "IN") {
                  setFromId(next.from);
                  // Otomatik seçilen kaynak hedefle çakışıyorsa hedef boşaltılır (kaynak ≠ hedef).
                  if (next.from && next.from === toId) setToId("");
                }
                setPickedSerials([]);
                setError(null);
              }}
              onlyActive={type !== "OUT"}
            />
          )}
        </Field>

        {needsFrom && product && suggestion?.kind === "none" && (
          <div className="flex gap-2.5 rounded-md bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset sm:col-span-2" role="alert">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
            <p>
              <span className="font-medium">{product.sku}</span> hiçbir lokasyonda stokta değil; {type === "TRANSFER" ? "transfer" : "çıkış"} yapılamaz.
              Önce <span className="font-medium">Stok Girişi</span> kaydedin veya başka bir ürün seçin.
            </p>
          </div>
        )}
        {needsFrom && (
          <Field
            label="Kaynak Lokasyon"
            required
            hint={
              product && suggestion?.kind === "auto" && fromId === suggestion.locationId ? (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <Check className="size-3.5" aria-hidden /> Stok yalnızca bu lokasyonda; kaynak otomatik seçildi.
                </span>
              ) : product && suggestion?.kind === "choose" ? (
                `Stok ${suggestion.locationIds.length} lokasyonda var; kaynağı seçin.`
              ) : undefined
            }
          >
            {(id) => (
              <select
                id={id}
                className="input"
                value={fromId}
                required
                disabled={!!product && suggestion?.kind === "none"}
                onChange={(e) => {
                  setFromId(e.target.value);
                  setPickedSerials([]);
                }}
              >
                <option value="">Seçin…</option>
                {inv.locations.map((l) => (
                  <option key={l.id} value={l.id} disabled={l.id === toId || (!!product && quantityAt(inv.stockIndex, product.id, l.id) === 0)}>
                    {locationOption(l.id)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {needsTo && (
          <Field label="Hedef Lokasyon" required>
            {(id) => (
              <select id={id} className="input" value={toId} required onChange={(e) => setToId(e.target.value)}>
                <option value="">Seçin…</option>
                {inv.locations.map((l) => (
                  <option key={l.id} value={l.id} disabled={l.id === fromId}>{locationOption(l.id)}</option>
                ))}
              </select>
            )}
          </Field>
        )}

        {product && !serialized && (
          <Field
            label={`Miktar (${UNIT_LABEL[product.unit]})`}
            required
            hint={needsFrom && fromId ? `Kaynakta mevcut: ${formatNumber(available)} ${unit}` : undefined}
          >
            {(id) => (
              <div className="flex gap-2">
                <input
                  id={id}
                  className="input font-mono"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={needsFrom ? available || undefined : undefined}
                  step={1}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
                {needsFrom && available > 0 && (
                  <Button variant="secondary" onClick={() => setQuantity(String(available))}>Tümü</Button>
                )}
              </div>
            )}
          </Field>
        )}

        {product && serialized && type === "IN" && (
          <Field
            label="Seri Numaraları"
            required
            className="sm:col-span-2"
            hint={`Her satıra bir seri numarası (okuyucu ile art arda okutabilirsiniz). Girilen: ${enteredSerials.length} cihaz`}
          >
            {(id) => (
              <textarea
                id={id}
                className="input min-h-28 font-mono uppercase placeholder:normal-case"
                value={serialText}
                onChange={(e) => setSerialText(e.target.value)}
                placeholder={"FG100FTK23001234\nFG100FTK23001235"}
                spellCheck={false}
              />
            )}
          </Field>
        )}

        {product && serialized && type !== "IN" && (
          <div className="sm:col-span-2">
            <SerialPicker
              available={fromId ? serialsAtSource : null}
              picked={pickedSerials}
              onChange={setPickedSerials}
            />
          </div>
        )}

        <Field label="Referans" hint="İrsaliye, iş emri, proje veya müşteri kodu">
          {(id) => <input id={id} className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} />}
        </Field>
        <Field label="Açıklama" required={type === "OUT"} className="sm:col-span-2">
          {(id) => (
            <textarea
              id={id}
              className="input min-h-20"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              required={type === "OUT"}
              placeholder={type === "OUT" ? "Örn. ABC Lojistik saha kurulumu — 2. kat sistem odası" : undefined}
            />
          )}
        </Field>

        {(preview || error) && (
          <div className="space-y-2 sm:col-span-2">
            {preview && (
              <p className="rounded-md bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700 ring-1 ring-slate-200 ring-inset">
                {preview}
              </p>
            )}
            {error && (
              <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 ring-inset" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
        <p className="text-xs text-slate-500 sm:col-span-2">
          İşlemi yapan: <span className="font-medium text-slate-700">{inv.activeUser.fullName}</span>
        </p>
      </form>
    </Modal>
  );
}

/** Aranabilir ürün seçici. Enter: SKU/seri tam eşleşmesi veya ilk sonuç (barkod okuyucu uyumlu). */
function ProductPicker({
  id,
  value,
  onChange,
  onlyActive,
}: {
  id: string;
  value: Product | null;
  onChange: (p: Product | null) => void;
  onlyActive: boolean;
}) {
  const inv = useInventory();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const candidates = useMemo(
    () => inv.snapshot.products.filter((p) => !onlyActive || p.active),
    [inv.snapshot.products, onlyActive],
  );
  const serialsByProduct = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of inv.snapshot.serials) {
      if (s.status === "in_stock") map.set(s.productId, `${map.get(s.productId) ?? ""} ${s.serialNumber}`);
    }
    return map;
  }, [inv.snapshot.serials]);
  const matches = useMemo(() => {
    const list = candidates.filter((p) =>
      matchesQuery(searchKey(p.sku, p.name, p.brand, p.model, serialsByProduct.get(p.id)), query),
    );
    return list.slice(0, 8);
  }, [candidates, query, serialsByProduct]);

  if (value && !open) {
    return (
      <div className="flex items-center gap-3 rounded-md border border-slate-300 bg-slate-50 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">{value.name}</p>
          <p className="truncate font-mono text-xs text-slate-500">
            {value.sku} · {[value.brand, value.model].filter(Boolean).join(" ")} · Toplam {formatNumber(totalQuantity(inv.stockIndex, value.id))} {UNIT_LABEL[value.unit].toLocaleLowerCase("tr-TR")}
            {value.isSerialized && " · Seri takipli"}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => { setOpen(true); setQuery(""); }}>Değiştir</Button>
      </div>
    );
  }

  const pick = (p: Product) => {
    onChange(p);
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
      <input
        id={id}
        className="input pl-9"
        placeholder="SKU, ürün adı, marka veya model ara / okut…"
        value={query}
        autoFocus
        autoComplete="off"
        role="combobox"
        aria-expanded={matches.length > 0}
        aria-controls={`${id}-list`}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const q = query.trim().toUpperCase();
          const exact =
            candidates.find((p) => p.sku === q) ??
            candidates.find((p) => inv.snapshot.serials.some((s) => s.productId === p.id && s.serialNumber === q));
          const target = exact ?? matches[0];
          if (target) pick(target);
        }}
      />
      {query.trim() !== "" && (
        <ul id={`${id}-list`} role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          {matches.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">Eşleşen ürün yok.</li>}
          {matches.map((p) => (
            <li key={p.id} role="option" aria-selected={false}>
              <button
                type="button"
                onClick={() => pick(p)}
                className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-brand-50"
              >
                <span className="w-28 shrink-0 font-mono text-xs text-slate-500">{p.sku}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-slate-900">{p.name} <span className="text-slate-500">· {p.brand} {p.model}</span></span>
                <span className="shrink-0 font-mono text-xs text-slate-600">{formatNumber(totalQuantity(inv.stockIndex, p.id))}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {value && (
        <button type="button" className="mt-1 cursor-pointer text-xs text-brand-700 hover:underline" onClick={() => setOpen(false)}>
          Seçimi koru: {value.sku}
        </button>
      )}
    </div>
  );
}

/** Kaynak lokasyondaki seri numaralarından seçim; okuyucu ile okutulan seri otomatik işaretlenir. */
function SerialPicker({
  available,
  picked,
  onChange,
}: {
  available: string[] | null;
  picked: string[];
  onChange: (serials: string[]) => void;
}) {
  const [scan, setScan] = useState("");
  const [scanError, setScanError] = useState<string | null>(null);

  if (available === null) {
    return <p className="rounded-md border border-dashed border-slate-300 px-3 py-4 text-center text-sm text-slate-500">Seri numaralarını görmek için kaynak lokasyon seçin.</p>;
  }
  const toggle = (s: string) => onChange(picked.includes(s) ? picked.filter((x) => x !== s) : [...picked, s]);
  const visible = available.filter((s) => s.includes(scan.trim().toUpperCase()));

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-sm font-medium text-slate-800">
          Seri Numaraları <span className="text-red-600" aria-hidden>*</span>
        </span>
        <span className="text-xs text-slate-500">
          Seçilen <span className="font-mono font-medium text-slate-800">{picked.length}</span> / {available.length}
        </span>
      </div>
      {available.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 px-3 py-4 text-center text-sm text-slate-500">Bu lokasyonda stokta cihaz yok.</p>
      ) : (
        <>
          <div className="relative mb-2">
            <ScanLine className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              className="input pl-9 font-mono uppercase placeholder:font-sans placeholder:normal-case"
              placeholder="Seri no ara veya okut (Enter ile seç)"
              aria-label="Seri numarası ara veya okut"
              value={scan}
              onChange={(e) => { setScan(e.target.value); setScanError(null); }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const s = scan.trim().toUpperCase();
                if (!s) return;
                if (available.includes(s)) {
                  if (!picked.includes(s)) onChange([...picked, s]);
                  setScan("");
                } else {
                  setScanError(`${s} bu lokasyonda stokta değil.`);
                }
              }}
            />
          </div>
          {scanError && <p className="mb-2 text-xs text-red-600" role="alert">{scanError}</p>}
          <div className="grid max-h-56 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {visible.map((s) => {
              const on = picked.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggle(s)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-left font-mono text-xs transition-colors",
                    on ? "border-brand-600 bg-brand-50 text-brand-900" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300",
                  )}
                >
                  <span className={cn("grid size-4 place-items-center rounded border", on ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300")}>
                    {on && <Check className="size-3" aria-hidden />}
                  </span>
                  {s}
                </button>
              );
            })}
          </div>
          {visible.length > 1 && (
            <button
              type="button"
              className="mt-2 cursor-pointer text-xs font-medium text-brand-700 hover:underline"
              onClick={() => onChange(picked.length === available.length ? [] : [...available])}
            >
              {picked.length === available.length ? "Seçimi temizle" : "Tümünü seç"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

// ===========================================================================
// Ürün kartı (yeni / düzenle)
// ===========================================================================
function ProductModal({ productId, onClose }: { productId?: string; onClose: () => void }) {
  const inv = useInventory();
  const toast = useToast();
  const existing = productId ? (inv.productById.get(productId) ?? null) : null;
  const hasMovements = existing ? inv.snapshot.movements.some((m) => m.productId === existing.id) : false;
  const allSkus = inv.snapshot.products.map((p) => p.sku);
  const thresholdRef = useRef<HTMLInputElement>(null);

  const [category, setCategory] = useState(existing?.category ?? "");
  const [sku, setSku] = useState(existing?.sku ?? "");
  const [skuTouched, setSkuTouched] = useState(Boolean(existing));
  const [name, setName] = useState(existing?.name ?? "");
  const [brand, setBrand] = useState(existing?.brand ?? "");
  const [model, setModel] = useState(existing?.model ?? "");
  const [unit, setUnit] = useState<Unit>(existing?.unit ?? "adet");
  // Kritik stok uyarısı: yeni kartta kapalı gelir; düzenlemede eşik tanımlıysa açık.
  const [thresholdOn, setThresholdOn] = useState(existing ? existing.criticalThreshold !== null : false);
  const [threshold, setThreshold] = useState(existing?.criticalThreshold ? String(existing.criticalThreshold) : "");
  const [thresholdTouched, setThresholdTouched] = useState(false);
  const [isSerialized, setIsSerialized] = useState(existing?.isSerialized ?? false);
  const [description, setDescription] = useState(existing?.description ?? "");
  const [active, setActive] = useState(existing?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Yeni kategori (modal içinden)
  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newCatPrefix, setNewCatPrefix] = useState("");
  const [newCatError, setNewCatError] = useState<string | null>(null);
  const [newCatSaving, setNewCatSaving] = useState(false);
  const suggestedPrefix = suggestCategoryPrefix(newCatLabel, inv.categories.map((c) => c.skuPrefix));
  const effectivePrefix = newCatPrefix || suggestedPrefix;

  // Açılış stoğu (yalnızca yeni kart)
  const [openingLocation, setOpeningLocation] = useState("");
  const [openingQty, setOpeningQty] = useState("");
  const [serialText, setSerialText] = useState("");
  const [openingRef, setOpeningRef] = useState("");
  const serials = parseSerialText(serialText);
  const uniqueSerials = [...new Set(serials)];
  const duplicateCount = serials.length - uniqueSerials.length;

  const thresholdInvalid = thresholdOn && !(Number.isInteger(Number(threshold)) && threshold.trim() !== "" && Number(threshold) >= 1);

  function pickCategory(key: string) {
    setCategory(key);
    const prefix = inv.categories.find((c) => c.key === key)?.skuPrefix;
    if (!skuTouched && prefix) setSku(suggestSku(prefix, allSkus));
  }

  function openNewCategory() {
    setNewCatOpen(true);
    setNewCatError(null);
  }

  async function saveCategory() {
    setNewCatError(null);
    const raw = { label: newCatLabel, skuPrefix: newCatPrefix };
    const v = validateCategory(inv.snapshot, raw, inv.activeUser.id);
    if (!v.ok) return setNewCatError(v.error);
    setNewCatSaving(true);
    const r = await inv.createCategory(raw);
    setNewCatSaving(false);
    if (!r.ok) return setNewCatError(r.error);
    setCategory(v.value.key);
    if (!skuTouched) setSku(suggestSku(v.value.skuPrefix, allSkus));
    setNewCatOpen(false);
    setNewCatLabel("");
    setNewCatPrefix("");
    toast("success", `Kategori eklendi: ${v.value.label} (${v.value.skuPrefix})`);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!category) return setError("Kategori seçin.");
    if (thresholdInvalid) {
      setThresholdTouched(true);
      thresholdRef.current?.focus();
      // Mesaj alanın hemen altında gösterilir (aria-invalid + role=alert)
      return setError(null);
    }
    const openingEntered = !existing && (isSerialized ? serials.length > 0 : openingQty.trim() !== "");
    if (openingEntered && !openingLocation) return setError("Açılış stoğu için hedef lokasyon seçin.");
    if (openingEntered && isSerialized && duplicateCount > 0) return setError("Seri numarası listesinde tekrar eden kayıt var; her seri no bir kez girilmelidir.");
    setSaving(true);
    setError(null);
    const r = await inv.saveProduct({
      id: existing?.id,
      sku,
      name,
      brand,
      model,
      category,
      unit: isSerialized ? "adet" : unit,
      criticalThreshold: thresholdOn ? Number(threshold) : null,
      // Parasal değer arayüzde gösterilmez/girilmez; varsa kayıtlı değer olduğu gibi korunur.
      unitCost: existing?.unitCost ?? null,
      isSerialized,
      description,
      active,
      opening: openingEntered
        ? {
            locationId: openingLocation,
            quantity: isSerialized ? serials.length : Number(openingQty),
            serialNumbers: isSerialized ? serials : [],
            reference: openingRef,
          }
        : null,
    });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    const code = sku.toUpperCase();
    if (existing) toast("success", `Ürün kartı güncellendi: ${code}`);
    else if (openingEntered) {
      const where = inv.locationById.get(openingLocation)?.name ?? "";
      const amount = isSerialized ? `${serials.length} seri no` : `${formatNumber(Number(openingQty))} ${UNIT_LABEL[unit].toLocaleLowerCase("tr-TR")}`;
      toast("success", `Yeni kalem eklendi: ${code} · ${amount} ${where} lokasyonuna girildi`);
    } else toast("success", `Yeni kalem eklendi: ${code} (stoksuz katalog kartı)`);
    onClose();
  }

  /** Alt formdaki Enter ana formu göndermesin; kategoriyi kaydetsin. */
  const onCategoryKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void saveCategory();
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={existing ? "Ürün Kartını Düzenle" : "Yeni Kalem Ekle"}
      description={existing ? existing.sku : "Katalog kartı oluşturur; isteğe bağlı açılış stoğu Stok Girişi olarak kaydedilir."}
      icon={PackagePlus}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" type="submit" form="product-form" disabled={saving || newCatSaving}>
            {saving ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="product-category" className="block text-sm font-medium text-slate-800">
              Kategori<span className="ml-0.5 text-red-600" aria-hidden>*</span>
            </label>
            {!newCatOpen && (
              <button
                type="button"
                onClick={openNewCategory}
                className="inline-flex cursor-pointer items-center gap-1 rounded text-xs font-medium text-brand-700 hover:underline focus-visible:ring-2 focus-visible:ring-brand-600/40 focus-visible:outline-none"
              >
                <Plus className="size-3.5" aria-hidden />
                Yeni Kategori
              </button>
            )}
          </div>
          <select
            id="product-category"
            className="input"
            value={category}
            required
            onChange={(e) => (e.target.value === NEW_CATEGORY ? openNewCategory() : pickCategory(e.target.value))}
          >
            <option value="">Seçin…</option>
            {inv.categories.map((c) => <option key={c.key} value={c.key}>{c.label} ({c.skuPrefix})</option>)}
            <option value={NEW_CATEGORY}>+ Yeni kategori ekle…</option>
          </select>
        </div>
        <Field label="SKU" required hint="Kategori seçildiğinde otomatik önerilir; düzenlenebilir.">
          {(id) => (
            <input
              id={id}
              className="input font-mono uppercase"
              value={sku}
              required
              maxLength={32}
              onChange={(e) => { setSku(e.target.value.toUpperCase()); setSkuTouched(true); }}
            />
          )}
        </Field>

        {newCatOpen && (
          <div className="rounded-md border border-brand-200 bg-brand-50/60 p-3 sm:col-span-2" role="group" aria-labelledby="new-category-title">
            <p id="new-category-title" className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Tag className="size-4 text-brand-700" aria-hidden />
              Yeni Kategori
            </p>
            <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
              <Field label="Kategori Adı" required>
                {(id) => (
                  <input
                    id={id}
                    className="input"
                    value={newCatLabel}
                    maxLength={40}
                    autoFocus
                    onKeyDown={onCategoryKey}
                    onChange={(e) => setNewCatLabel(e.target.value)}
                    placeholder="Örn. Güvenlik Sistemleri"
                  />
                )}
              </Field>
              <Field label="SKU Öneki">
                {(id) => (
                  <input
                    id={id}
                    className="input font-mono uppercase placeholder:normal-case"
                    value={newCatPrefix}
                    maxLength={4}
                    onKeyDown={onCategoryKey}
                    onChange={(e) => setNewCatPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
                    placeholder={suggestedPrefix ?? "2-4 harf"}
                    aria-describedby="new-category-hint"
                  />
                )}
              </Field>
            </div>
            <p id="new-category-hint" className="mt-2 text-xs text-slate-600">
              SKU öneki 2-4 büyük harftir{newCatPrefix ? "" : "; boş bırakılırsa kategori adından önerilir"}.
              {effectivePrefix && (
                <>
                  {" "}İlk SKU: <span className="font-mono font-medium text-slate-900">{suggestSku(effectivePrefix, allSkus)}</span>
                </>
              )}
            </p>
            {newCatError && (
              <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200 ring-inset" role="alert">{newCatError}</p>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => { setNewCatOpen(false); setNewCatError(null); }}>Vazgeç</Button>
              <Button size="sm" variant="primary" icon={Plus} disabled={newCatSaving || newCatLabel.trim().length < 2} onClick={() => void saveCategory()}>
                {newCatSaving ? "Ekleniyor…" : "Kategoriyi Ekle"}
              </Button>
            </div>
          </div>
        )}

        <Field label="Ürün Adı" required className="sm:col-span-2">
          {(id) => <input id={id} className="input" value={name} required maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Örn. Erişim Switch 24 Port PoE+" />}
        </Field>
        <Field label="Marka">
          {(id) => <input id={id} className="input" value={brand} maxLength={80} onChange={(e) => setBrand(e.target.value)} />}
        </Field>
        <Field label="Model">
          {(id) => <input id={id} className="input" value={model} maxLength={80} onChange={(e) => setModel(e.target.value)} />}
        </Field>

        <div className="rounded-md border border-slate-200 bg-slate-50 p-3 sm:col-span-2">
          <label className={cn("flex items-start gap-3", hasMovements ? "cursor-not-allowed opacity-70" : "cursor-pointer")}>
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-brand-700"
              checked={isSerialized}
              disabled={hasMovements}
              onChange={(e) => setIsSerialized(e.target.checked)}
            />
            <span>
              <span className="block text-sm font-medium text-slate-900">Seri numarası ile takip et</span>
              <span className="block text-xs text-slate-500">
                {hasMovements
                  ? "Hareketi olan ürünün takip modeli değiştirilemez."
                  : "Sunucu, firewall, switch, UPS gibi cihazlar için. Her giriş/çıkışta seri numarası istenir."}
              </span>
            </span>
          </label>
        </div>

        <Field label="Birim" hint={isSerialized ? "Seri takipli ürünler Adet ile izlenir." : undefined}>
          {(id) => (
            <select id={id} className="input" value={isSerialized ? "adet" : unit} disabled={isSerialized || hasMovements} onChange={(e) => setUnit(e.target.value as Unit)}>
              {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
            </select>
          )}
        </Field>

        <div>
          <label className="mb-1.5 flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              className="size-4 accent-brand-700"
              checked={thresholdOn}
              onChange={(e) => {
                setThresholdOn(e.target.checked);
                setThresholdTouched(false);
                if (e.target.checked) requestAnimationFrame(() => thresholdRef.current?.focus());
              }}
            />
            Kritik stok uyarısı tanımla
          </label>
          <input
            ref={thresholdRef}
            id="product-threshold"
            aria-label="Kritik Stok Eşiği"
            className={cn("input font-mono", thresholdOn && thresholdTouched && thresholdInvalid && "border-red-400 ring-1 ring-red-300")}
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            required={thresholdOn}
            disabled={!thresholdOn}
            value={thresholdOn ? threshold : ""}
            placeholder={thresholdOn ? "Örn. 5" : "Uyarı kapalı"}
            aria-invalid={thresholdOn && thresholdTouched && thresholdInvalid}
            aria-describedby="product-threshold-hint"
            onBlur={() => setThresholdTouched(true)}
            onChange={(e) => setThreshold(e.target.value)}
          />
          {thresholdOn && thresholdTouched && thresholdInvalid ? (
            <p id="product-threshold-hint" className="mt-1 text-xs text-red-600" role="alert">{CRITICAL_THRESHOLD_MESSAGE}</p>
          ) : (
            <p id="product-threshold-hint" className="mt-1 text-xs text-slate-500">
              {thresholdOn
                ? "Tüm lokasyonların toplamı bu değere eşit veya altındaysa Kritik Stok uyarısı verilir (en az 1)."
                : "Kapalı: bu ürün için yalnızca stok bittiğinde Tükendi gösterilir."}
            </p>
          )}
        </div>

        {existing && (
          <Field label="Durum" hint="Pasif ürüne giriş ve transfer yapılamaz; geçmiş korunur.">
            {(id) => (
              <select id={id} className="input" value={active ? "1" : "0"} onChange={(e) => setActive(e.target.value === "1")}>
                <option value="1">Aktif</option>
                <option value="0">Pasif</option>
              </select>
            )}
          </Field>
        )}

        {!existing && (
          <fieldset className="rounded-md border border-slate-200 p-3 sm:col-span-2">
            <legend className="px-1 text-sm font-medium text-slate-900">
              {isSerialized ? "Başlangıç Stoğu / Seri Numaraları (İsteğe Bağlı)" : "Açılış Stoğu (İsteğe Bağlı)"}
            </legend>
            <p className="mb-3 text-xs text-slate-500">
              Yalnızca katalog kartı açmak için boş bırakın (0 stok). Doldurulursa kartla birlikte seçilen lokasyona Stok Girişi hareketi yazılır.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Hedef Lokasyon">
                {(id) => (
                  <select id={id} className="input" value={openingLocation} onChange={(e) => setOpeningLocation(e.target.value)}>
                    <option value="">Seçin…</option>
                    {inv.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                )}
              </Field>
              {!isSerialized && (
                <Field label={`Açılış Miktarı (${UNIT_LABEL[unit]})`}>
                  {(id) => (
                    <input
                      id={id}
                      className="input font-mono"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      value={openingQty}
                      placeholder="Boş: 0 stok"
                      onChange={(e) => setOpeningQty(e.target.value)}
                    />
                  )}
                </Field>
              )}
              <Field label="Referans" hint="İrsaliye veya fatura no" className={isSerialized ? undefined : "sm:col-span-2"}>
                {(id) => <input id={id} className="input" value={openingRef} maxLength={120} onChange={(e) => setOpeningRef(e.target.value)} />}
              </Field>
              {isSerialized && (
                <Field
                  label="Seri Numaraları"
                  className="sm:col-span-2"
                  hint={
                    <>
                      Her satıra bir seri numarası (okuyucu ile art arda okutabilirsiniz). Girilen: <span className="font-mono">{uniqueSerials.length}</span> cihaz
                      {duplicateCount > 0 && <span className="font-medium text-red-600"> · {duplicateCount} tekrar eden kayıt</span>}
                    </>
                  }
                >
                  {(id) => (
                    <textarea
                      id={id}
                      className="input min-h-28 font-mono uppercase placeholder:normal-case"
                      value={serialText}
                      onChange={(e) => setSerialText(e.target.value)}
                      placeholder={"FG100FTK23001234\nFG100FTK23001235"}
                      spellCheck={false}
                    />
                  )}
                </Field>
              )}
            </div>
            {openingLocation && (isSerialized ? serials.length === 0 : openingQty.trim() === "") && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                <Info className="size-3.5 shrink-0 text-slate-400" aria-hidden />
                {isSerialized ? "Seri numarası girilmezse kart stoksuz açılır." : "Miktar girilmezse kart stoksuz açılır."}
              </p>
            )}
          </fieldset>
        )}

        <Field label="Açıklama / Teknik Not" className="sm:col-span-2">
          {(id) => <textarea id={id} className="input min-h-20" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        {error && (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 ring-inset sm:col-span-2" role="alert">{error}</p>
        )}
      </form>
    </Modal>
  );
}

// ===========================================================================
// Personel kartı
// ===========================================================================
function PersonnelModal({ personnelId, onClose }: { personnelId?: string; onClose: () => void }) {
  const inv = useInventory();
  const toast = useToast();
  const existing = personnelId ? (inv.snapshot.personnel.find((p) => p.id === personnelId && !p.deletedAt) ?? null) : null;
  const [fullName, setFullName] = useState(existing?.fullName ?? "");
  const [title, setTitle] = useState(existing?.title ?? "");
  const [email, setEmail] = useState(existing?.email ?? "");
  const [username, setUsername] = useState(existing?.username ?? "");
  const [role, setRole] = useState<Role>(existing?.role ?? "warehouse");
  const [active, setActive] = useState(existing?.active ?? true);
  /** Mevcut ve giriş hesabı olan kullanıcıda şifre alanı yalnızca "Şifreyi sıfırla" ile açılır. */
  const [resetPassword, setResetPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isSelf = existing?.id === inv.activeUser.id;
  const supabase = inv.source === "supabase";
  const passwordMode: "required" | "optional" | "reset" | "none" = !existing
    ? "required"
    : !existing.hasLogin
      ? "optional"
      : supabase || isSelf
        ? "none"
        : "reset";
  const showPassword = passwordMode === "required" || passwordMode === "optional" || (passwordMode === "reset" && resetPassword);
  const passwordInvalid = showPassword && (password !== "" || passwordMode === "required") && (!passwordAcceptable(password) || password !== confirm);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (showPassword && password && password !== confirm) return setError("Şifreler aynı değil.");
    setSaving(true);
    setError(null);
    const r = await inv.savePersonnel({
      id: existing?.id,
      fullName,
      title,
      email,
      username,
      role,
      active,
      password: showPassword ? password : "",
    });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    toast("success", existing ? "Kullanıcı kaydı güncellendi." : `Kullanıcı eklendi: ${fullName.trim()}`);
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={existing ? "Kullanıcıyı Düzenle" : "Kullanıcı Ekle"}
      description={existing ? undefined : "Kullanıcı, kullanıcı adı (veya e-posta) ve şifresiyle giriş yapar; yetkileri rolüne göre açılır."}
      icon={UserCog}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" type="submit" form="personnel-form" disabled={saving || passwordInvalid}>{saving ? "Kaydediliyor…" : "Kaydet"}</Button>
        </>
      }
    >
      <form id="personnel-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Ad Soyad" required>
          {(id) => <input id={id} className="input" value={fullName} required maxLength={80} onChange={(e) => setFullName(e.target.value)} autoComplete="off" />}
        </Field>
        <Field label="Unvan / Birim">
          {(id) => <input id={id} className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <Field label="Kullanıcı Adı" required={passwordMode !== "optional" || password !== ""} hint="Küçük harf, rakam ve . _ -">
          {(id) => (
            <input
              id={id}
              className="input font-mono"
              value={username}
              maxLength={32}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
            />
          )}
        </Field>
        <Field label="E-posta" required={supabase && showPassword} hint={supabase ? "Supabase giriş hesabı bu e-postaya bağlanır." : "İsteğe bağlı; e-posta ile de giriş yapılabilir."}>
          {(id) => <input id={id} className="input" type="email" value={email} maxLength={120} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />}
        </Field>
        <Field label="Rol" required>
          {(id) => (
            <select id={id} className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          )}
        </Field>
        <Field label="Durum" hint={isSelf ? "Kendi hesabınızı pasife alamazsınız." : undefined}>
          {(id) => (
            <select id={id} className="input" value={active ? "1" : "0"} disabled={isSelf} onChange={(e) => setActive(e.target.value === "1")}>
              <option value="1">Aktif</option>
              <option value="0">Pasif (giriş yapamaz)</option>
            </select>
          )}
        </Field>

        <fieldset className="space-y-3 rounded-md border border-slate-200 p-3 sm:col-span-2">
          <legend className="flex items-center gap-1.5 px-1 text-sm font-medium text-slate-800">
            <KeyRound className="size-4 text-slate-500" aria-hidden /> Giriş Şifresi
          </legend>
          {passwordMode === "optional" && (
            <p className="text-xs text-slate-600">Bu kayıtta giriş hesabı yok. Şifre belirlerseniz kullanıcı giriş yapabilir hâle gelir.</p>
          )}
          {passwordMode === "none" && (
            <p className="text-xs text-slate-600">
              {isSelf
                ? "Kendi şifrenizi sağ üstteki kullanıcı menüsünden (Şifremi Değiştir) değiştirebilirsiniz."
                : "Supabase modunda başka bir kullanıcının şifresi Supabase panelinden (Authentication → Users) sıfırlanır."}
            </p>
          )}
          {passwordMode === "reset" && (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="size-4 accent-brand-700" checked={resetPassword} onChange={(e) => setResetPassword(e.target.checked)} />
              Şifreyi sıfırla (kullanıcıya yeni şifreyi iletin)
            </label>
          )}
          {showPassword && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={passwordMode === "reset" ? "Yeni Şifre" : "Şifre"} required={passwordMode !== "optional"}>
                  {(id) => <PasswordInput id={id} value={password} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />}
                </Field>
                <Field label="Şifre (tekrar)" required={passwordMode !== "optional"}>
                  {(id) => <PasswordInput id={id} value={confirm} autoComplete="new-password" onChange={(e) => setConfirm(e.target.value)} />}
                </Field>
              </div>
              <PasswordRules password={password} confirm={confirm} />
            </>
          )}
        </fieldset>

        <ul className="space-y-1 rounded-md bg-slate-50 p-3 text-xs text-slate-600 ring-1 ring-slate-200 ring-inset sm:col-span-2">
          <li><span className="font-medium text-slate-800">Yönetici:</span> tüm işlemler + ürün kartı, kullanıcı, lokasyon yönetimi, etkinlik logu ve ayarlar</li>
          <li><span className="font-medium text-slate-800">Depo Sorumlusu:</span> giriş, çıkış, transfer ve sayım</li>
          <li><span className="font-medium text-slate-800">Görüntüleyici:</span> yalnızca görüntüleme ve dışa aktarım</li>
        </ul>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 ring-inset sm:col-span-2" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

// ===========================================================================
// Kullanıcı silme (yalnızca Yönetici)
// ===========================================================================
function DeletePersonnelModal({ personnelId, onClose }: { personnelId: string; onClose: () => void }) {
  const inv = useInventory();
  const toast = useToast();
  const person = inv.snapshot.personnel.find((p) => p.id === personnelId && !p.deletedAt) ?? null;
  const blocker = deleteBlocker(inv.snapshot, personnelId, inv.activeUser.id);
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const movementCount = inv.snapshot.movements.filter((m) => m.personnelId === personnelId).length;
  const matches = !!person && confirmText.trim().toLocaleLowerCase("tr-TR") === person.fullName.toLocaleLowerCase("tr-TR");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!person) return;
    setSaving(true);
    setError(null);
    const r = await inv.deletePersonnel(person.id);
    setSaving(false);
    if (!r.ok) return setError(r.error);
    toast("success", `Kullanıcı silindi: ${person.fullName}`);
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Kullanıcıyı Sil"
      icon={Trash2}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Vazgeç</Button>
          <Button variant="danger" type="submit" form="delete-personnel-form" icon={Trash2} disabled={saving || !!blocker || !matches}>
            {saving ? "Siliniyor…" : "Kullanıcıyı Sil"}
          </Button>
        </>
      }
    >
      <form id="delete-personnel-form" onSubmit={submit} className="space-y-4 text-sm">
        {!person ? (
          <p className="text-slate-600">Kullanıcı bulunamadı.</p>
        ) : (
          <>
            <div className="rounded-md bg-slate-50 p-3 ring-1 ring-slate-200 ring-inset">
              <p className="font-medium text-slate-900">{person.fullName}</p>
              <p className="text-xs text-slate-600">
                {ROLE_LABEL[person.role]} · <span className="font-mono">{person.username ?? "giriş hesabı yok"}</span> · {formatNumber(movementCount)} stok hareketi
              </p>
            </div>
            {blocker ? (
              <p className="flex gap-2 rounded-md bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200 ring-inset" role="alert">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden /> {blocker}
              </p>
            ) : (
              <>
                <ul className="list-disc space-y-1 pl-5 text-slate-700">
                  <li>Kullanıcı listeden kalkar ve <strong className="font-semibold">bir daha giriş yapamaz</strong>; açık oturumu kapanır.</li>
                  <li>Geçmiş stok hareketleri ve sayım kayıtları silinmez; bu kayıtlarda adı olduğu gibi kalır.</li>
                  <li>İşlem etkinlik loguna yazılır ve geri alınamaz (aynı kişi gerekirse yeniden eklenir).</li>
                </ul>
                <Field label={`Onay için kullanıcının adını yazın: ${person.fullName}`} required>
                  {(id) => <input id={id} className="input" value={confirmText} autoComplete="off" onChange={(e) => setConfirmText(e.target.value)} />}
                </Field>
              </>
            )}
            {error && <p className="rounded-md bg-red-50 px-3 py-2 text-red-700 ring-1 ring-red-200 ring-inset" role="alert">{error}</p>}
          </>
        )}
      </form>
    </Modal>
  );
}

// ===========================================================================
// Yeni lokasyon (yalnızca Yönetici)
// ===========================================================================
function LocationModal({ onClose }: { onClose: () => void }) {
  const inv = useInventory();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [shortName, setShortName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const r = await inv.createLocation({ code, name, shortName, description });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    toast("success", `Lokasyon eklendi: ${name.trim()} (${code.trim().toUpperCase()})`);
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Yeni Lokasyon Ekle"
      description="Yeni depo; envanter tablosu, Genel Bakış, giriş/çıkış/transfer ve sayım ekranlarına otomatik eklenir."
      icon={Warehouse}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" type="submit" form="location-form" icon={Warehouse} disabled={saving}>{saving ? "Kaydediliyor…" : "Lokasyonu Ekle"}</Button>
        </>
      }
    >
      <form id="location-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Lokasyon Kodu" required hint="2-12 karakter: büyük harf, rakam, tire (ör. D27)">
          {(id) => (
            <input
              id={id}
              className="input font-mono uppercase"
              value={code}
              required
              maxLength={12}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          )}
        </Field>
        <Field label="Lokasyon Adı" required hint="Ör. Depo 4">
          {(id) => <input id={id} className="input" value={name} required maxLength={60} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Kısa Ad" hint="Kart ve tablolarda; boşsa addan türetilir.">
          {(id) => <input id={id} className="input" value={shortName} maxLength={24} placeholder={name.slice(0, 24)} onChange={(e) => setShortName(e.target.value)} />}
        </Field>
        <Field label="Açıklama">
          {(id) => <input id={id} className="input" value={description} maxLength={200} placeholder="Ör. Harici depo" onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        <p className="flex gap-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200 ring-inset sm:col-span-2">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Lokasyonlar silinmez (hareket geçmişi bağlıdır). Yeni depo boş başlar; stoğu Stok Girişi veya Transfer ile eklenir. Sayım sayacı ilk sayıma kadar "Sayılmadı" görünür.
        </p>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 ring-inset sm:col-span-2" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

// ===========================================================================
// Kendi şifresini değiştirme
// ===========================================================================
function PasswordModal({ onClose }: { onClose: () => void }) {
  const inv = useInventory();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) return setError("Yeni şifreler aynı değil.");
    setSaving(true);
    setError(null);
    const r = await inv.changePassword(current, next);
    setSaving(false);
    if (!r.ok) return setError(r.error);
    toast("success", "Şifreniz değiştirildi.");
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Şifremi Değiştir"
      icon={KeyRound}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" type="submit" form="password-form" disabled={saving || !current || !passwordAcceptable(next) || next !== confirm}>
            {saving ? "Kaydediliyor…" : "Şifreyi Değiştir"}
          </Button>
        </>
      }
    >
      <form id="password-form" onSubmit={submit} className="grid gap-4">
        <Field label="Mevcut Şifre" required>
          {(id) => <PasswordInput id={id} value={current} required autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} />}
        </Field>
        <Field label="Yeni Şifre" required>
          {(id) => <PasswordInput id={id} value={next} required autoComplete="new-password" onChange={(e) => setNext(e.target.value)} />}
        </Field>
        <Field label="Yeni Şifre (tekrar)" required>
          {(id) => <PasswordInput id={id} value={confirm} required autoComplete="new-password" onChange={(e) => setConfirm(e.target.value)} />}
        </Field>
        <PasswordRules password={next} confirm={confirm} />
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 ring-inset" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
