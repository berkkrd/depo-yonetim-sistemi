"use client";

import Link from "next/link";
import { Database, Download, Plus, RefreshCw, RotateCcw, ScrollText, ShieldAlert, Trash2, Users } from "lucide-react";
import { useActions } from "@/components/actions";
import { useInventory } from "@/components/store";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, CardHeader, PageHeader } from "@/components/ui";
import { livePersonnel } from "@/lib/domain/accounts";
import { canManageSettings } from "@/lib/domain/constants";
import { formatNumber } from "@/lib/format";

export default function SettingsPage() {
  const inv = useInventory();
  const toast = useToast();
  const actions = useActions();
  const isAdmin = canManageSettings(inv.activeUser.role);
  const s = inv.snapshot;

  function backup() {
    const blob = new Blob([JSON.stringify(s, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ornek-depo-yedek-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function reset(mode: "catalog-with-stock" | "empty") {
    const text =
      mode === "empty"
        ? "Tüm ürünler, stoklar, hareket ve sayım geçmişi silinecek; lokasyonlar, kullanıcı hesapları ve etkinlik logu kalacak. Devam edilsin mi?"
        : "Katalog, stok, hareket ve sayım verileri silinip örnek katalog ve açılış stoku sizin adınıza yeniden yüklenecek. Kullanıcılar ve lokasyonlar korunur. Devam edilsin mi?";
    if (!inv.reset || !window.confirm(text)) return;
    const r = await inv.reset(mode);
    if (!r.ok) return toast("error", r.error);
    toast("success", mode === "empty" ? "Sistem boş başlangıca alındı." : "Başlangıç verisi yeniden yüklendi.");
  }

  return (
    <>
      <PageHeader title="Ayarlar" description="Veri kaynağı, yedekleme ve sistem bilgisi." />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Veri Kaynağı" />
          <div className="space-y-4 p-4 text-sm">
            <div className="flex items-center gap-3">
              <Database className="size-5 text-slate-500" aria-hidden />
              {inv.source === "supabase" ? (
                <><Badge tone="green">Supabase</Badge><span className="text-slate-600">Ortak PostgreSQL veritabanı</span></>
              ) : (
                <><Badge tone="amber">Yerel Mod</Badge><span className="text-slate-600">Bu tarayıcının localStorage alanı</span></>
              )}
            </div>
            {inv.source === "local" ? (
              <div className="rounded-md bg-amber-50 p-3 text-amber-900 ring-1 ring-amber-200 ring-inset">
                <p className="font-medium">Ortak kullanıma geçmek için Supabase bağlayın:</p>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs">
                  <li>Supabase SQL Editor'de <code className="font-mono">supabase/schema.sql</code> dosyasını çalıştırın.</li>
                  <li>İsteğe bağlı: <code className="font-mono">supabase/seed.sql</code> ile rol kayıtları ve başlangıç kataloğunu yükleyin.</li>
                  <li>Supabase Authentication → Providers bölümünde <strong>Email</strong> girişini açık bırakın; ilk açılışta Yönetici hesabı kurulum ekranından oluşturulur.</li>
                  <li><code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> ve <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> değerlerini ortam değişkeni olarak tanımlayıp yeniden dağıtın.</li>
                </ol>
              </div>
            ) : (
              <Button icon={RefreshCw} onClick={async () => { await inv.refresh(); toast("success", "Veriler yenilendi."); }}>Verileri Yenile</Button>
            )}
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                ["Lokasyon", s.locations.length],
                ["Kullanıcı", livePersonnel(s).length],
                ["Ürün kartı", s.products.length],
                ["Seri kaydı", s.serials.length],
                ["Hareket", s.movements.length],
              ].map(([label, n]) => (
                <div key={label} className="rounded-md bg-slate-50 p-3 ring-1 ring-slate-200 ring-inset">
                  <dt className="text-xs text-slate-500">{label}</dt>
                  <dd className="font-mono text-lg font-semibold text-slate-900">{formatNumber(Number(n))}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Card>

        <Card>
          <CardHeader title="Lokasyonlar, Kullanıcılar ve Erişim" />
          <div className="space-y-3 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium text-slate-900">Yeni depo / lokasyon</p>
                <p className="text-xs text-slate-500">
                  Mevcut: {inv.locations.map((l) => l.code).join(", ")}. Yeni lokasyon tüm ekranlara otomatik eklenir.
                </p>
              </div>
              <Button icon={Plus} onClick={() => actions.openLocation()}>Yeni Lokasyon Ekle</Button>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
              <Link href="/personel" className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-800 shadow-xs hover:bg-slate-50">
                <Users className="size-4" aria-hidden /> Kullanıcıları Yönet
              </Link>
              <Link href="/etkinlik" className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-800 shadow-xs hover:bg-slate-50">
                <ScrollText className="size-4" aria-hidden /> Etkinlik Logu
              </Link>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Yedekleme ve Başlangıç" />
          <div className="space-y-4 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium text-slate-900">JSON yedeği indir</p>
                <p className="text-xs text-slate-500">Lokasyonlar, personel, katalog, stok, seri kayıtları ve tüm hareketler (şifreler yedeğe girmez).</p>
              </div>
              <Button icon={Download} onClick={backup}>Yedek İndir</Button>
            </div>
            {inv.source === "local" && (
              <div className="space-y-3 border-t border-slate-200 pt-4">
                {!isAdmin && (
                  <p className="flex items-center gap-2 text-xs text-amber-800">
                    <ShieldAlert className="size-4" aria-hidden /> Sıfırlama işlemleri yalnızca Yönetici rolündedir.
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">Gerçek açılış sayımına başla</p>
                    <p className="text-xs text-slate-500">Katalog ve stok boşaltılır; lokasyonlar ve kullanıcı hesapları kalır.</p>
                  </div>
                  <Button variant="danger" icon={Trash2} disabled={!isAdmin} onClick={() => reset("empty")}>Boş Başlangıç</Button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">Başlangıç verisini yeniden yükle</p>
                    <p className="text-xs text-slate-500">Örnek IT kataloğu ve açılış stoku ile yeniden başlatır; kullanıcılar korunur.</p>
                  </div>
                  <Button icon={RotateCcw} disabled={!isAdmin} onClick={() => reset("catalog-with-stock")}>Yeniden Yükle</Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
