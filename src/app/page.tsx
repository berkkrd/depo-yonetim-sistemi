"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Activity, AlertTriangle, ArrowDownToLine, ArrowRight, Boxes, CircleSlash, ScanBarcode, Truck, Warehouse } from "lucide-react";
import { useActions } from "@/components/actions";
import { CountStatusMenu } from "@/components/count-status";
import { MovementsTable } from "@/components/movements-table";
import { useInventory } from "@/components/store";
import { Badge, Button, Card, CardHeader, EmptyState, Kpi, PageHeader, Segmented, StatusBadge } from "@/components/ui";
import { COUNT_DUE_DAYS, UNIT_LABEL, canMoveStock } from "@/lib/domain/constants";
import { daysSince, lastCountByLocation } from "@/lib/domain/counts";
import { catalogCoverage, categoryOps, locationOps } from "@/lib/domain/overview";
import { stockStatus, totalQuantity } from "@/lib/domain/stock";
import { cn, formatNumber, formatRelative } from "@/lib/format";

export default function DashboardPage() {
  const inv = useInventory();
  const actions = useActions();
  const canMove = canMoveStock(inv.activeUser.role);

  const [categoryMode, setCategoryMode] = useState<"items" | "units">("items");

  const data = useMemo(() => {
    const active = inv.snapshot.products.filter((p) => p.active);
    const rows = active.map((p) => {
      const total = totalQuantity(inv.stockIndex, p.id);
      return { product: p, total, status: stockStatus(p, total) };
    });
    const lastCounts = lastCountByLocation(inv.snapshot);
    const now = new Date();
    const weekAgo = Date.now() - 7 * 86400_000;
    return {
      activeCount: active.length,
      coverage: catalogCoverage(inv.snapshot),
      critical: rows.filter((r) => r.status === "critical"),
      out: rows.filter((r) => r.status === "out"),
      attention: rows.filter((r) => r.status !== "ok").sort((a, b) => (a.status === b.status ? a.total - b.total : a.status === "out" ? -1 : 1)),
      devices: inv.snapshot.serials.filter((s) => s.status === "in_stock").length,
      fieldDevices: inv.snapshot.serials.filter((s) => s.status === "issued").length,
      weekMovements: inv.snapshot.movements.filter((m) => new Date(m.createdAt).getTime() >= weekAgo).length,
      locations: locationOps(inv.snapshot, inv.stockIndex, inv.locations).map((ops) => {
        const last = lastCounts.get(ops.location.id);
        return { ...ops, countDays: last ? daysSince(last.createdAt, now) : null };
      }),
      // Kategori sırası: varsayılanlar saha önceliğiyle, sonradan eklenenler sonda.
      categories: categoryOps(inv.snapshot, inv.stockIndex),
    };
  }, [inv]);

  const maxCategory = Math.max(1, ...data.categories.map((c) => (categoryMode === "items" ? c.items : c.units)));

  return (
    <>
      <PageHeader
        title="Genel Bakış"
        description={`${inv.locations.length} lokasyondaki stok durumu, kritik kalemler ve son hareketler.`}
        actions={<CountStatusMenu />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Aktif Kalem" value={formatNumber(data.activeCount)} icon={Boxes} hint="Katalogdaki aktif ürün kartı" />
        <Kpi
          label="Aktif Seri No / Katalog Kapsamı"
          value={formatNumber(data.devices)}
          icon={ScanBarcode}
          hint={
            <span className="flex flex-wrap items-center gap-1.5">
              <span>
                <span className="font-mono font-medium text-slate-700">{formatNumber(data.coverage.active)}</span> Aktif ·{" "}
                <span className="font-mono font-medium text-slate-700">{formatNumber(data.coverage.inactive)}</span> Pasif
              </span>
              <Badge tone={data.coverage.inactive === 0 ? "green" : "brand"} className="font-mono">%{data.coverage.activePercent} Aktif</Badge>
            </span>
          }
        />
        <Kpi label="Sahadaki Cihaz" value={formatNumber(data.fieldDevices)} icon={Truck} hint="Çıkışı yapılmış seri no'lu cihaz" />
        <Kpi label="Kritik Stok" value={formatNumber(data.critical.length)} icon={AlertTriangle} tone="amber" hint="Toplam ≤ kritik eşik" />
        <Kpi label="Tükendi" value={formatNumber(data.out.length)} icon={CircleSlash} tone="red" hint="Hiçbir lokasyonda yok" />
        <Kpi label="Son 7 Gün" value={formatNumber(data.weekMovements)} icon={Activity} tone="green" hint="Kayıtlı stok hareketi" />
      </div>

      {/* Lokasyonlar — operasyonel durum ve kritik uyarılar */}
      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {data.locations.map(({ location, items, units, meters, devices, critical, out, lastMovementAt, countDays }) => {
          const tracked = items + out;
          const okShare = tracked === 0 ? 0 : ((items - critical) / tracked) * 100;
          const criticalShare = tracked === 0 ? 0 : (critical / tracked) * 100;
          const outShare = tracked === 0 ? 0 : (out / tracked) * 100;
          return (
            <Link
              key={location.id}
              href={`/lokasyonlar/${location.id}`}
              className="group rounded-lg border border-slate-200 bg-white p-4 shadow-xs transition-colors hover:border-brand-300"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-8 place-items-center rounded-md bg-brand-700 text-accent-300">
                    <Warehouse className="size-4" aria-hidden />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{location.name}</p>
                    <p className="font-mono text-[11px] text-slate-500">{location.code}</p>
                  </div>
                </div>
                <ArrowRight className="size-4 text-slate-300 transition-colors group-hover:text-brand-600" aria-hidden />
              </div>

              <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <p className="font-mono text-xl font-semibold text-slate-900">
                  {formatNumber(items)} <span className="font-sans text-sm font-medium text-slate-600">Kalem</span>
                </p>
                {critical > 0 && <Badge tone="amber">{critical} Kritik</Badge>}
                {out > 0 && <Badge tone="red">{out} Tükendi</Badge>}
                {critical === 0 && out === 0 && <Badge tone="green">Uyarı yok</Badge>}
              </div>

              {/* Durum çubuğu: normal · kritik · tükenen kalem yoğunluğu */}
              <div
                className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-slate-100"
                role="img"
                aria-label={`${items - critical} normal, ${critical} kritik, ${out} tükenen kalem`}
              >
                <div className="h-full bg-brand-700" style={{ width: `${okShare}%` }} />
                <div className="h-full bg-amber-500" style={{ width: `${criticalShare}%` }} />
                <div className="h-full bg-red-500" style={{ width: `${outShare}%` }} />
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="text-slate-500">Stok birimi</dt>
                  <dd className="font-mono font-medium text-slate-900">
                    {formatNumber(units)}
                    {meters > 0 && <span className="ml-1 font-normal text-slate-500">+ {formatNumber(meters)} m</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Seri no'lu cihaz</dt>
                  <dd className="font-mono font-medium text-slate-900">{formatNumber(devices)}</dd>
                </div>
              </dl>
              <p className="mt-3 flex flex-wrap gap-x-3 gap-y-0.5 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                <span>
                  Son hareket: <span className="text-slate-700">{lastMovementAt ? formatRelative(lastMovementAt) : "yok"}</span>
                </span>
                <span>
                  Son sayım:{" "}
                  <span className={cn(countDays === null || countDays > COUNT_DUE_DAYS ? "font-medium text-amber-700" : "text-slate-700")}>
                    {countDays === null ? "sayılmadı" : countDays === 0 ? "bugün" : `${countDays} gün`}
                  </span>
                </span>
              </p>
            </Link>
          );
        })}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-5">
        {/* Dikkat gerektiren kalemler */}
        <Card className="xl:col-span-3">
          <CardHeader
            title="Dikkat Gerektiren Kalemler"
            description="Kritik eşiğin altındaki ve tükenen ürünler"
            actions={<Link href="/envanter" className="text-xs font-medium text-brand-700 hover:underline">Envantere git</Link>}
          />
          {data.attention.length === 0 ? (
            <EmptyState icon={Boxes} title="Tüm kalemler eşiğin üzerinde" />
          ) : (
            <ul className="max-h-[26rem] divide-y divide-slate-100 overflow-y-auto">
              {data.attention.map(({ product, total, status }) => (
                <li key={product.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <Link href={`/envanter/${product.id}`} className="block truncate text-sm font-medium text-slate-900 hover:text-brand-700 hover:underline">
                      {product.name}
                    </Link>
                    <p className="truncate font-mono text-[11px] text-slate-500">
                      {product.sku} · {product.brand} {product.model}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-semibold text-slate-900">
                      {formatNumber(total)} <span className="font-sans text-[11px] font-normal text-slate-400">{product.criticalThreshold === null ? "/ eşik yok" : `/ eşik ${product.criticalThreshold}`}</span>
                    </p>
                    <p className="text-[11px] text-slate-500">{UNIT_LABEL[product.unit]}</p>
                  </div>
                  <StatusBadge status={status} />
                  {canMove && (
                    <Button size="sm" variant="ghost" icon={ArrowDownToLine} onClick={() => actions.openMovement("IN", { productId: product.id })} aria-label={`${product.sku} stok girişi`}>
                      <span className="hidden sm:inline">Giriş</span>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Kategori dağılımı — kalem / stok birimi */}
        <Card className="xl:col-span-2">
          <CardHeader
            title="Kategoriye Göre Kalem / Stok Dağılımı"
            description={
              categoryMode === "items"
                ? "Aktif kalem sayısı · yanında stok birimi"
                : "Stok birimi (adet, kutu, makara) · metre ile izlenen kablolar ayrıca"
            }
            actions={
              <Segmented
                label="Dağılım ölçüsü"
                value={categoryMode}
                onChange={setCategoryMode}
                options={[
                  { value: "items", label: "Kalem" },
                  { value: "units", label: "Stok" },
                ]}
              />
            }
          />
          <ul className="space-y-3 p-4">
            {data.categories.map(({ category, label, items, stocked, units, meters }) => {
              const value = categoryMode === "items" ? items : units;
              return (
                <li key={category}>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate text-slate-700">{label}</span>
                    <span className="font-mono whitespace-nowrap text-slate-500" title={`${stocked} kalem stokta`}>
                      <span className={cn(categoryMode === "items" ? "font-semibold text-slate-900" : "text-slate-600")}>{formatNumber(items)} kalem</span>
                      {" · "}
                      <span className={cn(categoryMode === "units" ? "font-semibold text-slate-900" : "text-slate-600")}>{formatNumber(units)} birim</span>
                      {meters > 0 && <span className="text-slate-500"> + {formatNumber(meters)} m</span>}
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100" aria-hidden>
                    <div className="h-full rounded-full bg-accent-500 transition-[width] duration-300" style={{ width: `${(value / maxCategory) * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader
          title="Son Hareketler"
          actions={<Link href="/hareketler" className="text-xs font-medium text-brand-700 hover:underline">Tüm geçmiş</Link>}
        />
        {inv.snapshot.movements.length === 0 ? (
          <EmptyState icon={Activity} title="Henüz hareket yok" />
        ) : (
          <MovementsTable movements={inv.snapshot.movements.slice(0, 8)} />
        )}
      </Card>
    </>
  );
}
