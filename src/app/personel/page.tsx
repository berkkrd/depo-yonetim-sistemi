"use client";

import { KeyRound, Pencil, Trash2, UserPlus } from "lucide-react";
import { useActions } from "@/components/actions";
import { useInventory } from "@/components/store";
import { Badge, Button, Card, PageHeader } from "@/components/ui";
import { deleteBlocker, livePersonnel } from "@/lib/domain/accounts";
import { ROLE_LABEL, canManagePersonnel, type Role } from "@/lib/domain/constants";
import { cn, formatNumber } from "@/lib/format";

const ROLE_TONE: Record<Role, "brand" | "green" | "slate"> = { admin: "brand", warehouse: "green", viewer: "slate" };

export default function PersonnelPage() {
  const inv = useInventory();
  const actions = useActions();
  const canManage = canManagePersonnel(inv.activeUser.role);
  const movementCount = new Map<string, number>();
  for (const m of inv.snapshot.movements) movementCount.set(m.personnelId, (movementCount.get(m.personnelId) ?? 0) + 1);
  const people = livePersonnel(inv.snapshot).sort((a, b) => Number(b.active) - Number(a.active) || a.fullName.localeCompare(b.fullName, "tr-TR"));
  const deletedCount = inv.snapshot.personnel.length - people.length;
  const withoutLogin = people.filter((p) => p.active && !p.hasLogin).length;

  return (
    <>
      <PageHeader
        title="Personel ve Kullanıcılar"
        description="Her işlem giriş yapan kullanıcı adına kaydedilir. Silinen kullanıcı giriş yapamaz; geçmiş kayıtlarda adı korunur."
        actions={canManage && <Button variant="primary" icon={UserPlus} onClick={() => actions.openPersonnel()}>Kullanıcı Ekle</Button>}
      />
      {withoutLogin > 0 && (
        <p className="mb-3 flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200 ring-inset">
          <KeyRound className="size-4 shrink-0 text-amber-600" aria-hidden />
          {withoutLogin} aktif kaydın giriş hesabı yok. Düzenle ile kullanıcı adı ve şifre belirleyerek giriş yapabilmelerini sağlayın.
        </p>
      )}
      <Card>
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Ad Soyad</th>
                <th>Kullanıcı Adı</th>
                <th className="hidden lg:table-cell">E-posta</th>
                <th>Rol</th>
                <th>Durum</th>
                <th className="hidden text-right sm:table-cell">Hareket</th>
                {canManage && <th><span className="sr-only">İşlemler</span></th>}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const blocker = deleteBlocker(inv.snapshot, p.id, inv.activeUser.id);
                return (
                  <tr key={p.id} className={cn(!p.active && "opacity-60")}>
                    <td className="font-medium text-slate-900">
                      {p.fullName}
                      {p.id === inv.activeUser.id && <Badge tone="sky" className="ml-2">Siz</Badge>}
                      {p.title && <span className="block text-xs font-normal text-slate-500">{p.title}</span>}
                    </td>
                    <td className="font-mono text-xs text-slate-700">
                      {p.username ?? "—"}
                      {!p.hasLogin && <Badge tone="amber" className="ml-1.5 font-sans">Giriş yok</Badge>}
                    </td>
                    <td className="hidden text-slate-600 lg:table-cell">{p.email ?? "—"}</td>
                    <td><Badge tone={ROLE_TONE[p.role]}>{ROLE_LABEL[p.role]}</Badge></td>
                    <td>{p.active ? <Badge tone="green">Aktif</Badge> : <Badge>Pasif</Badge>}</td>
                    <td className="hidden text-right font-mono text-slate-700 sm:table-cell">{formatNumber(movementCount.get(p.id) ?? 0)}</td>
                    {canManage && (
                      <td className="text-right whitespace-nowrap">
                        <Button size="sm" variant="ghost" icon={Pencil} onClick={() => actions.openPersonnel(p.id)} aria-label={`${p.fullName} düzenle`}>
                          <span className="hidden sm:inline">Düzenle</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Trash2}
                          className="text-red-700 hover:bg-red-50"
                          disabled={!!blocker}
                          title={blocker ?? undefined}
                          onClick={() => actions.openDeletePersonnel(p.id)}
                          aria-label={`${p.fullName} sil`}
                        >
                          <span className="hidden sm:inline">Sil</span>
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 text-xs text-slate-500">
        Kullanıcı ekleme, düzenleme ve silme yalnızca Yönetici rolündedir. Kişi kendi hesabını ve son aktif Yöneticiyi silemez.
        {deletedCount > 0 && ` Silinmiş ${deletedCount} kullanıcı listelenmez (Etkinlik Logu'nda görülür).`}
      </p>
    </>
  );
}
