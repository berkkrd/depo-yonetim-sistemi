/**
 * Tek dosyalık (file://) sürümün giriş noktası.
 * Next.js'teki layout.tsx'in karşılığı: aynı sağlayıcılar, aynı sayfa bileşenleri; yönlendirme hash ile.
 */
import { StrictMode, useEffect, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

import { ActionsProvider } from "@/components/actions";
import { AppShell } from "@/components/shell";
import { SplashScreen } from "@/components/splash";
import { InventoryProvider } from "@/components/store";
import { ToastProvider } from "@/components/toast";

import DashboardPage from "@/app/page";
import InventoryPage from "@/app/envanter/page";
import ProductDetailPage from "@/app/envanter/[id]/page";
import MovementsPage from "@/app/hareketler/page";
import CountPage from "@/app/sayim/page";
import LocationsPage from "@/app/lokasyonlar/page";
import LocationDetailPage from "@/app/lokasyonlar/[id]/page";
import PersonnelPage from "@/app/personel/page";
import ActivityPage from "@/app/etkinlik/page";
import SettingsPage from "@/app/ayarlar/page";

import { RouteParamsContext, navigate, useHashLocation } from "./router";

/** Next.js app/ klasör yapısıyla birebir rota tablosu. */
const ROUTES: { pattern: string; title: string; page: ComponentType }[] = [
  { pattern: "/", title: "Genel Bakış", page: DashboardPage },
  { pattern: "/envanter", title: "Envanter", page: InventoryPage },
  { pattern: "/envanter/:id", title: "Ürün Detayı", page: ProductDetailPage },
  { pattern: "/hareketler", title: "Hareket Geçmişi", page: MovementsPage },
  { pattern: "/sayim", title: "Sayım", page: CountPage },
  { pattern: "/lokasyonlar", title: "Lokasyonlar", page: LocationsPage },
  { pattern: "/lokasyonlar/:id", title: "Lokasyon Detayı", page: LocationDetailPage },
  { pattern: "/personel", title: "Personel", page: PersonnelPage },
  { pattern: "/etkinlik", title: "Etkinlik Logu", page: ActivityPage },
  { pattern: "/ayarlar", title: "Ayarlar", page: SettingsPage },
];

function match(pathname: string) {
  const parts = pathname.split("/").filter(Boolean);
  for (const route of ROUTES) {
    const segs = route.pattern.split("/").filter(Boolean);
    if (segs.length !== parts.length) continue;
    const params: Record<string, string> = {};
    if (segs.every((s, i) => (s.startsWith(":") ? ((params[s.slice(1)] = parts[i]!), true) : s === parts[i]))) {
      return { route, params };
    }
  }
  return null;
}

function App() {
  const { pathname } = useHashLocation();
  const found = match(pathname);

  useEffect(() => {
    if (!found) navigate("/", true);
  }, [found]);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = found && found.route.pattern !== "/" ? `${found.route.title} · Örnek Depo` : "Örnek Depo";
  }, [pathname, found]);

  if (!found) return null;
  const Page = found.route.page;
  return (
    <RouteParamsContext.Provider value={found.params}>
      {/* key: dinamik rota değişince sayfa durumu sıfırlanır (Next.js davranışı gibi) */}
      <Page key={pathname} />
    </RouteParamsContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SplashScreen />
    <ToastProvider>
      <InventoryProvider>
        <ActionsProvider>
          <AppShell>
            <App />
          </AppShell>
        </ActionsProvider>
      </InventoryProvider>
    </ToastProvider>
  </StrictMode>,
);
