"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarClock, ChevronDown, ClipboardCheck, ShieldCheck } from "lucide-react";
import { useInventory } from "./store";
import { useToast } from "./toast";
import { Badge, Button } from "./ui";
import { COUNT_DUE_DAYS, COUNT_KIND_LABEL, canApproveGeneralCount } from "@/lib/domain/constants";
import { daysSince, lastCountByLocation } from "@/lib/domain/counts";
import type { CountRecord, Location } from "@/lib/domain/types";
import { cn, formatDateTime } from "@/lib/format";

interface Row {
  location: Location;
  last: CountRecord | undefined;
  /** null: hiç sayılmamış */
  days: number | null;
}

const isOverdue = (days: number | null) => days === null || days > COUNT_DUE_DAYS;

function DaysBadge({ days }: { days: number | null }) {
  if (days === null) return <Badge tone="red">Sayılmadı</Badge>;
  return (
    <Badge tone={days > COUNT_DUE_DAYS ? "amber" : "green"} className="font-mono">
      {days} gün
    </Badge>
  );
}

/**
 * Genel Bakış: depoların "son sayımdan geçen gün" göstergesi ve alta açılan sayım paneli.
 * Her depo ayrı sayılır (Sayım Yap); Genel Sayım Onayı tüm depoların sayacını birlikte sıfırlar.
 * Depo listesi snapshot.locations'tan gelir; sonradan eklenen lokasyonlar otomatik dahil olur.
 */
export function CountStatusMenu() {
  const inv = useInventory();
  const toast = useToast();
  const router = useRouter();
  const panelId = useId();
  const wrapper = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canGeneral = canApproveGeneralCount(inv.activeUser.role);

  const rows: Row[] = useMemo(() => {
    const last = lastCountByLocation(inv.snapshot);
    const now = new Date();
    return inv.locations.map((location) => {
      const record = last.get(location.id);
      return { location, last: record, days: record ? daysSince(record.createdAt, now) : null };
    });
  }, [inv.snapshot, inv.locations]);

  const counted = rows.filter((r) => r.days !== null);
  const freshest = counted.reduce<Row | undefined>((best, r) => (!best || r.days! < best.days! ? r : best), undefined);
  const neverCounted = rows.filter((r) => r.days === null);
  const mostOverdue = rows.reduce<Row | undefined>((worst, r) => {
    if (!worst) return r;
    if (worst.days === null) return worst;
    if (r.days === null) return r;
    return r.days > worst.days ? r : worst;
  }, undefined);
  const attention = rows.some((r) => isOverdue(r.days));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onPointer = (e: PointerEvent) => !wrapper.current?.contains(e.target as Node) && close();
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  function close() {
    setOpen(false);
    setConfirming(false);
    setError(null);
  }

  async function approveAll() {
    setSaving(true);
    setError(null);
    const r = await inv.confirmGeneralCount({ note });
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    toast("success", `Genel Sayım Onayı kaydedildi: ${rows.length} deponun sayacı sıfırlandı.`);
    setConfirming(false);
    setNote("");
    setAttested(false);
  }

  return (
    <div ref={wrapper} className="relative w-full sm:w-auto">
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls={panelId}
        className={cn(
          "flex w-full cursor-pointer items-center gap-3 rounded-lg border bg-white px-3.5 py-2.5 text-left shadow-xs transition-colors hover:bg-slate-50 sm:w-auto sm:min-w-72",
          attention ? "border-amber-300" : "border-slate-200",
          open && "ring-2 ring-brand-600/20",
        )}
      >
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-md", attention ? "bg-amber-50 text-amber-700" : "bg-brand-50 text-brand-700")}>
          <CalendarClock className="size-[18px]" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-semibold tracking-wide text-slate-500 uppercase">Son Sayımdan Geçen Gün</span>
          <span className="flex items-baseline gap-1.5">
            <span className="font-mono text-xl leading-tight font-semibold text-slate-900">{freshest ? freshest.days : "—"}</span>
            <span className="truncate text-xs text-slate-600">
              {freshest ? `gün · son: ${freshest.location.shortName}` : "Henüz sayım kaydı yok"}
            </span>
          </span>
          {attention && mostOverdue && (
            <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-medium text-amber-800">
              <AlertTriangle className="size-3 shrink-0" aria-hidden />
              {neverCounted.length > 1
                ? `${neverCounted.length} depo hiç sayılmadı`
                : mostOverdue.days === null
                  ? `${mostOverdue.location.shortName} hiç sayılmadı`
                  : `En gecikmiş: ${mostOverdue.location.shortName} · ${mostOverdue.days} gün`}
            </span>
          )}
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} aria-hidden />
      </button>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Depo sayım durumu"
          className="count-panel absolute top-full right-0 left-0 z-30 mt-2 origin-top overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg sm:left-auto sm:w-[30rem]"
        >
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Depo Sayım Durumu</p>
            <p className="text-xs text-slate-500">Her depo ayrı sayılır. {COUNT_DUE_DAYS} günü geçen depolar uyarı verir.</p>
          </div>

          <ul className="divide-y divide-slate-100">
            {rows.map(({ location, last, days }) => (
              <li key={location.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
                    <span className="truncate">{location.name}</span>
                    <span className="font-mono text-[11px] font-normal text-slate-500">{location.code}</span>
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {last ? (
                      <>
                        <span className="font-mono text-slate-700">{formatDateTime(last.createdAt)}</span> · {COUNT_KIND_LABEL[last.kind]} · {last.personnelName}
                      </>
                    ) : (
                      "Henüz sayım kaydı yok"
                    )}
                  </p>
                </div>
                <DaysBadge days={days} />
                <Button
                  size="sm"
                  icon={ClipboardCheck}
                  onClick={() => {
                    close();
                    router.push(`/sayim?lokasyon=${encodeURIComponent(location.id)}`);
                  }}
                  aria-label={`${location.name} sayımı yap`}
                >
                  Sayım Yap
                </Button>
              </li>
            ))}
          </ul>

          <div className="space-y-3 border-t border-slate-200 bg-slate-50 px-4 py-3">
            <dl className="grid gap-2 text-xs text-slate-600">
              <div>
                <dt className="inline font-semibold text-slate-800">Sayım Yap: </dt>
                <dd className="inline">deponun fiili adetleri girilir, farklar Sayım Düzeltmesi olarak yazılır ve yalnızca o deponun sayacı sıfırlanır.</dd>
              </div>
              <div>
                <dt className="inline font-semibold text-slate-800">Genel Sayım Onayı: </dt>
                <dd className="inline">stok miktarlarını değiştirmez; {rows.length} deponun kayıtlı miktarlarının fiziksel sayımla doğrulandığını beyan eder ve {rows.length} sayacı birden sıfırlar. Yalnızca Yönetici.</dd>
              </div>
            </dl>

            {!confirming ? (
              <Button
                className="w-full"
                icon={ShieldCheck}
                disabled={!canGeneral}
                title={canGeneral ? undefined : "Genel Sayım Onayı yalnızca Yönetici rolündedir"}
                onClick={() => {
                  setError(null);
                  setConfirming(true);
                }}
              >
                Genel Sayım Onayı{!canGeneral && " · Yalnızca Yönetici"}
              </Button>
            ) : (
              <div className="space-y-3 rounded-md bg-white p-3 ring-1 ring-amber-300">
                <p className="flex gap-2 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                  <span>
                    <strong className="font-semibold">{rows.length} deponun tamamı</strong> için sayım kaydı oluşturulacak ve sayaçlar sıfırlanacak. Stok miktarları
                    değişmez; fark bulunan depo varsa önce o deponun sayımını <strong className="font-semibold">Sayım Yap</strong> ile girin.
                  </span>
                </p>
                <label className="block text-xs font-medium text-slate-700">
                  Onay açıklaması <span className="text-red-600">*</span>
                  <textarea
                    className="input mt-1 min-h-16 text-sm"
                    value={note}
                    maxLength={300}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={`Örn. 2026 yıl sonu genel sayımı — ${rows.length} depo fiziksel olarak sayıldı`}
                  />
                </label>
                <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-700">
                  <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={attested} onChange={(e) => setAttested(e.target.checked)} />
                  {rows.length} deponun fiziksel sayımının yapıldığını ve kayıtlı miktarlarla fark olmadığını onaylıyorum.
                </label>
                {error && (
                  <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200 ring-inset" role="alert">
                    {error}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                    Vazgeç
                  </Button>
                  <Button size="sm" variant="primary" icon={ShieldCheck} disabled={saving || !attested || note.trim().length < 3} onClick={approveAll}>
                    {saving ? "Kaydediliyor…" : `${rows.length} Depoyu Onayla`}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
