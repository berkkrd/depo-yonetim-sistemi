"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PackagePlus } from "lucide-react";
import { useActions } from "@/components/actions";
import { InventoryTable } from "@/components/inventory-table";
import { useInventory } from "@/components/store";
import { Button, PageHeader } from "@/components/ui";
import { canManageCatalog } from "@/lib/domain/constants";

export default function InventoryPage() {
  const inv = useInventory();
  const actions = useActions();
  return (
    <>
      <PageHeader
        title="Envanter"
        description="Ürün × lokasyon stok matrisi. Kritik durum, tüm lokasyonların toplamına göre hesaplanır."
        actions={
          canManageCatalog(inv.activeUser.role) && (
            <Button variant="primary" icon={PackagePlus} onClick={() => actions.openProduct()}>Yeni Kalem</Button>
          )
        }
      />
      <Suspense>
        <InventoryWithQuery />
      </Suspense>
    </>
  );
}

function InventoryWithQuery() {
  const q = useSearchParams().get("q") ?? "";
  // Üst bardan yeni arama gelince tablo yeni sorguyla baştan kurulur.
  return <InventoryTable key={q} initialQuery={q} />;
}
