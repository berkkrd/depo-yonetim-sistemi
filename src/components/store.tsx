"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRepository, type InventoryRepository } from "@/lib/data/repository";
import { canSignIn } from "@/lib/domain/accounts";
import { categoryLabel, sortedCategories } from "@/lib/domain/categories";
import { buildStockIndex, type StockIndex } from "@/lib/domain/stock";
import type {
  ActivityEvent,
  Category,
  CategoryInput,
  CountConfirmInput,
  GeneralCountInput,
  Location,
  LocationInput,
  MovementInput,
  Personnel,
  PersonnelInput,
  Product,
  ProductInput,
  Result,
  SetupInput,
  Snapshot,
} from "@/lib/domain/types";
import type { SeedMode } from "@/lib/seed";
import { LoginScreen, SetupScreen } from "./auth-screens";

export interface Inventory {
  snapshot: Snapshot;
  source: InventoryRepository["kind"];
  stockIndex: StockIndex;
  locations: Location[];
  /** Kategoriler görüntüleme sırasıyla (sonradan eklenenler dahil). */
  categories: Category[];
  categoryLabel: (key: string) => string;
  productById: Map<string, Product>;
  locationById: Map<string, Location>;
  /** Giriş yapmış kullanıcı. Tüm işlemler bu kişi adına kaydedilir. */
  activeUser: Personnel;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, nextPassword: string) => Promise<Result<null>>;
  move: (input: MovementInput) => Promise<Result<null>>;
  moveMany: (inputs: MovementInput[]) => Promise<Result<null>>;
  confirmCount: (input: CountConfirmInput) => Promise<Result<null>>;
  confirmGeneralCount: (input: GeneralCountInput) => Promise<Result<null>>;
  saveProduct: (input: ProductInput) => Promise<Result<null>>;
  savePersonnel: (input: PersonnelInput) => Promise<Result<null>>;
  deletePersonnel: (personnelId: string) => Promise<Result<null>>;
  createLocation: (input: LocationInput) => Promise<Result<null>>;
  createCategory: (input: CategoryInput) => Promise<Result<null>>;
  loadActivity: () => Promise<Result<ActivityEvent[]>>;
  reset: ((mode: SeedMode) => Promise<Result<null>>) | null;
  refresh: () => Promise<void>;
}

type LoadState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "setup"; repo: InventoryRepository; notice?: string }
  | { status: "login"; repo: InventoryRepository; notice?: string }
  | { status: "ready"; repo: InventoryRepository; snapshot: Snapshot; userId: string };

const InventoryContext = createContext<Inventory | null>(null);

/** Kimlik durumuna göre bir sonraki ekran: ilk kurulum, giriş veya uygulama. */
async function resolve(repo: InventoryRepository, notice?: string): Promise<LoadState> {
  const auth = await repo.authStatus();
  if (auth.setupRequired) return { status: "setup", repo, notice: notice ?? auth.notice };
  if (!auth.personnelId) return { status: "login", repo, notice: notice ?? auth.notice };
  const snapshot = await repo.load();
  return { status: "ready", repo, snapshot, userId: auth.personnelId };
}

export function InventoryProvider({ children }: { children: ReactNode }) {
  const [state, setStateRaw] = useState<LoadState>({ status: "loading" });
  const busy = useRef(false);
  // Ardışık yazmalarda her zaman en güncel durum kullanılsın (closure'daki eski değer değil).
  const latest = useRef<LoadState>(state);
  const setState = useCallback((next: LoadState) => {
    latest.current = next;
    setStateRaw(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    (async () => {
      try {
        const repo = await createRepository();
        const next = await resolve(repo);
        if (cancelled) return;
        setState(next);
        // Başka sekmede veri değişti veya oturum kapandı/açıldı: durumu yeniden çöz.
        unsubscribe = repo.subscribe?.(async () => {
          if (busy.current) return;
          const fresh = await resolve(repo).catch(() => null);
          if (!cancelled && fresh) setState(fresh);
        });
      } catch (e) {
        if (!cancelled) setState({ status: "error", error: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [setState]);

  const run = useCallback(
    async (op: (repo: InventoryRepository, current: Snapshot, actorId: string) => Promise<Result<Snapshot>>): Promise<Result<null>> => {
      const current = latest.current;
      if (current.status !== "ready") return { ok: false, error: "Oturum açık değil." };
      busy.current = true;
      try {
        const r = await op(current.repo, current.snapshot, current.userId);
        if (!r.ok) {
          // Kısmi başarı olabilir (ör. Supabase'de sayımın bir kısmı); ekranı kaynakla eşitle.
          if (current.repo.kind === "supabase") {
            const fresh = await current.repo.load().catch(() => null);
            if (fresh) setState({ ...current, snapshot: fresh });
          }
          return r;
        }
        setState({ ...current, snapshot: r.value });
        return { ok: true, value: null };
      } finally {
        busy.current = false;
      }
    },
    [setState],
  );

  const ready = state.status === "ready" ? state : null;
  const user = ready?.snapshot.personnel.find((p) => p.id === ready.userId);
  const userValid = !!user && canSignIn(user);

  // Oturumdaki kullanıcı başka sekmede silindi/pasife alındıysa oturum kapanır.
  useEffect(() => {
    if (ready && !userValid) {
      void ready.repo.logout(ready.userId).then(() => setState({ status: "login", repo: ready.repo, notice: "Hesabınız pasife alındı veya silindi." }));
    }
  }, [ready, userValid, setState]);

  const value = useMemo<Inventory | null>(() => {
    if (!ready || !user || !userValid) return null;
    const { snapshot, repo } = ready;
    const locations = [...snapshot.locations].sort((a, b) => a.sortOrder - b.sortOrder);
    const categories = sortedCategories(snapshot.categories);
    return {
      snapshot,
      source: repo.kind,
      stockIndex: buildStockIndex(snapshot),
      locations,
      categories,
      categoryLabel: (key) => categoryLabel(categories, key),
      productById: new Map(snapshot.products.map((p) => [p.id, p])),
      locationById: new Map(locations.map((l) => [l.id, l])),
      activeUser: user,
      logout: async () => {
        await repo.logout(user.id);
        setState({ status: "login", repo, notice: "Oturum kapatıldı." });
      },
      changePassword: (currentPassword, nextPassword) => repo.changeOwnPassword(user.id, currentPassword, nextPassword),
      move: (input) => run((r, s, a) => r.applyMovements(s, [input], a)),
      moveMany: (inputs) => run((r, s, a) => r.applyMovements(s, inputs, a)),
      confirmCount: (input) => run((r, s, a) => r.confirmCount(s, input, a)),
      confirmGeneralCount: (input) => run((r, s, a) => r.confirmGeneralCount(s, input, a)),
      saveProduct: (input) => run((r, s, a) => r.saveProduct(s, input, a)),
      savePersonnel: (input) => run((r, s, a) => r.savePersonnel(s, input, a)),
      deletePersonnel: (id) => run((r, s, a) => r.deletePersonnel(s, id, a)),
      createLocation: (input) => run((r, s, a) => r.createLocation(s, input, a)),
      createCategory: (input) => run((r, s, a) => r.createCategory(s, input, a)),
      loadActivity: () => repo.loadActivity(user.id),
      reset: repo.reset ? (mode) => run((r, s, a) => r.reset!(s, mode, a)) : null,
      refresh: async () => {
        setState(await resolve(repo));
      },
    };
  }, [ready, user, userValid, run, setState]);

  if (state.status === "error") {
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <div className="max-w-md rounded-lg border border-red-200 bg-white p-6 text-sm shadow-xs">
          <p className="font-semibold text-red-700">Veri kaynağına bağlanılamadı</p>
          <p className="mt-2 text-slate-700">{state.error}</p>
          <p className="mt-3 text-slate-500">Supabase bağlantı ayarlarını ve şemanın kurulu olduğunu kontrol edin.</p>
        </div>
      </div>
    );
  }
  if (state.status === "setup") {
    const { repo } = state;
    return (
      <SetupScreen
        source={repo.kind}
        notice={state.notice}
        onSubmit={async (input: SetupInput) => {
          const r = await repo.setupAdmin(input);
          if (r.ok) setState(await resolve(repo, r.value.notice));
          return r.ok ? { ok: true, value: null } : r;
        }}
      />
    );
  }
  if (state.status === "login") {
    const { repo } = state;
    return (
      <LoginScreen
        source={repo.kind}
        notice={state.notice}
        onSubmit={async (identifier, password) => {
          const r = await repo.login(identifier, password);
          if (r.ok) setState(await resolve(repo));
          return r.ok ? { ok: true, value: null } : r;
        }}
      />
    );
  }
  if (!value) {
    return (
      <div className="grid min-h-dvh place-items-center" role="status" aria-live="polite">
        <div className="flex items-center gap-3 text-sm text-slate-500">
          <span className="size-4 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" aria-hidden />
          Envanter yükleniyor…
        </div>
      </div>
    );
  }
  return <InventoryContext.Provider value={value}>{children}</InventoryContext.Provider>;
}

export function useInventory(): Inventory {
  const ctx = useContext(InventoryContext);
  if (!ctx) throw new Error("useInventory, InventoryProvider içinde kullanılmalı");
  return ctx;
}
