"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDownToLine, ArrowRightLeft, ArrowUpFromLine, Download, PackageSearch, Search, Tag } from "lucide-react";
import { useActions } from "./actions";
import { useInventory } from "./store";
import { Badge, Button, Card, EmptyState, Segmented, StatusBadge } from "./ui";
import { UNIT_LABEL, canMoveStock } from "@/lib/domain/constants";
import { csvFilename, downloadCsv, toCsv } from "@/lib/domain/csv";
import { STOCK_STATUS_LABEL, quantityAt, stockStatus, totalQuantity, type StockStatus } from "@/lib/domain/stock";
import type { Product } from "@/lib/domain/types";
import { cn, formatNumber, matchesQuery, searchKey } from "@/lib/format";

type StatusFilter = "all" | StockStatus;
type SortKey = "sku" | "name" | "total" | "status";

export interface InventoryRow {
  product: Product;
  byLocation: number[];
  total: number;
  /** Lokasyon sayfasında o lokasyonun adedi; aksi halde toplam. */
  scoped: number;
  status: StockStatus;
}

const STATUS_RANK: Record<StockStatus, number> = { out: 0, critical: 1, ok: 2 };

export function InventoryTable({
  fixedLocationId,
  initialQuery = "",
  csvBase = "envanter",
}: {
  fixedLocationId?: string;
  initialQuery?: string;
  csvBase?: string;
}) {
  const inv = useInventory();
  const actions = useActions();
  const canMove = canMoveStock(inv.activeUser.role);

  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState("");
  const [locationId, setLocationId] = useState(fixedLocationId ?? "");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [showInactive, setShowInactive] = useState(false);
  const [sort, setSort] = useState<SortKey>(fixedLocationId ? "name" : "sku");

  const rows = useMemo<InventoryRow[]>(() => {
    return inv.snapshot.products.map((product) => {
      const byLocation = inv.locations.map((l) => quantityAt(inv.stockIndex, product.id, l.id));
      const total = totalQuantity(inv.stockIndex, product.id);
      const scoped = locationId ? quantityAt(inv.stockIndex, product.id, locationId) : total;
      return { product, byLocation, total, scoped, status: stockStatus(product, total) };
    });
  }, [inv.snapshot.products, inv.locations, inv.stockIndex, locationId]);

  // Durum sayıları, durum filtresi dışındaki filtrelerden sonra hesaplanır.
  const base = useMemo(
    () =>
      rows.filter(
        (r) =>
          (showInactive || r.product.active) &&
          (!category || r.product.category === category) &&
          (!locationId || r.scoped > 0) &&
          matchesQuery(searchKey(r.product.sku, r.product.name, r.product.brand, r.product.model), query),
      ),
    [rows, showInactive, category, locationId, query],
  );
  const counts = useMemo(() => {
    const c = { all: base.length, ok: 0, critical: 0, out: 0 };
    for (const r of base) c[r.status]++;
    return c;
  }, [base]);

  const visible = useMemo(() => {
    const list = base.filter((r) => status === "all" || r.status === status);
    const collator = new Intl.Collator("tr-TR", { numeric: true });
    const compare: Record<SortKey, (a: InventoryRow, b: InventoryRow) => number> = {
      sku: (a, b) => collator.compare(a.product.sku, b.product.sku),
      name: (a, b) => collator.compare(a.product.name, b.product.name),
      total: (a, b) => b.scoped - a.scoped,
      status: (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || collator.compare(a.product.sku, b.product.sku),
    };
    return list.sort(compare[sort]);
  }, [base, status, sort]);

  const visibleCritical = visible.filter((r) => r.status === "critical").length;
  const visibleOut = visible.filter((r) => r.status === "out").length;
  const fixedLocation = fixedLocationId ? inv.locationById.get(fixedLocationId) : undefined;

  function exportCsv() {
    const locationHeaders = fixedLocation ? [fixedLocation.name] : inv.locations.map((l) => l.name);
    const headers = [
      "SKU", "Ürün", "Marka", "Model", "Kategori", "Birim", ...locationHeaders, "Toplam (tüm lokasyonlar)",
      "Kritik Eşik", "Durum", "Seri Takibi", "Aktif",
    ];
    const data = visible.map((r) => [
      r.product.sku, r.product.name, r.product.brand, r.product.model, inv.categoryLabel(r.product.category),
      UNIT_LABEL[r.product.unit], ...(fixedLocation ? [r.scoped] : r.byLocation), r.total, r.product.criticalThreshold ?? "",
      STOCK_STATUS_LABEL[r.status], r.product.isSerialized ? "Evet" : "Hayır",
      r.product.active ? "Evet" : "Hayır",
    ]);
    downloadCsv(csvFilename(csvBase), toCsv(headers, data));
  }

  const rowActions = (r: InventoryRow) =>
    canMove && (
      <div className="flex justify-end gap-1">
        <IconAction label="Stok girişi" icon={ArrowDownToLine} disabled={!r.product.active} onClick={() => actions.openMovement("IN", { productId: r.product.id, locationId: fixedLocationId })} />
        <IconAction label="Stok çıkışı" icon={ArrowUpFromLine} disabled={r.scoped === 0} onClick={() => actions.openMovement("OUT", { productId: r.product.id, locationId: fixedLocationId })} />
        <IconAction label="Transfer" icon={ArrowRightLeft} disabled={r.scoped === 0 || !r.product.active} onClick={() => actions.openMovement("TRANSFER", { productId: r.product.id, locationId: fixedLocationId })} />
      </div>
    );

  return (
    <Card>
      {/* Filtreler */}
      <div className="flex flex-col gap-3 border-b border-slate-200 p-3 sm:p-4">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              type="search"
              className="input pl-9"
              placeholder="SKU, ürün, marka, model…"
              aria-label="Envanterde ara"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <select className="input sm:w-52" aria-label="Kategori" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Tüm kategoriler</option>
              {inv.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
            {!fixedLocationId && (
              <select className="input sm:w-48" aria-label="Lokasyon" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">Tüm lokasyonlar</option>
                {inv.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            )}
            <select className="input sm:w-44" aria-label="Sıralama" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              <option value="sku">Sırala: SKU</option>
              <option value="name">Sırala: Ürün adı</option>
              <option value="status">Sırala: Önce kritik</option>
              <option value="total">Sırala: Miktar</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="max-w-full overflow-x-auto">
            <Segmented
              label="Stok durumu"
              value={status}
              onChange={setStatus}
              options={[
                { value: "all", label: "Tümü", count: counts.all },
                { value: "ok", label: "Normal", count: counts.ok },
                { value: "critical", label: "Kritik", count: counts.critical },
                { value: "out", label: "Tükendi", count: counts.out },
              ]}
            />
          </div>
          <div className="flex items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" className="size-4 accent-brand-700" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
              Pasifleri göster
            </label>
            <Button size="sm" icon={Download} onClick={exportCsv} disabled={visible.length === 0}>CSV</Button>
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState icon={PackageSearch} title="Eşleşen kalem yok">Filtreleri değiştirin veya aramayı temizleyin.</EmptyState>
      ) : (
        <>
          {/* Masaüstü tablo */}
          <div className="hidden max-h-[70vh] overflow-auto md:block">
            <table className="table-base">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Ürün</th>
                  <th className="hidden 2xl:table-cell">Kategori</th>
                  {fixedLocation ? (
                    <th className="text-right">{fixedLocation.shortName}</th>
                  ) : (
                    inv.locations.map((l) => (
                      <th key={l.id} className={cn("text-right", locationId === l.id && "text-brand-700")} title={l.name}>
                        {l.shortName}
                      </th>
                    ))
                  )}
                  <th className="text-right">Toplam</th>
                  <th>Durum</th>
                  {canMove && <th className="text-right"><span className="sr-only">İşlemler</span></th>}
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.product.id} className={cn(!r.product.active && "opacity-60")}>
                    <td className="font-mono text-xs whitespace-nowrap text-slate-600">{r.product.sku}</td>
                    <td className="max-w-[22rem]">
                      <Link href={`/envanter/${r.product.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {r.product.name}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-500">
                        {[r.product.brand, r.product.model].filter(Boolean).join(" · ")}
                        {r.product.isSerialized && <Tag className="size-3 shrink-0 text-brand-600" aria-label="Seri takipli" />}
                        {!r.product.active && <Badge>Pasif</Badge>}
                      </div>
                    </td>
                    <td className="hidden text-xs whitespace-nowrap text-slate-600 2xl:table-cell">{inv.categoryLabel(r.product.category)}</td>
                    {fixedLocation ? (
                      <QtyCell value={r.scoped} />
                    ) : (
                      r.byLocation.map((q, i) => <QtyCell key={inv.locations[i]!.id} value={q} highlight={locationId === inv.locations[i]!.id} />)
                    )}
                    <td className="text-right font-mono font-semibold whitespace-nowrap text-slate-900">
                      {formatNumber(r.total)}
                      <span className="ml-1 font-sans text-[11px] font-normal text-slate-400">{UNIT_LABEL[r.product.unit].toLocaleLowerCase("tr-TR")}</span>
                    </td>
                    <td><StatusBadge status={r.status} /></td>
                    {canMove && <td>{rowActions(r)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobil kartlar */}
          <ul className="divide-y divide-slate-100 md:hidden">
            {visible.map((r) => (
              <li key={r.product.id} className={cn("p-3", !r.product.active && "opacity-60")}>
                <div className="flex items-start justify-between gap-3">
                  <Link href={`/envanter/${r.product.id}`} className="min-w-0">
                    <p className="font-mono text-[11px] text-slate-500">{r.product.sku}</p>
                    <p className="text-sm font-medium text-slate-900">{r.product.name}</p>
                    <p className="truncate text-xs text-slate-500">{[r.product.brand, r.product.model].filter(Boolean).join(" · ")}</p>
                  </Link>
                  <StatusBadge status={r.status} />
                </div>
                <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1 text-center">
                  {(fixedLocation ? [fixedLocation] : inv.locations).map((l, i) => {
                    const q = fixedLocation ? r.scoped : r.byLocation[i]!;
                    return (
                      <div key={l.id} className="rounded bg-slate-50 px-1 py-1.5">
                        <p className="truncate text-[10px] text-slate-500">{l.shortName}</p>
                        <p className={cn("font-mono text-sm font-medium", q === 0 ? "text-slate-300" : "text-slate-900")}>{formatNumber(q)}</p>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <p className="text-xs text-slate-600">
                    Toplam <span className="font-mono font-semibold text-slate-900">{formatNumber(r.total)}</span> {UNIT_LABEL[r.product.unit].toLocaleLowerCase("tr-TR")}
                  </p>
                  {rowActions(r)}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
        <span>
          <span className="font-mono font-medium text-slate-900">{visible.length}</span> kalem gösteriliyor
        </span>
        <span>
          Kritik: <span className={cn("font-mono font-medium", visibleCritical > 0 ? "text-amber-700" : "text-slate-900")}>{visibleCritical}</span>
          {" · "}
          Tükendi: <span className={cn("font-mono font-medium", visibleOut > 0 ? "text-red-700" : "text-slate-900")}>{visibleOut}</span>
        </span>
      </div>
    </Card>
  );
}

function QtyCell({ value, highlight }: { value: number; highlight?: boolean }) {
  return (
    <td className={cn("text-right font-mono whitespace-nowrap", value === 0 ? "text-slate-300" : "text-slate-800", highlight && "bg-brand-50/60")}>
      {formatNumber(value)}
    </td>
  );
}

function IconAction({
  label,
  icon: Icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: typeof ArrowDownToLine;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="grid size-8 cursor-pointer place-items-center rounded-md text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
