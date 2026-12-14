"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowDownToLine, ArrowLeft, ArrowRightLeft, ArrowUpFromLine, Download, History, PackageX, Pencil, Search } from "lucide-react";
import { useActions } from "@/components/actions";
import { MovementsTable, movementsCsv } from "@/components/movements-table";
import { useInventory } from "@/components/store";
import { Badge, Button, Card, CardHeader, EmptyState, Segmented, StatusBadge } from "@/components/ui";
import { SERIAL_STATUS_LABEL, UNIT_LABEL, canManageCatalog, canMoveStock } from "@/lib/domain/constants";
import { csvFilename, downloadCsv } from "@/lib/domain/csv";
import { quantityAt, stockStatus, totalQuantity } from "@/lib/domain/stock";
import { cn, formatDateTime, formatNumber, formatRelative } from "@/lib/format";

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const inv = useInventory();
  const actions = useActions();
  const product = inv.productById.get(id);
  const [serialFilter, setSerialFilter] = useState<"in_stock" | "issued" | "all">("in_stock");
  const [serialQuery, setSerialQuery] = useState("");

  const movements = useMemo(() => inv.snapshot.movements.filter((m) => m.productId === id), [inv.snapshot.movements, id]);
  const serials = useMemo(
    () => inv.snapshot.serials.filter((s) => s.productId === id).sort((a, b) => a.serialNumber.localeCompare(b.serialNumber)),
    [inv.snapshot.serials, id],
  );

  if (!product) {
    return (
      <Card>
        <EmptyState icon={PackageX} title="Ürün bulunamadı">
          <Link href="/envanter" className="text-brand-700 hover:underline">Envantere dön</Link>
        </EmptyState>
      </Card>
    );
  }

  const total = totalQuantity(inv.stockIndex, product.id);
  const status = stockStatus(product, total);
  const unit = UNIT_LABEL[product.unit].toLocaleLowerCase("tr-TR");
  const canMove = canMoveStock(inv.activeUser.role);
  const maxQty = Math.max(1, ...inv.locations.map((l) => quantityAt(inv.stockIndex, product.id, l.id)));
  const visibleSerials = serials.filter(
    (s) => (serialFilter === "all" || s.status === serialFilter) && s.serialNumber.includes(serialQuery.trim().toUpperCase()),
  );

  return (
    <>
      <Link href="/envanter" className="mb-3 inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft className="size-4" aria-hidden /> Envanter
      </Link>

      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm text-slate-500">{product.sku}</span>
            <StatusBadge status={status} />
            {product.isSerialized && <Badge tone="brand">Seri takipli</Badge>}
            {!product.active && <Badge>Pasif</Badge>}
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{product.name}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {[product.brand, product.model].filter(Boolean).join(" · ")} · {inv.categoryLabel(product.category)}
          </p>
          {product.description && <p className="mt-2 max-w-3xl text-sm text-slate-600">{product.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {canMove && (
            <>
              <Button icon={ArrowDownToLine} disabled={!product.active} onClick={() => actions.openMovement("IN", { productId: product.id })}>Giriş</Button>
              <Button icon={ArrowUpFromLine} disabled={total === 0} onClick={() => actions.openMovement("OUT", { productId: product.id })}>Çıkış</Button>
              <Button icon={ArrowRightLeft} disabled={total === 0 || !product.active} onClick={() => actions.openMovement("TRANSFER", { productId: product.id })}>Transfer</Button>
            </>
          )}
          {canManageCatalog(inv.activeUser.role) && (
            <Button variant="primary" icon={Pencil} onClick={() => actions.openProduct(product.id)}>Kartı Düzenle</Button>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Toplam Stok", value: `${formatNumber(total)} ${unit}` },
          { label: "Kritik Eşik", value: product.criticalThreshold === null ? "Uyarı kapalı" : `${formatNumber(product.criticalThreshold)} ${unit}` },
          {
            label: "Bulunduğu Depo",
            value: `${inv.locations.filter((l) => quantityAt(inv.stockIndex, product.id, l.id) > 0).length} / ${inv.locations.length}`,
          },
          { label: "Son Hareket", value: movements[0] ? formatRelative(movements[0].createdAt) : "—" },
        ].map((s) => (
          <Card key={s.label} className="p-4">
            <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{s.label}</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-slate-900">{s.value}</dd>
          </Card>
        ))}
      </dl>

      <div className={cn("mt-5 grid gap-5", product.isSerialized && "xl:grid-cols-2")}>
        <Card>
          <CardHeader title="Lokasyon Dağılımı" />
          <ul className="divide-y divide-slate-100">
            {inv.locations.map((l) => {
              const q = quantityAt(inv.stockIndex, product.id, l.id);
              return (
                <li key={l.id} className="flex items-center gap-4 px-4 py-3">
                  <Link href={`/lokasyonlar/${l.id}`} className="w-40 shrink-0 text-sm text-slate-800 hover:text-brand-700 hover:underline">{l.name}</Link>
                  <div className="h-2 flex-1 rounded-full bg-slate-100" aria-hidden>
                    <div className="h-full rounded-full bg-brand-600" style={{ width: `${(q / maxQty) * 100}%` }} />
                  </div>
                  <span className={cn("w-20 text-right font-mono text-sm font-semibold", q === 0 ? "text-slate-300" : "text-slate-900")}>
                    {formatNumber(q)}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>

        {product.isSerialized && (
          <Card>
            <CardHeader
              title="Seri Numaraları"
              description={`${serials.filter((s) => s.status === "in_stock").length} stokta · ${serials.filter((s) => s.status === "issued").length} çıkışı yapıldı`}
            />
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
              <Segmented
                label="Seri durumu"
                value={serialFilter}
                onChange={setSerialFilter}
                options={[
                  { value: "in_stock", label: "Stokta" },
                  { value: "issued", label: "Çıkışı yapılan" },
                  { value: "all", label: "Tümü" },
                ]}
              />
              <div className="relative min-w-40 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
                <input className="input h-8 pl-8 font-mono text-xs uppercase placeholder:font-sans placeholder:normal-case" placeholder="Seri no ara" aria-label="Seri numarası ara" value={serialQuery} onChange={(e) => setSerialQuery(e.target.value)} />
              </div>
            </div>
            {visibleSerials.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">Kayıt yok.</p>
            ) : (
              <div className="max-h-80 overflow-y-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Seri No</th>
                      <th>Durum</th>
                      <th>Lokasyon</th>
                      <th>Son İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSerials.map((s) => (
                      <tr key={s.id}>
                        <td className="font-mono text-xs text-slate-900">{s.serialNumber}</td>
                        <td><Badge tone={s.status === "in_stock" ? "green" : "slate"}>{SERIAL_STATUS_LABEL[s.status]}</Badge></td>
                        <td className="text-xs text-slate-700">{s.locationId ? inv.locationById.get(s.locationId)?.name : "—"}</td>
                        <td className="font-mono text-[11px] whitespace-nowrap text-slate-500">{formatDateTime(s.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>

      <Card className="mt-5">
        <CardHeader
          title="Hareket Geçmişi"
          description={`${movements.length} kayıt`}
          actions={
            <Button size="sm" icon={Download} disabled={movements.length === 0} onClick={() => downloadCsv(csvFilename(`hareketler-${product.sku}`), movementsCsv(inv, movements))}>
              CSV
            </Button>
          }
        />
        {movements.length === 0 ? (
          <EmptyState icon={History} title="Bu ürün için hareket yok" />
        ) : (
          <MovementsTable movements={movements} hideProduct />
        )}
      </Card>
    </>
  );
}
