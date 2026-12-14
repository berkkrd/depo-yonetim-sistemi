"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useInventory, type Inventory } from "./store";
import { MovementBadge } from "./ui";
import { MOVEMENT_LABEL, UNIT_LABEL } from "@/lib/domain/constants";
import { toCsv } from "@/lib/domain/csv";
import type { Movement } from "@/lib/domain/types";
import { cn, formatDateTime, formatNumber } from "@/lib/format";

/** Hareketin stok etkisi işareti: giriş +, çıkış −, transfer ⇄, düzeltme hedef/kaynağa göre. */
function signed(m: Movement): string {
  if (m.type === "TRANSFER") return formatNumber(m.quantity);
  const plus = m.toLocationId !== null;
  return `${plus ? "+" : "−"}${formatNumber(m.quantity)}`;
}

export function movementsCsv(inv: Inventory, movements: Movement[]): string {
  const loc = (id: string | null) => (id ? (inv.locationById.get(id)?.name ?? "") : "");
  return toCsv(
    ["Tarih", "İşlem", "SKU", "Ürün", "Miktar", "Birim", "Kaynak", "Hedef", "Seri Numaraları", "İşlemi Yapan", "Referans", "Açıklama"],
    movements.map((m) => {
      const p = inv.productById.get(m.productId);
      return [
        formatDateTime(m.createdAt), MOVEMENT_LABEL[m.type], p?.sku, p?.name, m.quantity,
        p ? UNIT_LABEL[p.unit] : "", loc(m.fromLocationId), loc(m.toLocationId), m.serialNumbers.join(", "),
        m.personnelName, m.reference, m.note,
      ];
    }),
  );
}

export function MovementsTable({ movements, hideProduct = false }: { movements: Movement[]; hideProduct?: boolean }) {
  const inv = useInventory();
  const [expanded, setExpanded] = useState<string | null>(null);
  const locName = (id: string | null) => (id ? (inv.locationById.get(id)?.shortName ?? "?") : null);

  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="table-base">
          <thead>
            <tr>
              <th>Tarih</th>
              <th>İşlem</th>
              {!hideProduct && <th>Ürün</th>}
              <th className="text-right">Miktar</th>
              <th>Lokasyon</th>
              <th>İşlemi Yapan</th>
              <th>Referans / Açıklama</th>
            </tr>
          </thead>
          <tbody>
            {movements.map((m) => {
              const p = inv.productById.get(m.productId);
              const isOpen = expanded === m.id;
              return (
                <tr key={m.id}>
                  <td className="font-mono text-xs whitespace-nowrap text-slate-600">{formatDateTime(m.createdAt)}</td>
                  <td><MovementBadge type={m.type} /></td>
                  {!hideProduct && (
                    <td className="max-w-[18rem]">
                      {p ? (
                        <Link href={`/envanter/${p.id}`} className="block truncate text-slate-900 hover:text-brand-700 hover:underline">
                          <span className="mr-1.5 font-mono text-xs text-slate-500">{p.sku}</span>
                          {p.name}
                        </Link>
                      ) : (
                        <span className="text-slate-400">Silinmiş ürün</span>
                      )}
                    </td>
                  )}
                  <td className="text-right whitespace-nowrap">
                    <span className={cn("font-mono font-semibold", m.type === "TRANSFER" ? "text-brand-700" : m.toLocationId ? "text-emerald-700" : "text-red-700")}>
                      {signed(m)}
                    </span>
                    {m.serialNumbers.length > 0 && (
                      <button
                        type="button"
                        className="ml-2 cursor-pointer text-xs text-brand-700 hover:underline"
                        aria-expanded={isOpen}
                        onClick={() => setExpanded(isOpen ? null : m.id)}
                      >
                        {isOpen ? "Gizle" : "Seri no"}
                      </button>
                    )}
                    {isOpen && (
                      <div className="mt-1 max-w-56 text-left font-mono text-[11px] leading-relaxed whitespace-normal text-slate-600">
                        {m.serialNumbers.join(", ")}
                      </div>
                    )}
                  </td>
                  <td className="text-xs whitespace-nowrap text-slate-700">
                    <LocationFlow from={locName(m.fromLocationId)} to={locName(m.toLocationId)} />
                  </td>
                  <td className="text-xs whitespace-nowrap text-slate-700">{m.personnelName}</td>
                  <td className="max-w-[20rem] text-xs text-slate-600">
                    {m.reference && <span className="mr-1.5 font-mono text-slate-800">{m.reference}</span>}
                    <span className="line-clamp-2">{m.note}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-slate-100 md:hidden">
        {movements.map((m) => {
          const p = inv.productById.get(m.productId);
          return (
            <li key={m.id} className="space-y-1.5 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <MovementBadge type={m.type} />
                <span className="font-mono text-[11px] text-slate-500">{formatDateTime(m.createdAt)}</span>
              </div>
              {!hideProduct && p && (
                <Link href={`/envanter/${p.id}`} className="block font-medium text-slate-900">
                  <span className="mr-1 font-mono text-xs text-slate-500">{p.sku}</span>
                  {p.name}
                </Link>
              )}
              <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                <LocationFlow from={locName(m.fromLocationId)} to={locName(m.toLocationId)} />
                <span className="font-mono font-semibold text-slate-900">{signed(m)}</span>
              </div>
              {m.serialNumbers.length > 0 && <p className="font-mono text-[11px] break-all text-slate-500">{m.serialNumbers.join(", ")}</p>}
              <p className="text-xs text-slate-500">
                {m.personnelName}
                {m.reference && ` · ${m.reference}`}
                {m.note && ` · ${m.note}`}
              </p>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function LocationFlow({ from, to }: { from: string | null; to: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {from && <span>{from}</span>}
      {from && to && <ArrowRight className="size-3 text-slate-400" aria-label="→" />}
      {to && <span className={cn(from && "font-medium text-slate-900")}>{to}</span>}
    </span>
  );
}
