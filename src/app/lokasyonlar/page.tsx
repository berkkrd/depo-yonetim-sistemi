"use client";

import { useMemo } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Plus, Warehouse } from "lucide-react";
import { useActions } from "@/components/actions";
import { useInventory } from "@/components/store";
import { Button, Card, PageHeader } from "@/components/ui";
import { canManageLocations } from "@/lib/domain/constants";
import { locationOps } from "@/lib/domain/overview";
import { cn, formatNumber, formatRelative } from "@/lib/format";

export default function LocationsPage() {
  const inv = useInventory();
  const actions = useActions();
  const summaries = useMemo(
    () =>
      locationOps(inv.snapshot, inv.stockIndex, inv.locations).map((ops) => ({
        ...ops,
        last: inv.snapshot.movements.find((m) => m.fromLocationId === ops.location.id || m.toLocationId === ops.location.id),
      })),
    [inv],
  );

  return (
    <>
      <PageHeader
        title="Lokasyonlar"
        description={`${inv.locations.length} lokasyon: ${inv.locations.map((l) => l.shortName).join(", ")}.`}
        actions={
          canManageLocations(inv.activeUser.role) && (
            <Button variant="primary" icon={Plus} onClick={() => actions.openLocation()}>Yeni Lokasyon Ekle</Button>
          )
        }
      />
      <div className="grid gap-4 md:grid-cols-2">
        {summaries.map(({ location, items, units, meters, critical, out, devices, last }) => (
          <Card key={location.id} className="flex flex-col">
            <div className="flex items-start gap-3 border-b border-slate-200 p-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-md bg-brand-700 text-accent-300">
                <Warehouse className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-slate-900">{location.name}</h2>
                <p className="text-sm text-slate-500">{location.description}</p>
              </div>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">{location.code}</span>
            </div>
            <dl className="grid grid-cols-3 divide-x divide-slate-100 text-center">
              <div className="p-4">
                <dt className="text-xs text-slate-500">Stoktaki kalem</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-slate-900">{formatNumber(items)}</dd>
                <dd className="text-[11px] text-slate-500">
                  {formatNumber(units)} birim{meters > 0 && ` + ${formatNumber(meters)} m`}
                </dd>
              </div>
              <div className="p-4">
                <dt className="text-xs text-slate-500">Kritik / Tükendi</dt>
                <dd className={cn("mt-1 font-mono text-base font-semibold", out > 0 ? "text-red-700" : critical > 0 ? "text-amber-700" : "text-slate-900")}>
                  {critical} / {out}
                </dd>
              </div>
              <div className="p-4">
                <dt className="text-xs text-slate-500">Seri no'lu cihaz</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-slate-900">{formatNumber(devices)}</dd>
              </div>
            </dl>
            <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs">
              <span className="text-slate-500">
                {last ? <>Son hareket: <span className="text-slate-700">{formatRelative(last.createdAt)}</span></> : (
                  <span className="inline-flex items-center gap-1"><AlertTriangle className="size-3.5" aria-hidden /> Henüz hareket yok</span>
                )}
              </span>
              <Link href={`/lokasyonlar/${location.id}`} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
                Stok listesi <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
