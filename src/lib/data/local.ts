import { newUuid } from "../uuid";
import { hashPassword, verifyPassword, type PasswordHash } from "../auth/password";
import { activityEvent, prependActivity } from "../domain/activity";
import { canSignIn, deletePersonnel, findByIdentifier, needsSetup, savePersonnel, setupAdmin } from "../domain/accounts";
import { createCategory } from "../domain/categories";
import { saveProduct } from "../domain/catalog";
import { LOGIN_LOCK_SECONDS, LOGIN_MAX_FAILURES, SESSION_HOURS, canManageSettings, canViewActivity } from "../domain/constants";
import { confirmCount, confirmGeneralCount } from "../domain/counts";
import { createLocation } from "../domain/locations";
import { applyMovement } from "../domain/movements";
import { ActivityEventSchema, PasswordSchema, SnapshotSchema, firstZodError, type ActivityEvent, type Result, type Snapshot } from "../domain/types";
import { buildSeedSnapshot, resetSnapshot } from "../seed";
import type { InventoryRepository } from "./repository";

/**
 * Tarayıcı localStorage'ında çalışan veri kaynağı (Supabase tanımlı değilken).
 * Şifreler PBKDF2 özeti olarak snapshot'tan ayrı bir anahtarda tutulur (yedek dosyasına girmez).
 * Not: Yerel Mod tek tarayıcılık test/geçiş modudur; tarayıcıya erişimi olan biri localStorage'ı
 * değiştirebilir. Gerçek çok kullanıcılı güvenlik Supabase Auth + RLS ile sağlanır.
 */
const STORAGE_KEY = "ornek-depo:v1";
const CREDENTIALS_KEY = "ornek-depo:kimlik";
const SESSION_KEY = "ornek-depo:oturum";
const ACTIVITY_KEY = "ornek-depo:etkinlik";
const LOCK_KEY = "ornek-depo:giris-kilidi";
/** Giriş ekranından önceki sürümün "aktif kullanıcı" seçimi — artık kullanılmaz. */
const LEGACY_ACTIVE_USER_KEY = "ornek-depo:aktif-kullanici";

const GENERIC_LOGIN_ERROR = "Kullanıcı adı / e-posta veya şifre hatalı.";

interface Session {
  personnelId: string;
  expiresAt: string;
}
interface LockState {
  failures: number;
  lockedUntil: number;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const writeJson = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

function persist(snapshot: Snapshot): void {
  writeJson(STORAGE_KEY, snapshot);
}

function read(): Snapshot | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = SnapshotSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function loadSnapshot(): Snapshot {
  const existing = read();
  if (existing) return existing;
  if (localStorage.getItem(STORAGE_KEY)) {
    // Okunamayan veri silinmez; incelenebilsin diye yedeklenir.
    localStorage.setItem(`${STORAGE_KEY}:bozuk-${Date.now()}`, localStorage.getItem(STORAGE_KEY)!);
  }
  const seeded = buildSeedSnapshot("catalog-with-stock");
  persist(seeded);
  return seeded;
}

const credentials = () => readJson<Record<string, PasswordHash>>(CREDENTIALS_KEY, {});
function setCredential(personnelId: string, hash: PasswordHash | null) {
  const all = credentials();
  if (hash) all[personnelId] = hash;
  else delete all[personnelId];
  writeJson(CREDENTIALS_KEY, all);
}

function readActivity(): ActivityEvent[] {
  const parsed = ActivityEventSchema.array().safeParse(readJson<unknown>(ACTIVITY_KEY, []));
  return parsed.success ? parsed.data : [];
}
function logActivity(events: ActivityEvent[]) {
  if (events.length) writeJson(ACTIVITY_KEY, prependActivity(readActivity(), events));
}

function startSession(personnelId: string) {
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3_600_000).toISOString();
  writeJson(SESSION_KEY, { personnelId, expiresAt } satisfies Session);
}

const ctx = (actorId: string) => ({ actorId, now: new Date().toISOString(), newId: newUuid });

/** Kullanıcı bulunamadığında da aynı süre harcansın (kullanıcı adı tahmini zorlaşsın). */
let dummyHash: Promise<PasswordHash> | null = null;

export function createLocalRepository(): InventoryRepository {
  localStorage.removeItem(LEGACY_ACTIVE_USER_KEY);

  /** Domain sonucunu kalıcılaştırır: snapshot + etkinlik kayıtları. */
  function commit<T extends { snapshot: Snapshot; events?: ActivityEvent[] }>(r: Result<T>): Result<Snapshot> {
    if (!r.ok) return r;
    persist(r.value.snapshot);
    logActivity(r.value.events ?? []);
    return { ok: true, value: r.value.snapshot };
  }

  return {
    kind: "local",

    async authStatus() {
      const snapshot = loadSnapshot();
      if (needsSetup(snapshot)) {
        localStorage.removeItem(SESSION_KEY);
        return { setupRequired: true, personnelId: null };
      }
      const session = readJson<Session | null>(SESSION_KEY, null);
      if (!session) return { setupRequired: false, personnelId: null };
      const person = snapshot.personnel.find((p) => p.id === session.personnelId);
      let notice: string | undefined;
      if (Date.parse(session.expiresAt) <= Date.now()) notice = "Oturum süreniz doldu. Lütfen yeniden giriş yapın.";
      else if (!person || !canSignIn(person) || !credentials()[person.id]) notice = "Hesabınız pasife alındı veya silindi. Yöneticinize başvurun.";
      if (notice) {
        localStorage.removeItem(SESSION_KEY);
        return { setupRequired: false, personnelId: null, notice };
      }
      return { setupRequired: false, personnelId: session.personnelId };
    },

    async setupAdmin(input) {
      const r = setupAdmin(loadSnapshot(), input, ctx(""));
      if (!r.ok) return r;
      const hash = await hashPassword(r.value.input.password);
      setCredential(r.value.person.id, hash);
      persist(r.value.snapshot);
      const now = ctx(r.value.person.id);
      logActivity([...r.value.events, activityEvent(now, "LOGIN", r.value.person, null, "İlk kurulumdan sonra otomatik giriş")]);
      startSession(r.value.person.id);
      return { ok: true, value: { personnelId: r.value.person.id } };
    },

    async login(identifier, password) {
      const key = identifier.trim().toLowerCase();
      if (!key || !password) return { ok: false, error: "Kullanıcı adı / e-posta ve şifre girin." };
      const snapshot = loadSnapshot();
      const person = findByIdentifier(snapshot, key);
      const locks = readJson<Record<string, LockState>>(LOCK_KEY, {});
      const lock = locks[key] ?? { failures: 0, lockedUntil: 0 };
      const c = ctx(person?.id ?? "");

      if (lock.lockedUntil > Date.now()) {
        const wait = Math.ceil((lock.lockedUntil - Date.now()) / 1000);
        logActivity([activityEvent(c, "LOGIN_FAILED", null, person ? { id: person.id, label: person.fullName } : null, `Giriş adı: ${key} · geçici kilit sürerken deneme`)]);
        return { ok: false, error: `Çok sayıda hatalı deneme. ${wait} saniye sonra tekrar deneyin.` };
      }

      const stored = person ? credentials()[person.id] : undefined;
      const valid = stored ? await verifyPassword(password, stored) : (await verifyPassword(password, await (dummyHash ??= hashPassword("ornek-depo-dummy"))), false);

      if (!valid || !person) {
        const failures = lock.failures + 1;
        const locked = failures >= LOGIN_MAX_FAILURES;
        locks[key] = locked ? { failures: 0, lockedUntil: Date.now() + LOGIN_LOCK_SECONDS * 1000 } : { failures, lockedUntil: 0 };
        writeJson(LOCK_KEY, locks);
        const reason = !person ? "kullanıcı bulunamadı" : !stored ? "giriş hesabı yok" : "hatalı şifre";
        logActivity([
          activityEvent(c, "LOGIN_FAILED", null, person ? { id: person.id, label: person.fullName } : null, `Giriş adı: ${key} · ${reason}${locked ? ` · ${LOGIN_LOCK_SECONDS} sn kilitlendi` : ""}`),
        ]);
        return { ok: false, error: locked ? `Çok sayıda hatalı deneme. ${LOGIN_LOCK_SECONDS} saniye sonra tekrar deneyin.` : GENERIC_LOGIN_ERROR };
      }

      delete locks[key];
      writeJson(LOCK_KEY, locks);
      if (!canSignIn(person)) {
        logActivity([activityEvent(c, "LOGIN_FAILED", null, { id: person.id, label: person.fullName }, `Giriş adı: ${key} · hesap pasif`)]);
        return { ok: false, error: "Hesabınız pasif. Yöneticinize başvurun." };
      }
      startSession(person.id);
      logActivity([activityEvent(c, "LOGIN", person, null, `Giriş adı: ${key}`)]);
      return { ok: true, value: { personnelId: person.id } };
    },

    async logout(personnelId) {
      const person = read()?.personnel.find((p) => p.id === personnelId);
      if (person) logActivity([activityEvent(ctx(personnelId), "LOGOUT", person)]);
      localStorage.removeItem(SESSION_KEY);
    },

    async changeOwnPassword(personnelId, currentPassword, nextPassword) {
      const person = loadSnapshot().personnel.find((p) => p.id === personnelId);
      const stored = credentials()[personnelId];
      if (!person || !canSignIn(person) || !stored) return { ok: false, error: "Oturum geçersiz. Yeniden giriş yapın." };
      if (!(await verifyPassword(currentPassword, stored))) return { ok: false, error: "Mevcut şifre hatalı." };
      const parsed = PasswordSchema.safeParse(nextPassword);
      if (!parsed.success) return { ok: false, error: firstZodError(parsed.error) };
      if (currentPassword === nextPassword) return { ok: false, error: "Yeni şifre mevcut şifreden farklı olmalı." };
      setCredential(personnelId, await hashPassword(nextPassword));
      logActivity([activityEvent(ctx(personnelId), "PASSWORD_CHANGED", person, { id: person.id, label: person.fullName }, "Kullanıcı kendi şifresini değiştirdi.")]);
      return { ok: true, value: null };
    },

    async load() {
      return loadSnapshot();
    },

    async applyMovements(current, inputs, actorId) {
      // Hepsi ya da hiçbiri: biri hata verirse hiçbir şey kaydedilmez.
      let snapshot = current;
      for (const input of inputs) {
        const r = applyMovement(snapshot, input, ctx(actorId));
        if (!r.ok) return r;
        snapshot = r.value.snapshot;
      }
      persist(snapshot);
      return { ok: true, value: snapshot };
    },

    async confirmCount(current, input, actorId) {
      return commit(confirmCount(current, input, ctx(actorId)));
    },

    async confirmGeneralCount(current, input, actorId) {
      return commit(confirmGeneralCount(current, input, ctx(actorId)));
    },

    async saveProduct(current, input, actorId) {
      return commit(saveProduct(current, input, ctx(actorId)));
    },

    async savePersonnel(current, input, actorId) {
      const r = savePersonnel(current, input, ctx(actorId));
      if (!r.ok) return r;
      // Şifre özeti hesaplandıktan sonra hepsi birlikte yazılır.
      if (r.value.passwordChanged) setCredential(r.value.person.id, await hashPassword(input.password!));
      return commit(r);
    },

    async deletePersonnel(current, personnelId, actorId) {
      const r = deletePersonnel(current, personnelId, ctx(actorId));
      if (r.ok) setCredential(personnelId, null);
      return commit(r);
    },

    async createLocation(current, input, actorId) {
      return commit(createLocation(current, input, ctx(actorId)));
    },

    async createCategory(current, input, actorId) {
      return commit(createCategory(current, input, ctx(actorId)));
    },

    async loadActivity(actorId) {
      const actor = read()?.personnel.find((p) => p.id === actorId);
      if (!actor || !canSignIn(actor) || !canViewActivity(actor.role)) return { ok: false, error: "Etkinlik logu yalnızca Yönetici tarafından görüntülenebilir." };
      return { ok: true, value: readActivity() };
    },

    async reset(current, mode, actorId) {
      const actor = current.personnel.find((p) => p.id === actorId);
      if (!actor || !canSignIn(actor) || !canManageSettings(actor.role)) return { ok: false, error: "Sıfırlama işlemleri yalnızca Yönetici rolündedir." };
      const snapshot = resetSnapshot(current, mode, actorId);
      persist(snapshot);
      logActivity([
        activityEvent(ctx(actorId), "DATA_RESET", actor, null, mode === "empty" ? "Boş başlangıç: katalog, stok ve hareketler silindi." : "Örnek katalog ve açılış stoğu yeniden yüklendi."),
      ]);
      return { ok: true, value: snapshot };
    },

    subscribe(onChange) {
      const handler = (e: StorageEvent) => {
        if (e.key === STORAGE_KEY || e.key === SESSION_KEY) onChange();
      };
      window.addEventListener("storage", handler);
      return () => window.removeEventListener("storage", handler);
    },
  };
}
