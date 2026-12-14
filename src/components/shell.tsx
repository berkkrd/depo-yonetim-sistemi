"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Boxes,
  ChevronDown,
  ClipboardCheck,
  Database,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PackagePlus,
  ScanLine,
  ScrollText,
  Settings,
  ShieldX,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { useActions } from "./actions";
import { BrandLogo, BrandMark } from "./brand";
import { TestBanner } from "./test-banner";
import { useInventory } from "./store";
import { Button, Card } from "./ui";
import { ROLE_LABEL, ROUTE_ACCESS, canAccessPath, canManageCatalog, canMoveStock } from "@/lib/domain/constants";
import { cn } from "@/lib/format";

const NAV = [
  { href: "/", label: "Genel Bakış", icon: LayoutDashboard },
  { href: "/envanter", label: "Envanter", icon: Boxes },
  { href: "/hareketler", label: "Hareket Geçmişi", icon: History },
  { href: "/sayim", label: "Sayım", icon: ClipboardCheck },
  { href: "/lokasyonlar", label: "Lokasyonlar", icon: Warehouse },
  { href: "/personel", label: "Personel", icon: Users },
  { href: "/etkinlik", label: "Etkinlik Logu", icon: ScrollText },
  { href: "/ayarlar", label: "Ayarlar", icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const inv = useInventory();
  useEffect(() => setMenuOpen(false), [pathname]);
  // Menü ve sayfa erişimi aynı tablodan (ROUTE_ACCESS): yetkisiz sayfa menüde görünmez, adresle açılırsa uyarı gösterilir.
  const role = inv.activeUser.role;
  const nav = NAV.filter(({ href }) => canAccessPath(role, href));
  const allowed = canAccessPath(role, pathname);

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Kenar menü */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-brand-800 text-brand-100 transition-transform duration-200 lg:translate-x-0",
          menuOpen ? "translate-x-0" : "-translate-x-full",
        )}
        aria-label="Ana menü"
      >
        <div className="flex items-start gap-3 border-b border-white/10 px-5 pt-5 pb-4">
          <div className="min-w-0 flex-1">
            <BrandLogo className="h-9 w-auto" />
            {/* Ürün adı: açılış ekranıyla aynı mantık — "Örnek" kurumsal renk, "Depo" #F57D27 turuncu (Montserrat) */}
            <p className="mt-2.5 flex items-center gap-2 font-brand text-xs font-bold tracking-[0.16em] uppercase">
              <span className="h-px w-4 bg-accent-400" aria-hidden />
              <span className="text-accent-300">Örnek</span>
              <span className="-ml-1 text-depo">Depo</span>
            </p>
            <p className="mt-0.5 text-[11px] text-brand-200">Stok ve Lokasyon Kontrol</p>
          </div>
          <button
            type="button"
            className="grid size-9 cursor-pointer place-items-center rounded-md text-brand-200 hover:bg-white/10 lg:hidden"
            onClick={() => setMenuOpen(false)}
            aria-label="Menüyü kapat"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
          {nav.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
                  active ? "bg-white/12 text-white" : "hover:bg-white/6 hover:text-white",
                )}
              >
                {active && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-accent-400" aria-hidden />}
                <Icon className={cn("size-[18px]", active ? "text-accent-300" : "text-brand-300")} aria-hidden />
                {label}
              </Link>
            );
          })}
        </nav>
        <SourceBadge />
      </aside>
      {menuOpen && (
        <button type="button" aria-label="Menüyü kapat" className="fixed inset-0 z-30 bg-brand-950/60 lg:hidden" onClick={() => setMenuOpen(false)} />
      )}

      <TestBanner />
      <Topbar onMenu={() => setMenuOpen(true)} />
      <main className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{allowed ? children : <AccessDenied pathname={pathname} />}</main>
    </div>
  );
}

function AccessDenied({ pathname }: { pathname: string }) {
  const inv = useInventory();
  const page = ROUTE_ACCESS.find((r) => pathname.startsWith(r.prefix))?.label ?? "Bu sayfa";
  return (
    <Card className="mx-auto max-w-lg p-6 text-center">
      <ShieldX className="mx-auto size-10 text-red-500" aria-hidden />
      <h1 className="mt-3 text-lg font-semibold text-slate-900">Erişim yetkiniz yok</h1>
      <p className="mt-1 text-sm text-slate-600">
        <strong className="font-medium">{page}</strong> ekranı {ROLE_LABEL[inv.activeUser.role]} rolüne kapalıdır. Yetki için Yöneticinize başvurun.
      </p>
      <Link href="/" className="mt-4 inline-flex h-10 items-center rounded-md bg-brand-700 px-3.5 text-sm font-medium text-white hover:bg-brand-800">
        Genel Bakış'a dön
      </Link>
    </Card>
  );
}

function SourceBadge() {
  const { source } = useInventory();
  return (
    <div className="border-t border-white/10 px-5 py-4 text-xs">
      <div className="flex items-center gap-2">
        <Database className="size-3.5 text-brand-300" aria-hidden />
        <span className="text-brand-200">Veri kaynağı:</span>
        {source === "supabase" ? (
          <span className="font-medium text-emerald-300">Supabase</span>
        ) : (
          <span className="font-medium text-amber-300">Yerel Mod</span>
        )}
      </div>
      {source === "local" && (
        <p className="mt-1.5 leading-relaxed text-brand-200/80">Veriler yalnızca bu tarayıcıda saklanır. Ortak kullanım için Supabase bağlayın.</p>
      )}
    </div>
  );
}

function Topbar({ onMenu }: { onMenu: () => void }) {
  const inv = useInventory();
  const actions = useActions();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const canMove = canMoveStock(inv.activeUser.role);
  const noPermission = canMove ? undefined : `${ROLE_LABEL[inv.activeUser.role]} rolü stok işlemi yapamaz`;

  function search() {
    const q = query.trim();
    if (!q) return;
    const upper = q.toUpperCase();
    const bySku = inv.snapshot.products.find((p) => p.sku === upper);
    const bySerial = inv.snapshot.serials.find((s) => s.serialNumber === upper);
    const productId = bySku?.id ?? bySerial?.productId;
    setQuery("");
    router.push(productId ? `/envanter/${productId}` : `/envanter?q=${encodeURIComponent(q)}`);
  }

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onMenu}
          className="grid size-10 cursor-pointer place-items-center rounded-md text-slate-600 hover:bg-slate-100 lg:hidden"
          aria-label="Menüyü aç"
        >
          <Menu className="size-5" aria-hidden />
        </button>
        <BrandMark tone="onLight" className="hidden h-7 w-auto shrink-0 sm:block lg:hidden" />

        <form
          role="search"
          className="relative min-w-0 flex-1 md:max-w-md"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <ScanLine className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="SKU, seri no veya ürün ara / okut"
            aria-label="SKU, seri numarası veya ürün ara"
            className="input h-10 pl-9"
          />
        </form>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <div className="hidden items-center gap-1.5 xl:flex">
            {canMove && (
              <>
            <Button size="md" variant="secondary" icon={ArrowDownToLine} disabled={!canMove} title={noPermission} onClick={() => actions.openMovement("IN")}>
              Giriş
            </Button>
            <Button size="md" variant="secondary" icon={ArrowUpFromLine} disabled={!canMove} title={noPermission} onClick={() => actions.openMovement("OUT")}>
              Çıkış
            </Button>
            <Button size="md" variant="secondary" icon={ArrowRightLeft} disabled={!canMove} title={noPermission} onClick={() => actions.openMovement("TRANSFER")}>
              Transfer
            </Button>
              </>
            )}
            {canManageCatalog(inv.activeUser.role) && (
              <Button size="md" variant="primary" icon={PackagePlus} onClick={() => actions.openProduct()}>
                Yeni Kalem
              </Button>
            )}
          </div>
          {canMove && <QuickActionsMenu />}
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

/** Dar ekranlarda hızlı işlemler tek menüde. */
function QuickActionsMenu() {
  const inv = useInventory();
  const actions = useActions();
  const [open, setOpen] = useState(false);
  const canMove = canMoveStock(inv.activeUser.role);
  const items = [
    { label: "Stok Girişi", icon: ArrowDownToLine, run: () => actions.openMovement("IN"), enabled: canMove },
    { label: "Stok Çıkışı", icon: ArrowUpFromLine, run: () => actions.openMovement("OUT"), enabled: canMove },
    { label: "Transfer", icon: ArrowRightLeft, run: () => actions.openMovement("TRANSFER"), enabled: canMove },
    { label: "Yeni Kalem", icon: PackagePlus, run: () => actions.openProduct(), enabled: canManageCatalog(inv.activeUser.role) },
  ];
  return (
    <div className="relative xl:hidden">
      <Button variant="primary" icon={ArrowRightLeft} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
        <span className="hidden sm:inline">İşlem</span>
      </Button>
      {open && (
        <>
          <button type="button" className="fixed inset-0 z-30 cursor-default" aria-label="Menüyü kapat" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 z-40 mt-2 w-52 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            {items.map(({ label, icon: Icon, run, enabled }) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                disabled={!enabled}
                onClick={() => {
                  setOpen(false);
                  run();
                }}
                className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-sm text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon className="size-4 text-slate-500" aria-hidden />
                {label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Oturumdaki kullanıcı: ad, rol, şifre değiştirme ve çıkış. */
function UserMenu() {
  const inv = useInventory();
  const actions = useActions();
  const [open, setOpen] = useState(false);
  const user = inv.activeUser;
  const initials = user.fullName
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toLocaleUpperCase("tr-TR");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Kullanıcı menüsü: ${user.fullName}, ${ROLE_LABEL[user.role]}`}
        className="flex h-10 cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white pr-2 pl-1.5 shadow-xs hover:bg-slate-50"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-700 text-[11px] font-semibold text-white" aria-hidden>
          {initials}
        </span>
        <span className="hidden min-w-0 text-left leading-tight md:block">
          <span className="block max-w-36 truncate text-xs font-medium text-slate-900">{user.fullName}</span>
          <span className="block text-[11px] text-slate-500">{ROLE_LABEL[user.role]}</span>
        </span>
        <ChevronDown className={cn("size-4 text-slate-400 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <>
          <button type="button" className="fixed inset-0 z-30 cursor-default" aria-label="Menüyü kapat" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 z-40 mt-2 w-64 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            <div className="border-b border-slate-100 px-3 py-2.5">
              <p className="truncate text-sm font-medium text-slate-900">{user.fullName}</p>
              <p className="truncate font-mono text-xs text-slate-500">{user.username ?? user.email}</p>
              <p className="mt-1 text-xs text-slate-600">Rol: <span className="font-medium">{ROLE_LABEL[user.role]}</span></p>
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                actions.openPassword();
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-sm text-slate-800 hover:bg-slate-50"
            >
              <KeyRound className="size-4 text-slate-500" aria-hidden /> Şifremi Değiştir
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void inv.logout();
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-sm text-red-700 hover:bg-red-50"
            >
              <LogOut className="size-4" aria-hidden /> Çıkış Yap
            </button>
          </div>
        </>
      )}
    </div>
  );
}
