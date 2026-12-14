"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowDownToLine, ArrowLeft, ClipboardCheck, Cpu, MapPinOff, Boxes } from "lucide-react";
import { useActions } from "@/components/actions";
import { InventoryTable } from "@/components/inventory-table";
import { MovementsTable } from "@/components/movements-table";
import { useInventory } from "@/components/store";
import { Button, Card, CardHeader, EmptyState, Kpi, PageHeader } from "@/components/ui";
import { canMoveStock } from "@/lib/domain/constants";
import { locationOps } from "@/lib/domain/overview";
import { formatNumber } from "@/lib/format";

export default function LocationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const inv = useInventory();
  const actions = useActions();
  const location = inv.locationById.get(id);

  const stats = useMemo(() => {
    const loc = inv.locationById.get(id);
    const ops = loc ? locationOps(inv.snapshot, inv.stockIndex, [loc])[0] : undefined;
    return {
      items: ops?.items ?? 0,
      units: ops?.units ?? 0,
      meters: ops?.meters ?? 0,
      critical: ops?.critical ?? 0,
      out: ops?.out ?? 0,
      devices: ops?.devices ?? 0,
      movements: inv.snapshot.movements.filter((m) => m.fromLocationId === id || m.toLocationId === id).slice(0, 10),
    };
  }, [inv, id]);

  if (!location) {
    return (
      <Card>
        <EmptyState icon={MapPinOff} title="Lokasyon bulunamadı">
          <Link href="/lokasyonlar" className="text-brand-700 hover:underline">Lokasyonlara dön</Link>
        </EmptyState>
      </Card>
    );
  }

  return (
    <>
      <Link href="/lokasyonlar" className="mb-3 inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft className="size-4" aria-hidden /> Lokasyonlar
      </Link>
      <PageHeader
        title={location.name}
        description={location.description ?? undefined}
        actions={
          canMoveStock(inv.activeUser.role) && (
            <>
              <Link href="/sayim" className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-800 shadow-xs hover:bg-slate-50">
                <ClipboardCheck className="size-4" aria-hidden /> Sayım
              </Link>
              <Button variant="primary" icon={ArrowDownToLine} onClick={() => actions.openMovement("IN", { locationId: location.id })}>
                Bu Lokasyona Giriş
              </Button>
            </>
          )
        }
      />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Kpi label="Stoktaki Kalem" value={formatNumber(stats.items)} icon={Boxes} hint={`${formatNumber(stats.units)} stok birimi${stats.meters > 0 ? ` + ${formatNumber(stats.meters)} m` : ""}`} />
        <Kpi
          label="Kritik / Tükendi"
          value={`${stats.critical} / ${stats.out}`}
          icon={AlertTriangle}
          tone={stats.out > 0 ? "red" : stats.critical > 0 ? "amber" : "green"}
          hint="Toplam stok eşikte/altında · bu depoda tükenen"
        />
        <Kpi label="Seri No'lu Cihaz" value={formatNumber(stats.devices)} icon={Cpu} />
      </div>
      <InventoryTable fixedLocationId={location.id} csvBase={`lokasyon-${location.code.toLowerCase()}`} />
      <Card className="mt-5">
        <CardHeader
          title="Bu Lokasyondaki Son Hareketler"
          actions={<Link href="/hareketler" className="text-xs font-medium text-brand-700 hover:underline">Tüm geçmiş</Link>}
        />
        {stats.movements.length === 0 ? <EmptyState icon={Boxes} title="Hareket yok" /> : <MovementsTable movements={stats.movements} />}
      </Card>
    </>
  );
}
