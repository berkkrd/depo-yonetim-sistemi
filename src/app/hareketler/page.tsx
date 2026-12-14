"use client";

import { useMemo, useState } from "react";
import { Download, History, Search } from "lucide-react";
import { MovementsTable, movementsCsv } from "@/components/movements-table";
import { useInventory } from "@/components/store";
import { Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { MOVEMENT_LABEL, MOVEMENT_TYPES, type MovementType } from "@/lib/domain/constants";
import { csvFilename, downloadCsv } from "@/lib/domain/csv";
import { formatNumber, matchesQuery, searchKey } from "@/lib/format";

const PAGE = 100;

/** "YYYY-MM-DD" (İstanbul) gün sınırı — ISO karşılaştırması için. */
const dayStart = (d: string) => new Date(`${d}T00:00:00+03:00`).toISOString();
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999+03:00`).toISOString();

export default function MovementsPage() {
  const inv = useInventory();
  const [query, setQuery] = useState("");
  const [type, setType] = useState<MovementType | "">("");
  const [locationId, setLocationId] = useState("");
  const [personnelId, setPersonnelId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(PAGE);

  const filtered = useMemo(() => {
    const fromIso = from ? dayStart(from) : null;
    const toIso = to ? dayEnd(to) : null;
    return inv.snapshot.movements.filter((m) => {
      if (type && m.type !== type) return false;
      if (locationId && m.fromLocationId !== locationId && m.toLocationId !== locationId) return false;
      if (personnelId && m.personnelId !== personnelId) return false;
      if (fromIso && m.createdAt < fromIso) return false;
      if (toIso && m.createdAt > toIso) return false;
      if (query.trim()) {
        const p = inv.productById.get(m.productId);
        return matchesQuery(searchKey(p?.sku, p?.name, p?.brand, p?.model, m.reference, m.note, m.serialNumbers.join(" ")), query);
      }
      return true;
    });
  }, [inv.snapshot.movements, inv.productById, type, locationId, personnelId, from, to, query]);

  const hasFilter = Boolean(query || type || locationId || personnelId || from || to);
  const resetFilters = () => {
    setQuery(""); setType(""); setLocationId(""); setPersonnelId(""); setFrom(""); setTo(""); setLimit(PAGE);
  };

  return (
    <>
      <PageHeader
        title="Hareket Geçmişi"
        description="Değiştirilemez denetim izi. Hatalı kayıtlar silinmez; açıklamalı ters hareketle düzeltilir."
        actions={
          <Button icon={Download} disabled={filtered.length === 0} onClick={() => downloadCsv(csvFilename("hareket-gecmisi"), movementsCsv(inv, filtered))}>
            CSV Dışa Aktar
          </Button>
        }
      />
      <Card>
        <div className="grid gap-2 border-b border-slate-200 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input type="search" className="input pl-9" placeholder="SKU, ürün, seri no, referans, açıklama…" aria-label="Hareketlerde ara" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <select className="input" aria-label="İşlem türü" value={type} onChange={(e) => setType(e.target.value as MovementType | "")}>
            <option value="">Tüm işlemler</option>
            {MOVEMENT_TYPES.map((t) => <option key={t} value={t}>{MOVEMENT_LABEL[t]}</option>)}
          </select>
          <select className="input" aria-label="Lokasyon" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">Tüm lokasyonlar</option>
            {inv.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select className="input lg:col-span-2" aria-label="Personel" value={personnelId} onChange={(e) => setPersonnelId(e.target.value)}>
            <option value="">Tüm personel</option>
            {inv.snapshot.personnel.map((p) => <option key={p.id} value={p.id}>{p.fullName}{p.deletedAt ? " (silindi)" : ""}</option>)}
          </select>
          <label className="flex items-center gap-2 text-xs text-slate-600 sm:col-span-1 lg:col-span-2">
            <span className="w-16 shrink-0">Başlangıç</span>
            <input type="date" className="input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-600 sm:col-span-1 lg:col-span-2">
            <span className="w-16 shrink-0">Bitiş</span>
            <input type="date" className="input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </label>
          <div className="flex items-center justify-between gap-2 sm:col-span-2 lg:col-span-2">
            <span className="text-xs text-slate-600">
              <span className="font-mono font-medium text-slate-900">{formatNumber(filtered.length)}</span> kayıt
            </span>
            {hasFilter && <Button size="sm" variant="ghost" onClick={resetFilters}>Filtreleri temizle</Button>}
          </div>
        </div>
        {filtered.length === 0 ? (
          <EmptyState icon={History} title="Kayıt bulunamadı">Filtreleri değiştirmeyi deneyin.</EmptyState>
        ) : (
          <>
            <MovementsTable movements={filtered.slice(0, limit)} />
            {filtered.length > limit && (
              <div className="border-t border-slate-200 p-3 text-center">
                <Button onClick={() => setLimit((l) => l + PAGE)}>
                  Daha fazla göster ({formatNumber(filtered.length - limit)} kaldı)
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}
