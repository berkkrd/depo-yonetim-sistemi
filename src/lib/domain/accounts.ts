import { ROLE_LABEL, canManagePersonnel } from "./constants";
import { activityEvent } from "./activity";
import {
  PersonnelInputSchema,
  SetupInputSchema,
  firstZodError,
  type ActivityEvent,
  type ParsedPersonnelInput,
  type ParsedSetupInput,
  type Personnel,
  type PersonnelInput,
  type Result,
  type SetupInput,
  type Snapshot,
} from "./types";
import type { MovementContext } from "./movements";

/**
 * Kullanıcı hesapları — ilk kurulum, personel yönetimi, silme.
 * Saf fonksiyonlar: şifre özeti (hash) burada yapılmaz; veri kaynağı yapar. Supabase karşılığı:
 * bootstrap_admin / save_personnel / delete_personnel (supabase/schema.sql). Birini değiştiren diğerini de değiştirir.
 */

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Silinmemiş personel. */
export function livePersonnel(snapshot: Pick<Snapshot, "personnel">): Personnel[] {
  return snapshot.personnel.filter((p) => !p.deletedAt);
}

/** Giriş yapabilen, aktif Yönetici. Sistemde her zaman en az bir tane kalmalıdır. */
export function isLoginAdmin(p: Personnel): boolean {
  return p.role === "admin" && p.active && !p.deletedAt && p.hasLogin;
}

/** Giriş yapabilen aktif Yönetici yoksa ilk kurulum ekranı gösterilir. */
export function needsSetup(snapshot: Pick<Snapshot, "personnel">): boolean {
  return !snapshot.personnel.some(isLoginAdmin);
}

/** Oturum açabilecek durumda mı (aktif, silinmemiş, giriş hesabı var). */
export function canSignIn(p: Personnel): boolean {
  return p.active && !p.deletedAt && p.hasLogin;
}

/** Kullanıcı adı veya e-posta ile (büyük/küçük harf duyarsız) silinmemiş kişiyi bulur. */
export function findByIdentifier(snapshot: Pick<Snapshot, "personnel">, identifier: string): Personnel | undefined {
  // Kullanıcı adı ve e-posta ASCII'dir: tr-TR küçültme "I" harfini "ı" yapar, bu yüzden kullanılmaz.
  const key = identifier.trim().toLowerCase();
  if (!key) return undefined;
  return livePersonnel(snapshot).find((p) => p.username === key || (p.email !== null && p.email.toLowerCase() === key));
}

function identityConflict(snapshot: Snapshot, selfId: string | null, username: string | null, email: string | null): string | null {
  for (const p of livePersonnel(snapshot)) {
    if (p.id === selfId) continue;
    if (username && (p.username === username || p.email === username)) return `Bu kullanıcı adı zaten kullanılıyor: ${username}`;
    if (email && (p.email === email || p.username === email)) return `Bu e-posta başka bir kullanıcıda kayıtlı: ${email}`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// İlk kurulum
// ---------------------------------------------------------------------------
/**
 * İlk Yönetici hesabını oluşturur. Başlangıç verisindeki giriş hesabı olmayan Yönetici kaydı varsa
 * o kayıt sahiplenilir (açılış stoku hareketleri aynı kişide kalsın); yoksa yeni kayıt açılır.
 */
export function setupAdmin(
  snapshot: Snapshot,
  raw: SetupInput,
  ctx: Pick<MovementContext, "now" | "newId">,
): Result<{ snapshot: Snapshot; person: Personnel; input: ParsedSetupInput; events: ActivityEvent[] }> {
  if (!needsSetup(snapshot)) return fail("İlk kurulum zaten tamamlanmış. Giriş ekranını kullanın.");
  const parsed = SetupInputSchema.safeParse(raw);
  if (!parsed.success) return fail(firstZodError(parsed.error));
  const input = parsed.data;

  const claim = livePersonnel(snapshot).find((p) => p.role === "admin" && !p.hasLogin) ?? null;
  const conflict = identityConflict(snapshot, claim?.id ?? null, input.username, input.email);
  if (conflict) return fail(conflict);

  const person: Personnel = {
    id: claim?.id ?? ctx.newId(),
    fullName: input.fullName,
    title: input.title ?? claim?.title ?? "Yönetici",
    email: input.email,
    username: input.username,
    role: "admin",
    active: true,
    hasLogin: true,
    deletedAt: null,
    createdAt: claim?.createdAt ?? ctx.now,
  };
  const personnel = claim ? snapshot.personnel.map((p) => (p.id === person.id ? person : p)) : [...snapshot.personnel, person];
  const events = [
    activityEvent(ctx, "SETUP_COMPLETED", person, { id: person.id, label: person.fullName }, `İlk Yönetici hesabı oluşturuldu (${input.username}).`),
  ];
  return { ok: true, value: { snapshot: { ...snapshot, personnel }, person, input, events } };
}

// ---------------------------------------------------------------------------
// Personel ekleme / düzenleme
// ---------------------------------------------------------------------------
export function validatePersonnel(
  snapshot: Snapshot,
  raw: PersonnelInput,
  actorId: string,
): Result<{ input: ParsedPersonnelInput; existing: Personnel | null; actor: Personnel }> {
  const actor = snapshot.personnel.find((p) => p.id === actorId);
  if (!actor?.active || actor.deletedAt || !canManagePersonnel(actor.role)) {
    return fail("Personel yönetimi yalnızca Yönetici rolündedir.");
  }
  const parsed = PersonnelInputSchema.safeParse(raw);
  if (!parsed.success) return fail(firstZodError(parsed.error));
  const input = parsed.data;

  const existing = input.id ? (snapshot.personnel.find((p) => p.id === input.id && !p.deletedAt) ?? null) : null;
  if (input.id && !existing) return fail("Personel bulunamadı.");

  if (!existing && !input.password) return fail("Yeni kullanıcı için şifre belirleyin.");
  const willHaveLogin = (existing?.hasLogin ?? false) || !!input.password;
  if (willHaveLogin && !input.username) return fail("Giriş yapabilmesi için kullanıcı adı zorunludur.");

  const conflict = identityConflict(snapshot, existing?.id ?? null, input.username, input.email);
  if (conflict) return fail(conflict);

  if (existing && existing.id === actor.id && !input.active) return fail("Kendi hesabınızı pasife alamazsınız.");

  if (existing && isLoginAdmin(existing) && (input.role !== "admin" || !input.active)) {
    const others = snapshot.personnel.filter((p) => isLoginAdmin(p) && p.id !== existing.id);
    if (others.length === 0) return fail("Sistemde giriş yapabilen en az bir aktif Yönetici kalmalıdır.");
  }
  return { ok: true, value: { input, existing, actor } };
}

export function savePersonnel(
  snapshot: Snapshot,
  raw: PersonnelInput,
  ctx: MovementContext,
): Result<{ snapshot: Snapshot; person: Personnel; passwordChanged: boolean; events: ActivityEvent[] }> {
  const v = validatePersonnel(snapshot, raw, ctx.actorId);
  if (!v.ok) return v;
  const { input, existing, actor } = v.value;
  const person: Personnel = {
    id: existing?.id ?? ctx.newId(),
    fullName: input.fullName,
    title: input.title,
    email: input.email,
    username: input.username,
    role: input.role,
    active: input.active,
    hasLogin: (existing?.hasLogin ?? false) || !!input.password,
    deletedAt: null,
    createdAt: existing?.createdAt ?? ctx.now,
  };
  const personnel = existing
    ? snapshot.personnel.map((p) => (p.id === person.id ? person : p))
    : [...snapshot.personnel, person];
  return {
    ok: true,
    value: {
      snapshot: { ...snapshot, personnel },
      person,
      passwordChanged: !!input.password,
      events: personnelEvents(ctx, actor, existing, person, !!input.password),
    },
  };
}

/** Personel kaydındaki değişikliklerden etkinlik kayıtları (rol, durum, şifre, diğer alanlar ayrı ayrı). */
export function personnelEvents(
  ctx: Pick<MovementContext, "now" | "newId">,
  actor: Personnel,
  before: Personnel | null,
  after: Personnel,
  passwordSet: boolean,
): ActivityEvent[] {
  const target = { id: after.id, label: after.fullName };
  if (!before) {
    return [
      activityEvent(ctx, "USER_CREATED", actor, target, `${ROLE_LABEL[after.role]} · kullanıcı adı: ${after.username ?? "—"}${after.active ? "" : " · pasif"}`),
    ];
  }
  const events: ActivityEvent[] = [];
  if (before.role !== after.role) {
    events.push(activityEvent(ctx, "ROLE_CHANGED", actor, target, `${ROLE_LABEL[before.role]} → ${ROLE_LABEL[after.role]}`));
  }
  if (before.active !== after.active) {
    events.push(activityEvent(ctx, "STATUS_CHANGED", actor, target, after.active ? "Pasif → Aktif" : "Aktif → Pasif"));
  }
  const changed: string[] = [];
  if (before.fullName !== after.fullName) changed.push(`ad: ${before.fullName} → ${after.fullName}`);
  if (before.title !== after.title) changed.push("unvan");
  if (before.email !== after.email) changed.push(`e-posta: ${before.email ?? "—"} → ${after.email ?? "—"}`);
  if (before.username !== after.username) changed.push(`kullanıcı adı: ${before.username ?? "—"} → ${after.username ?? "—"}`);
  if (changed.length) events.push(activityEvent(ctx, "USER_UPDATED", actor, target, changed.join(" · ")));
  if (passwordSet) {
    events.push(activityEvent(ctx, "PASSWORD_SET", actor, target, before.hasLogin ? "Şifre Yönetici tarafından sıfırlandı." : "Giriş hesabı açıldı."));
  }
  return events;
}

// ---------------------------------------------------------------------------
// Silme
// ---------------------------------------------------------------------------
/** Silme sebebi açıklaması (arayüz butonu için); null ise silinebilir. */
export function deleteBlocker(snapshot: Pick<Snapshot, "personnel">, targetId: string, actorId: string): string | null {
  const actor = snapshot.personnel.find((p) => p.id === actorId);
  if (!actor?.active || actor.deletedAt || !canManagePersonnel(actor.role)) return "Kullanıcı silme yalnızca Yönetici rolündedir.";
  const target = snapshot.personnel.find((p) => p.id === targetId && !p.deletedAt);
  if (!target) return "Personel bulunamadı.";
  if (target.id === actor.id) return "Kendi hesabınızı silemezsiniz.";
  if (isLoginAdmin(target) && !snapshot.personnel.some((p) => isLoginAdmin(p) && p.id !== target.id)) {
    return "Son aktif Yönetici silinemez.";
  }
  return null;
}

/**
 * Kullanıcıyı siler: listelerden kalkar, giriş hesabı kapanır. Geçmiş hareket/sayım kayıtları ve
 * etkinlik logu değişmez (kişinin adı o kayıtlarda anlık görüntü olarak durur).
 */
export function deletePersonnel(
  snapshot: Snapshot,
  targetId: string,
  ctx: MovementContext,
): Result<{ snapshot: Snapshot; person: Personnel; events: ActivityEvent[] }> {
  const blocker = deleteBlocker(snapshot, targetId, ctx.actorId);
  if (blocker) return fail(blocker);
  const actor = snapshot.personnel.find((p) => p.id === ctx.actorId)!;
  const target = snapshot.personnel.find((p) => p.id === targetId)!;
  const person: Personnel = { ...target, active: false, hasLogin: false, deletedAt: ctx.now };
  const personnel = snapshot.personnel.map((p) => (p.id === person.id ? person : p));
  const events = [
    activityEvent(ctx, "USER_DELETED", actor, { id: target.id, label: target.fullName }, `${ROLE_LABEL[target.role]} · kullanıcı adı: ${target.username ?? "—"}`),
  ];
  return { ok: true, value: { snapshot: { ...snapshot, personnel }, person, events } };
}
