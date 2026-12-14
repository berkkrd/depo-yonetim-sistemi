"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, LogIn, RefreshCw, ScrollText, Search, ShieldAlert, UserCog } from "lucide-react";
import { useInventory } from "@/components/store";
import { Badge, Button, Card, EmptyState, Kpi, PageHeader } from "@/components/ui";
import { ACTIVITY_GROUP_LABEL, ACTIVITY_META, ACTIVITY_TYPES, type ActivityGroup, type ActivityType } from "@/lib/domain/constants";
import { csvFilename, downloadCsv, toCsv } from "@/lib/domain/csv";
import type { ActivityEvent } from "@/lib/domain/types";
import { formatDateTime, formatNumber, matchesQuery, searchKey } from "@/lib/format";

const PAGE = 100;
const GROUPS = Object.keys(ACTIVITY_GROUP_LABEL) as ActivityGroup[];

/**
 * Etkinlik / Erişim Logu — yalnızca Yönetici (menü + sayfa koruması + veri kaynağında kontrol).
 * Stok hareketlerinden ayrıdır; giriş/çıkış, başarısız giriş, kullanıcı ve lokasyon yönetimi olaylarını gösterir.
 */
export default function ActivityPage() {
  const inv = useInventory();
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"" | ActivityGroup | ActivityType>("");
  const [limit, setLimit] = useState(PAGE);
  const { loadActivity, snapshot } = inv;

  async function reload() {
    setLoading(true);
    const r = await loadActivity();
    setLoading(false);
    if (r.ok) {
      setEvents(r.value);
      setError(null);
    } else setError(r.error);
  }

  // Veri değiştikçe (ör. kullanıcı eklendi) log yeniden okunur.
  useEffect(() => {
    void reload();
  }, [snapshot]);

  const filtered = useMemo(() => {
    if (!events) return [];
    return events.filter((e) => {
      if (filter && e.type !== filter && ACTIVITY_META[e.type].group !== filter) return false;
      if (query.trim()) return matchesQuery(searchKey(ACTIVITY_META[e.type].label, e.actorName, e.targetLabel, e.detail), query);
      return true;
    });
  }, [events, filter, query]);

  const stats = useMemo(() => {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const recent = (events ?? []).filter((e) => e.createdAt >= since);
    return {
      logins: recent.filter((e) => e.type === "LOGIN").length,
      failed: recent.filter((e) => e.type === "LOGIN_FAILED").length,
      userChanges: (events ?? []).filter((e) => ACTIVITY_META[e.type].group === "user").length,
      total: events?.length ?? 0,
    };
  }, [events]);

  function exportCsv() {
    const csv = toCsv(
      ["Zaman", "Olay", "Kategori", "İşlemi Yapan", "Hedef", "Ayrıntı"],
      filtered.map((e) => [formatDateTime(e.createdAt), ACTIVITY_META[e.type].label, ACTIVITY_GROUP_LABEL[ACTIVITY_META[e.type].group], e.actorName ?? "—", e.targetLabel, e.detail]),
    );
    downloadCsv(csvFilename("etkinlik-logu"), csv);
  }

  return (
    <>
      <PageHeader
        title="Etkinlik Logu"
        description="Giriş/çıkış, başarısız giriş denemeleri, kullanıcı ve lokasyon yönetimi kayıtları. Değiştirilemez; yalnızca Yönetici görür."
        actions={
          <>
            <Button icon={RefreshCw} onClick={() => void reload()} disabled={loading}>Yenile</Button>
            <Button icon={Download} disabled={filtered.length === 0} onClick={exportCsv}>CSV Dışa Aktar</Button>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Giriş (24 saat)" value={formatNumber(stats.logins)} icon={LogIn} />
        <Kpi label="Başarısız Giriş (24 saat)" value={formatNumber(stats.failed)} icon={ShieldAlert} tone={stats.failed > 0 ? "red" : undefined} />
        <Kpi label="Kullanıcı Yönetimi Olayı" value={formatNumber(stats.userChanges)} icon={UserCog} />
        <Kpi label="Toplam Kayıt" value={formatNumber(stats.total)} icon={ScrollText} />
      </div>
      <Card>
        <div className="grid gap-2 border-b border-slate-200 p-3 sm:grid-cols-[1fr_16rem_auto] sm:items-center sm:p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input type="search" className="input pl-9" placeholder="Kullanıcı, hedef, ayrıntı…" aria-label="Etkinlik logunda ara" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} />
          </div>
          <select className="input" aria-label="Olay türü" value={filter} onChange={(e) => { setFilter(e.target.value as typeof filter); setLimit(PAGE); }}>
            <option value="">Tüm olaylar</option>
            {GROUPS.map((g) => (
              <optgroup key={g} label={ACTIVITY_GROUP_LABEL[g]}>
                <option value={g}>{ACTIVITY_GROUP_LABEL[g]} — tümü</option>
                {ACTIVITY_TYPES.filter((t) => ACTIVITY_META[t].group === g).map((t) => (
                  <option key={t} value={t}>{ACTIVITY_META[t].label}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <span className="text-xs text-slate-600">
            <span className="font-mono font-medium text-slate-900">{formatNumber(filtered.length)}</span> kayıt
          </span>
        </div>
        {error ? (
          <EmptyState icon={ShieldAlert} title="Etkinlik logu okunamadı">{error}</EmptyState>
        ) : events === null ? (
          <p className="p-6 text-center text-sm text-slate-500" role="status">Yükleniyor…</p>
        ) : filtered.length === 0 ? (
          <EmptyState icon={ScrollText} title="Kayıt bulunamadı">{events.length ? "Filtreleri değiştirmeyi deneyin." : "Henüz etkinlik kaydı yok."}</EmptyState>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Zaman</th>
                    <th>Olay</th>
                    <th>İşlemi Yapan</th>
                    <th>Hedef</th>
                    <th className="min-w-64">Ayrıntı</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice(0, limit).map((e) => {
                    const meta = ACTIVITY_META[e.type];
                    return (
                      <tr key={e.id}>
                        <td className="font-mono text-xs whitespace-nowrap text-slate-700">{formatDateTime(e.createdAt)}</td>
                        <td><Badge tone={meta.tone}>{meta.label}</Badge></td>
                        <td className="text-slate-900">{e.actorName ?? <span className="text-slate-400">—</span>}</td>
                        <td className="text-slate-700">{e.targetLabel ?? <span className="text-slate-400">—</span>}</td>
                        <td className="text-xs text-slate-600">{e.detail ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filtered.length > limit && (
              <div className="border-t border-slate-200 p-3 text-center">
                <Button onClick={() => setLimit((l) => l + PAGE)}>Daha fazla göster ({formatNumber(filtered.length - limit)} kaldı)</Button>
              </div>
            )}
          </>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">
        Stok hareketleri ayrı tutulur (Hareket Geçmişi). {inv.source === "local" ? "Yerel Mod'da kayıtlar bu tarayıcıda saklanır (en fazla 10.000)." : "Kayıtlar Supabase activity_log tablosundadır."}
      </p>
    </>
  );
}
