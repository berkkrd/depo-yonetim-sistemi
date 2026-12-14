import { newUuid } from "../uuid";
import { createClient, type PostgrestError } from "@supabase/supabase-js";
import { deleteBlocker, validatePersonnel } from "../domain/accounts";
import { validateCategory } from "../domain/categories";
import { saveProduct, validateProduct } from "../domain/catalog";
import { canViewActivity } from "../domain/constants";
import { confirmCount, confirmGeneralCount } from "../domain/counts";
import { validateLocation } from "../domain/locations";
import { applyMovement } from "../domain/movements";
import {
  ActivityEventSchema,
  PasswordSchema,
  SetupInputSchema,
  SnapshotSchema,
  firstZodError,
  type Result,
  type Snapshot,
} from "../domain/types";
import type { InventoryRepository } from "./repository";

/** Hareket geçmişinden belleğe alınan en fazla kayıt. */
const MOVEMENT_LIMIT = 5000;

interface LocationRow { id: string; code: string; name: string; short_name: string; description: string | null; sort_order: number }
interface PersonnelRow {
  id: string; full_name: string; title: string | null; email: string | null; role: string; active: boolean; created_at: string;
  username: string | null; auth_user_id: string | null; deleted_at: string | null;
}
interface ActivityRow {
  id: string; created_at: string; type: string; actor_id: string | null; actor_name: string | null;
  target_id: string | null; target_label: string | null; detail: string | null;
}
interface CategoryRow { key: string; label: string; sku_prefix: string; sort_order: number; is_system: boolean; created_at: string | null }
interface ProductRow {
  id: string; sku: string; name: string; brand: string | null; model: string | null; category: string; unit: string;
  critical_threshold: number; unit_cost: number | string | null; is_serialized: boolean; description: string | null;
  active: boolean; created_at: string; updated_at: string;
}
interface StockRow { product_id: string; location_id: string; quantity: number }
interface SerialRow { id: string; product_id: string; serial_number: string; location_id: string | null; status: string; updated_at: string }
interface MovementRow {
  id: string; created_at: string; type: string; product_id: string; quantity: number;
  from_location_id: string | null; to_location_id: string | null; serial_numbers: string[];
  personnel_id: string; personnel_name: string; reference: string | null; note: string | null;
}

interface CountRow {
  id: string; created_at: string; location_id: string; kind: string; personnel_id: string; personnel_name: string;
  counted_lines: number; adjusted_lines: number; note: string | null;
}

function unwrap<T>(res: { data: T | null; error: PostgrestError | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/** Supabase Auth'un İngilizce hata metinlerini kullanıcıya Türkçe açıklar. */
function authError(message: string): string {
  if (/already registered|already exists/i.test(message)) return "Bu e-posta ile zaten bir giriş hesabı var.";
  if (/password/i.test(message) && /(least|short|weak)/i.test(message)) return "Şifre Supabase şifre politikasına uymuyor (daha uzun/karmaşık bir şifre deneyin).";
  if (/rate limit/i.test(message)) return "Çok fazla deneme yapıldı. Bir süre sonra tekrar deneyin.";
  if (/signups not allowed|signup.*disabled/i.test(message)) return "Supabase projesinde e-posta ile kayıt kapalı. Authentication → Providers → Email ayarını açın.";
  return message;
}

const errorOf = (e: unknown): { ok: false; error: string } => ({
  ok: false,
  error: e instanceof Error ? e.message : "Beklenmeyen veritabanı hatası.",
});

const GENERIC_LOGIN_ERROR = "Kullanıcı adı / e-posta veya şifre hatalı.";

/**
 * Supabase veri kaynağı. Kimlik doğrulama Supabase Auth'tadır (e-posta + şifre); personnel.auth_user_id
 * oturumdaki kullanıcıyı personel kaydına bağlar. Okuma RLS ile yalnızca giriş yapmış aktif personele,
 * yazma yetkisi RPC'lerde (supabase/schema.sql) kontrol edilir — arayüzdeki kontroller yalnızca hızlı geri bildirimdir.
 */
export function createSupabaseRepository(url: string, anonKey: string): InventoryRepository {
  const db = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "ornek-depo:supabase-auth" } });

  /**
   * Yönetici başka biri için Auth hesabı açarken kendi oturumu bozulmasın diye ayrı, oturum saklamayan istemci.
   * Projede e-posta doğrulaması açıksa yeni kullanıcı e-postasını doğruladıktan sonra giriş yapabilir.
   */
  async function signUpOther(email: string, password: string): Promise<Result<string>> {
    const side = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, storageKey: "ornek-depo:supabase-signup" } });
    const { data, error } = await side.auth.signUp({ email, password });
    if (error) return { ok: false, error: authError(error.message) };
    if (!data.user?.id) return { ok: false, error: "Giriş hesabı oluşturulamadı." };
    // E-posta zaten kayıtlıysa Supabase sahte bir kullanıcı döndürür (kimlik listesi boş).
    if (data.user.identities && data.user.identities.length === 0) return { ok: false, error: `Bu e-posta ile zaten bir giriş hesabı var: ${email}` };
    return { ok: true, value: data.user.id };
  }

  async function currentPersonnelId(): Promise<string | null> {
    const { data, error } = await db.rpc("current_personnel_id");
    if (error) throw new Error(error.message);
    return (data as string | null) ?? null;
  }

  async function load(): Promise<Snapshot> {
    const [locations, categories, personnel, products, stock, serials, movements, counts] = await Promise.all([
      db.from("locations").select("*").order("sort_order").then((r) => unwrap<LocationRow[]>(r)),
      db.from("product_categories").select("*").order("sort_order").then((r) => unwrap<CategoryRow[]>(r)),
      db.from("personnel").select("*").order("full_name").then((r) => unwrap<PersonnelRow[]>(r)),
      db.from("products").select("*").order("sku").then((r) => unwrap<ProductRow[]>(r)),
      db.from("stock_levels").select("*").then((r) => unwrap<StockRow[]>(r)),
      db.from("serial_items").select("*").then((r) => unwrap<SerialRow[]>(r)),
      db
        .from("stock_movements")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(MOVEMENT_LIMIT)
        .then((r) => unwrap<MovementRow[]>(r)),
      db
        .from("stock_counts")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(MOVEMENT_LIMIT)
        .then((r) => unwrap<CountRow[]>(r)),
    ]);

    // Şema ile uygulama tipleri arasındaki sözleşmeyi çalışma zamanında doğrula.
    return SnapshotSchema.parse({
      locations: locations.map((l) => ({
        id: l.id, code: l.code, name: l.name, shortName: l.short_name, description: l.description, sortOrder: l.sort_order,
      })),
      categories: categories.map((c) => ({
        key: c.key, label: c.label, skuPrefix: c.sku_prefix, sortOrder: c.sort_order, isSystem: c.is_system, createdAt: c.created_at,
      })),
      personnel: personnel.map((p) => ({
        id: p.id, fullName: p.full_name, title: p.title, email: p.email, role: p.role, active: p.active, createdAt: p.created_at,
        username: p.username, hasLogin: p.auth_user_id !== null, deletedAt: p.deleted_at,
      })),
      products: products.map((p) => ({
        id: p.id, sku: p.sku, name: p.name, brand: p.brand, model: p.model, category: p.category, unit: p.unit,
        criticalThreshold: p.critical_threshold, unitCost: p.unit_cost === null ? null : Number(p.unit_cost),
        isSerialized: p.is_serialized, description: p.description, active: p.active,
        createdAt: p.created_at, updatedAt: p.updated_at,
      })),
      stock: stock.map((s) => ({ productId: s.product_id, locationId: s.location_id, quantity: s.quantity })),
      serials: serials.map((s) => ({
        id: s.id, productId: s.product_id, serialNumber: s.serial_number, locationId: s.location_id,
        status: s.status, updatedAt: s.updated_at,
      })),
      movements: movements.map((m) => ({
        id: m.id, createdAt: m.created_at, type: m.type, productId: m.product_id, quantity: m.quantity,
        fromLocationId: m.from_location_id, toLocationId: m.to_location_id, serialNumbers: m.serial_numbers ?? [],
        personnelId: m.personnel_id, personnelName: m.personnel_name, reference: m.reference, note: m.note,
      })),
      counts: counts.map((c) => ({
        id: c.id, createdAt: c.created_at, locationId: c.location_id, kind: c.kind, personnelId: c.personnel_id,
        personnelName: c.personnel_name, countedLines: c.counted_lines, adjustedLines: c.adjusted_lines, note: c.note,
      })),
    });
  }

  async function reloaded(): Promise<Result<Snapshot>> {
    return { ok: true, value: await load() };
  }

  return {
    kind: "supabase",
    load,

    async authStatus() {
      const { data: setup, error } = await db.rpc("setup_required");
      if (error) throw new Error(`${error.message} — supabase/schema.sql güncel sürümünün çalıştırıldığından emin olun.`);
      const { data } = await db.auth.getSession();
      if (!data.session) return { setupRequired: setup === true, personnelId: null };
      const personnelId = await currentPersonnelId();
      if (!personnelId) {
        await db.auth.signOut();
        return { setupRequired: setup === true, personnelId: null, notice: "Hesabınız pasife alındı veya silindi. Yöneticinize başvurun." };
      }
      return { setupRequired: false, personnelId };
    },

    async setupAdmin(raw) {
      const parsed = SetupInputSchema.safeParse(raw);
      if (!parsed.success) return { ok: false, error: firstZodError(parsed.error) };
      const input = parsed.data;
      if (!input.email) return { ok: false, error: "Supabase modunda Yönetici için e-posta zorunludur (giriş hesabı e-postaya bağlıdır)." };
      try {
        const { data, error } = await db.auth.signUp({ email: input.email, password: input.password });
        if (error) return { ok: false, error: authError(error.message) };
        if (!data.user?.id) return { ok: false, error: "Giriş hesabı oluşturulamadı." };
        const { data: id, error: e2 } = await db.rpc("bootstrap_admin", {
          p_auth_user_id: data.user.id,
          p_full_name: input.fullName,
          p_username: input.username,
          p_title: input.title ?? "",
        });
        if (e2) return { ok: false, error: e2.message };
        if (!data.session) {
          return { ok: true, value: { personnelId: null, notice: "Yönetici hesabı oluşturuldu. E-postanıza gelen doğrulama bağlantısını açtıktan sonra giriş yapın." } };
        }
        await db.rpc("log_session_event", { p_type: "LOGIN" });
        return { ok: true, value: { personnelId: id as string } };
      } catch (e) {
        return errorOf(e);
      }
    },

    async login(identifier, password) {
      const key = identifier.trim().toLowerCase();
      if (!key || !password) return { ok: false, error: "Kullanıcı adı / e-posta ve şifre girin." };
      try {
        const email = key.includes("@") ? key : ((await db.rpc("login_email", { p_identifier: key })).data as string | null);
        const { error } = email ? await db.auth.signInWithPassword({ email, password }) : { error: { message: "unknown user" } };
        if (error) {
          await db.rpc("log_failed_login", { p_identifier: key, p_reason: email ? "hatalı şifre veya doğrulanmamış e-posta" : "kullanıcı bulunamadı" });
          return { ok: false, error: /confirm/i.test(error.message) ? "E-posta adresiniz henüz doğrulanmadı. Gelen kutunuzu kontrol edin." : GENERIC_LOGIN_ERROR };
        }
        const personnelId = await currentPersonnelId();
        if (!personnelId) {
          await db.auth.signOut();
          await db.rpc("log_failed_login", { p_identifier: key, p_reason: "hesap pasif veya silinmiş" });
          return { ok: false, error: "Hesabınız pasif. Yöneticinize başvurun." };
        }
        await db.rpc("log_session_event", { p_type: "LOGIN" });
        return { ok: true, value: { personnelId } };
      } catch (e) {
        return errorOf(e);
      }
    },

    async logout() {
      await db.rpc("log_session_event", { p_type: "LOGOUT" });
      await db.auth.signOut();
    },

    async changeOwnPassword(_personnelId, currentPassword, nextPassword) {
      const parsed = PasswordSchema.safeParse(nextPassword);
      if (!parsed.success) return { ok: false, error: firstZodError(parsed.error) };
      if (currentPassword === nextPassword) return { ok: false, error: "Yeni şifre mevcut şifreden farklı olmalı." };
      const { data } = await db.auth.getUser();
      const email = data.user?.email;
      if (!email) return { ok: false, error: "Oturum geçersiz. Yeniden giriş yapın." };
      const check = await db.auth.signInWithPassword({ email, password: currentPassword });
      if (check.error) return { ok: false, error: "Mevcut şifre hatalı." };
      const { error } = await db.auth.updateUser({ password: nextPassword });
      if (error) return { ok: false, error: authError(error.message) };
      await db.rpc("log_session_event", { p_type: "PASSWORD_CHANGED" });
      return { ok: true, value: null };
    },

    async applyMovements(current, inputs, actorId) {
      // Önce yerel kurallarla hızlı geri bildirim; asıl karar veritabanındaki RPC'de.
      let check = current;
      const movements = [];
      for (const input of inputs) {
        const r = applyMovement(check, input, { actorId, now: new Date().toISOString(), newId: newUuid });
        if (!r.ok) return r;
        check = r.value.snapshot;
        movements.push(r.value.movement);
      }
      // Her hareket veritabanında kendi içinde atomiktir; biri reddedilirse sonrakiler gönderilmez.
      let done = 0;
      try {
        for (const m of movements) {
          const { error } = await db.rpc("apply_stock_movement", {
            p_type: m.type,
            p_product_id: m.productId,
            p_quantity: m.quantity,
            p_from_location: m.fromLocationId,
            p_to_location: m.toLocationId,
            p_serial_numbers: m.serialNumbers,
            p_personnel_id: actorId,
            p_reference: m.reference ?? "",
            p_note: m.note ?? "",
          });
          if (error) {
            const prefix = movements.length > 1 ? `${done}/${movements.length} işlem kaydedildi. ` : "";
            return { ok: false, error: prefix + error.message };
          }
          done++;
        }
        return await reloaded();
      } catch (e) {
        return errorOf(e);
      }
    },

    async confirmCount(current, input, actorId) {
      // Yerel ön doğrulama; asıl karar confirm_stock_count RPC'sinde (düzeltmeler + kayıt tek transaction).
      const check = confirmCount(current, input, { actorId, now: new Date().toISOString(), newId: newUuid });
      if (!check.ok) return check;
      try {
        const { error } = await db.rpc("confirm_stock_count", {
          p_location_id: input.locationId,
          p_personnel_id: actorId,
          p_note: input.note,
          p_counted_lines: input.countedLines,
          p_adjustments: input.adjustments.map((a) => ({
            product_id: a.productId,
            quantity: a.quantity,
            from_location_id: a.fromLocationId,
            to_location_id: a.toLocationId,
            reference: a.reference ?? "",
            note: a.note ?? "",
          })),
        });
        if (error) return { ok: false, error: error.message };
        return await reloaded();
      } catch (e) {
        return errorOf(e);
      }
    },

    async confirmGeneralCount(current, input, actorId) {
      const check = confirmGeneralCount(current, input, { actorId, now: new Date().toISOString(), newId: newUuid });
      if (!check.ok) return check;
      try {
        const { error } = await db.rpc("confirm_general_count", { p_personnel_id: actorId, p_note: input.note });
        if (error) return { ok: false, error: error.message };
        return await reloaded();
      } catch (e) {
        return errorOf(e);
      }
    },

    async saveProduct(current, raw, actorId) {
      const v = validateProduct(current, raw, actorId);
      if (!v.ok) return v;
      const { input, existing, opening } = v.value;
      if (!existing) {
        // Yeni kart (+ isteğe bağlı açılış stoğu) tek transaction'da: create_product().
        // Önce yerel kopyada denenir; seri no çakışması gibi hatalar sunucuya gitmeden gösterilir.
        const dry = saveProduct(current, raw, { actorId, now: new Date().toISOString(), newId: newUuid });
        if (!dry.ok) return dry;
        try {
          const { error } = await db.rpc("create_product", {
            p_personnel_id: actorId,
            p_sku: input.sku,
            p_name: input.name,
            p_brand: input.brand ?? "",
            p_model: input.model ?? "",
            p_category: input.category,
            p_unit: input.unit,
            p_critical_threshold: input.criticalThreshold,
            p_is_serialized: input.isSerialized,
            p_description: input.description ?? "",
            p_opening_location: opening?.locationId ?? null,
            p_opening_quantity: opening?.quantity ?? 0,
            p_opening_serials: opening?.serialNumbers ?? [],
            p_opening_reference: opening?.reference ?? "",
          });
          if (error) return { ok: false, error: error.message };
          return await reloaded();
        } catch (e) {
          return errorOf(e);
        }
      }
      const row = {
        sku: input.sku, name: input.name, brand: input.brand, model: input.model, category: input.category,
        unit: input.unit, critical_threshold: input.criticalThreshold, unit_cost: input.unitCost,
        is_serialized: input.isSerialized, description: input.description, active: input.active,
      };
      try {
        const { error } = await db.from("products").update(row).eq("id", existing.id);
        if (error) return { ok: false, error: error.code === "23505" ? `Bu SKU zaten kullanılıyor: ${input.sku}` : error.message };
        return await reloaded();
      } catch (e) {
        return errorOf(e);
      }
    },

    async savePersonnel(current, raw, actorId) {
      const v = validatePersonnel(current, raw, actorId);
      if (!v.ok) return v;
      const { input, existing } = v.value;
      try {
        let authUserId: string | null = null;
        if (input.password) {
          if (existing?.hasLogin) {
            return { ok: false, error: "Supabase modunda başka bir kullanıcının şifresi Supabase panelinden (Authentication → Users) sıfırlanır." };
          }
          if (!input.email) return { ok: false, error: "Supabase modunda giriş hesabı için e-posta zorunludur." };
          const created = await signUpOther(input.email, input.password);
          if (!created.ok) return created;
          authUserId = created.value;
        }
        const { error } = await db.rpc("save_personnel", {
          p_id: existing?.id ?? null,
          p_full_name: input.fullName,
          p_title: input.title ?? "",
          p_email: input.email ?? "",
          p_username: input.username ?? "",
          p_role: input.role,
          p_active: input.active,
          p_auth_user_id: authUserId,
        });
        if (error) return { ok: false, error: error.message };
        return await reloaded();
      } catch (e) {
        return errorOf(e);
      }
    },

    async deletePersonnel(current, personnelId, actorId) {
      const blocker = deleteBlocker(current, personnelId, actorId);
      if (blocker) return { ok: false, error: blocker };
      try {
        const { error } = await db.rpc("delete_personnel", { p_id: personnelId });
        if (error) return { ok: false, error: error.message };
        return await reloaded();
      } catch (e) {
        return errorOf(e);
      }
    },

    async createLocation(current, raw, actorId) {
      const v = validateLocation(current, raw, actorId);
      if (!v.ok) return v;
      const { input } = v.value;
      try {
        const { error } = await db.rpc("create_location", {
          p_code: input.code,
          p_name: input.name,
          p_short_name: input.shortName ?? "",
          p_description: input.description ?? "",
        });
        if (error) return { ok: false, error: error.message };
        return await reloaded();
      } catch (e) {
        return errorOf(e);
      }
    },

    async createCategory(current, raw, actorId) {
      const v = validateCategory(current, raw, actorId);
      if (!v.ok) return v;
      try {
        const { error } = await db.rpc("create_category", { p_label: v.value.label, p_sku_prefix: v.value.skuPrefix });
        if (error) return { ok: false, error: error.message };
        return await reloaded();
      } catch (e) {
        return errorOf(e);
      }
    },

    async loadActivity(actorId) {
      try {
        const snapshot = await load();
        const actor = snapshot.personnel.find((p) => p.id === actorId);
        if (!actor || !canViewActivity(actor.role)) return { ok: false, error: "Etkinlik logu yalnızca Yönetici tarafından görüntülenebilir." };
        const rows = unwrap<ActivityRow[]>(await db.from("activity_log").select("*").order("created_at", { ascending: false }).limit(MOVEMENT_LIMIT));
        return {
          ok: true,
          value: ActivityEventSchema.array().parse(
            rows.map((r) => ({
              id: r.id, createdAt: r.created_at, type: r.type, actorId: r.actor_id, actorName: r.actor_name,
              targetId: r.target_id, targetLabel: r.target_label, detail: r.detail,
            })),
          ),
        };
      } catch (e) {
        return errorOf(e);
      }
    },

    subscribe(onChange) {
      // Başka kullanıcıların işlemleri: sekmeye dönüldüğünde ve her 60 sn'de tazele.
      const onFocus = () => document.visibilityState === "visible" && onChange();
      document.addEventListener("visibilitychange", onFocus);
      const timer = window.setInterval(onFocus, 60_000);
      return () => {
        document.removeEventListener("visibilitychange", onFocus);
        window.clearInterval(timer);
      };
    },
  };
}
