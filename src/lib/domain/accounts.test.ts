import { describe, expect, it } from "vitest";
import { buildSeedSnapshot, resetSnapshot } from "../seed";
import { hashPassword, verifyPassword } from "../auth/password";
import { deleteBlocker, deletePersonnel, findByIdentifier, needsSetup, savePersonnel, setupAdmin } from "./accounts";
import { createLocation } from "./locations";
import { applyMovement } from "./movements";
import { buildStockIndex, suggestSourceLocation } from "./stock";
import { SnapshotSchema, type PersonnelInput, type Snapshot } from "./types";

let counter = 0;
const ctx = (actorId: string) => ({ actorId, now: "2026-12-04T09:00:00.000Z", newId: () => `a-${++counter}` });

/** İlk kurulumu tamamlanmış snapshot (seed Yönetici kaydı sahiplenilir). */
function installed() {
  const seed = buildSeedSnapshot("catalog-with-stock");
  const r = setupAdmin(seed, { fullName: "Deneme Yönetici", title: "", username: "Deneme.Admin", email: "admin@ornek.local", password: "Guclu123" }, ctx(""));
  if (!r.ok) throw new Error(r.error);
  return { seed, s: r.value.snapshot, admin: r.value.person, events: r.value.events };
}

const newUser = (over: Partial<PersonnelInput> = {}): PersonnelInput => ({
  fullName: "Ayşe Depo",
  title: "",
  email: "",
  username: "ayse",
  role: "warehouse",
  active: true,
  password: "Depo2026x",
  ...over,
});

describe("ilk kurulum", () => {
  it("başlangıç verisinde giriş yapabilen Yönetici yoktur → kurulum gerekir", () => {
    expect(needsSetup(buildSeedSnapshot("catalog-with-stock"))).toBe(true);
  });

  it("seed Yönetici kaydını sahiplenir; açılış hareketleri aynı kişide kalır", () => {
    const { seed, s, admin, events } = installed();
    const seedAdmin = seed.personnel.find((p) => p.role === "admin")!;
    expect(admin.id).toBe(seedAdmin.id);
    expect(admin).toMatchObject({ fullName: "Deneme Yönetici", username: "deneme.admin", hasLogin: true, active: true });
    expect(s.personnel).toHaveLength(seed.personnel.length);
    expect(s.movements[0]!.personnelName).toBe("Sistem Yöneticisi"); // anlık görüntü değişmez
    expect(needsSetup(s)).toBe(false);
    expect(events.map((e) => e.type)).toEqual(["SETUP_COMPLETED"]);
  });

  it("kurulum tamamlandıktan sonra tekrar çalışmaz; zayıf şifre reddedilir", () => {
    const { s } = installed();
    expect(setupAdmin(s, { fullName: "X Y", title: "", username: "ikinci", email: "", password: "Guclu123" }, ctx("")).ok).toBe(false);
    const seed = buildSeedSnapshot("empty");
    expect(setupAdmin(seed, { fullName: "X Y", title: "", username: "admin", email: "", password: "kisa1" }, ctx(""))).toEqual({
      ok: false,
      error: "Şifre en az 8 karakter olmalı.",
    });
    expect(setupAdmin(seed, { fullName: "X Y", title: "", username: "admin", email: "", password: "sadeceharf" }, ctx("")).ok).toBe(false);
  });

  it("kullanıcı adı veya e-posta ile (harf duyarsız) bulunur", () => {
    const { s, admin } = installed();
    expect(findByIdentifier(s, "DENEME.ADMIN")?.id).toBe(admin.id);
    expect(findByIdentifier(s, " admin@ornek.local ")?.id).toBe(admin.id);
    expect(findByIdentifier(s, "yok")).toBeUndefined();
  });
});

describe("personel yönetimi ve etkinlik kayıtları", () => {
  it("yeni kullanıcı şifre ve kullanıcı adıyla eklenir; yalnızca Yönetici ekleyebilir", () => {
    const { s, admin } = installed();
    expect(savePersonnel(s, newUser({ password: "" }), ctx(admin.id))).toEqual({ ok: false, error: "Yeni kullanıcı için şifre belirleyin." });
    const r = savePersonnel(s, newUser(), ctx(admin.id));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.person).toMatchObject({ username: "ayse", hasLogin: true });
    expect(r.value.events.map((e) => e.type)).toEqual(["USER_CREATED"]);
    const warehouse = r.value.person;
    expect(savePersonnel(r.value.snapshot, newUser({ username: "baska" }), ctx(warehouse.id)).ok).toBe(false);
    expect(savePersonnel(r.value.snapshot, newUser({ fullName: "Diğer" }), ctx(admin.id))).toEqual({
      ok: false,
      error: "Bu kullanıcı adı zaten kullanılıyor: ayse",
    });
  });

  it("rol, durum ve şifre değişiklikleri ayrı olay olarak kaydedilir", () => {
    const { s, admin } = installed();
    const created = savePersonnel(s, newUser(), ctx(admin.id));
    if (!created.ok) throw new Error(created.error);
    const p = created.value.person;
    const r = savePersonnel(
      created.value.snapshot,
      { id: p.id, fullName: p.fullName, title: "", email: "", username: p.username!, role: "viewer", active: false, password: "Yeni2026x" },
      ctx(admin.id),
    );
    expect(r.ok && r.value.events.map((e) => e.type)).toEqual(["ROLE_CHANGED", "STATUS_CHANGED", "PASSWORD_SET"]);
    expect(r.ok && r.value.events[0]!.detail).toBe("Depo Sorumlusu → Görüntüleyici");
  });

  it("son giriş yapabilen Yönetici pasife alınamaz, rolü düşürülemez; kendi hesabını pasife alamaz", () => {
    const { s, admin } = installed();
    const base = { id: admin.id, fullName: admin.fullName, title: "", email: admin.email ?? "", username: admin.username! };
    expect(savePersonnel(s, { ...base, role: "warehouse", active: true }, ctx(admin.id))).toEqual({
      ok: false,
      error: "Sistemde giriş yapabilen en az bir aktif Yönetici kalmalıdır.",
    });
    expect(savePersonnel(s, { ...base, role: "admin", active: false }, ctx(admin.id))).toEqual({ ok: false, error: "Kendi hesabınızı pasife alamazsınız." });
  });
});

describe("kullanıcı silme", () => {
  it("yalnızca Yönetici siler; kendini ve son Yöneticiyi silemez", () => {
    const { s, admin } = installed();
    const withUser = savePersonnel(s, newUser(), ctx(admin.id));
    if (!withUser.ok) throw new Error(withUser.error);
    const user = withUser.value.person;
    expect(deleteBlocker(withUser.value.snapshot, admin.id, admin.id)).toBe("Kendi hesabınızı silemezsiniz.");
    expect(deleteBlocker(withUser.value.snapshot, admin.id, user.id)).toBe("Kullanıcı silme yalnızca Yönetici rolündedir.");

    // İkinci Yönetici, ilk Yöneticiyi silebilir; sonra kalan son Yönetici silinemez.
    const second = savePersonnel(withUser.value.snapshot, newUser({ fullName: "İkinci Yönetici", username: "admin2", role: "admin" }), ctx(admin.id));
    if (!second.ok) throw new Error(second.error);
    const del = deletePersonnel(second.value.snapshot, admin.id, ctx(second.value.person.id));
    expect(del.ok).toBe(true);
    if (!del.ok) return;
    expect(del.value.person).toMatchObject({ active: false, hasLogin: false, deletedAt: "2026-12-04T09:00:00.000Z" });
    expect(del.value.events[0]).toMatchObject({ type: "USER_DELETED", targetId: admin.id, actorId: second.value.person.id });
    expect(deleteBlocker(del.value.snapshot, second.value.person.id, second.value.person.id)).toBe("Kendi hesabınızı silemezsiniz.");
  });

  it("silinen kullanıcının hareketleri adıyla korunur; kullanıcı adı yeniden kullanılabilir", () => {
    const { s, admin } = installed();
    const created = savePersonnel(s, newUser(), ctx(admin.id));
    if (!created.ok) throw new Error(created.error);
    const user = created.value.person;
    const product = s.products.find((p) => p.sku === "STK-AG-0008")!;
    const moved = applyMovement(
      created.value.snapshot,
      { type: "IN", productId: product.id, quantity: 2, fromLocationId: null, toLocationId: s.locations[0]!.id, serialNumbers: [], reference: "", note: "" },
      ctx(user.id),
    );
    if (!moved.ok) throw new Error(moved.error);
    const del = deletePersonnel(moved.value.snapshot, user.id, ctx(admin.id));
    if (!del.ok) throw new Error(del.error);
    expect(del.value.snapshot.movements[0]).toMatchObject({ personnelId: user.id, personnelName: "Ayşe Depo" });
    expect(findByIdentifier(del.value.snapshot, "ayse")).toBeUndefined();
    expect(savePersonnel(del.value.snapshot, newUser({ fullName: "Ayşe Yeni" }), ctx(admin.id)).ok).toBe(true);
  });
});

describe("lokasyon ekleme", () => {
  it("Yönetici yeni depo ekler; kod ve ad benzersizdir; stok işlemleri yeni depoyu kabul eder", () => {
    const { s, admin } = installed();
    const r = createLocation(s, { code: "d27", name: "Depo 4", shortName: "", description: "Yeni harici depo" }, ctx(admin.id));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.location).toMatchObject({ code: "D27", shortName: "Depo 4", sortOrder: 5 });
    expect(r.value.events[0]).toMatchObject({ type: "LOCATION_CREATED", targetLabel: "Depo 4" });
    expect(createLocation(r.value.snapshot, { code: "D27", name: "Başka", shortName: "", description: "" }, ctx(admin.id)).ok).toBe(false);
    expect(createLocation(r.value.snapshot, { code: "D28", name: "depo 4", shortName: "", description: "" }, ctx(admin.id)).ok).toBe(false);

    const product = s.products.find((p) => p.sku === "STK-AG-0008")!;
    const moved = applyMovement(
      r.value.snapshot,
      { type: "TRANSFER", productId: product.id, quantity: 3, fromLocationId: s.locations.find((l) => l.code === "D1")!.id, toLocationId: r.value.location.id, serialNumbers: [], reference: "", note: "" },
      ctx(admin.id),
    );
    expect(moved.ok).toBe(true);
  });

  it("Depo Sorumlusu lokasyon ekleyemez", () => {
    const { s } = installed();
    const wh = s.personnel.find((p) => p.role === "warehouse")!;
    expect(createLocation(s, { code: "D30", name: "Depo X", shortName: "", description: "" }, ctx(wh.id))).toEqual({
      ok: false,
      error: "Lokasyon ekleme yalnızca Yönetici rolündedir.",
    });
  });
});

describe("transfer kaynak önerisi", () => {
  const ids = (s: Snapshot) => s.locations.map((l) => l.id);
  it("stok tek lokasyondaysa otomatik, birden fazlaysa seçim, hiç yoksa bilgi", () => {
    const s = buildSeedSnapshot("catalog-with-stock");
    const index = buildStockIndex(s);
    const byStockCount = (n: number) =>
      s.products.find((p) => ids(s).filter((l) => (index.get(p.id)?.get(l) ?? 0) > 0).length === n)!;
    const single = byStockCount(1);
    const multi = byStockCount(2);
    const none = byStockCount(0);
    const auto = suggestSourceLocation(index, single.id, ids(s));
    expect(auto.kind).toBe("auto");
    expect(auto.kind === "auto" && (index.get(single.id)?.get(auto.locationId) ?? 0)).toBeGreaterThan(0);
    expect(suggestSourceLocation(index, multi.id, ids(s))).toMatchObject({ kind: "choose" });
    expect(suggestSourceLocation(index, none.id, ids(s))).toEqual({ kind: "none" });
  });
});

describe("şifre özeti ve eski veri", () => {
  it("PBKDF2 özeti doğrular, yanlış şifreyi reddeder; şifre düz metin saklanmaz", async () => {
    const h = await hashPassword("Guclu123", 1000);
    expect(JSON.stringify(h)).not.toContain("Guclu123");
    expect(await verifyPassword("Guclu123", h)).toBe(true);
    expect(await verifyPassword("guclu123", h)).toBe(false);
  });

  it("giriş alanları olmayan eski personel verisi okunabilir", () => {
    const s = buildSeedSnapshot("empty");
    const legacy = { ...s, personnel: s.personnel.map(({ username: _u, hasLogin: _h, deletedAt: _d, ...rest }) => rest) };
    const parsed = SnapshotSchema.parse(JSON.parse(JSON.stringify(legacy)));
    expect(parsed.personnel[0]).toMatchObject({ username: null, hasLogin: false, deletedAt: null });
    expect(needsSetup(parsed)).toBe(true);
  });

  it("sıfırlama kullanıcıları ve eklenen lokasyonları korur", () => {
    const { s, admin } = installed();
    const loc = createLocation(s, { code: "D27", name: "Depo 4", shortName: "", description: "" }, ctx(admin.id));
    if (!loc.ok) throw new Error(loc.error);
    const empty = resetSnapshot(loc.value.snapshot, "empty", admin.id);
    expect(empty.personnel).toBe(loc.value.snapshot.personnel);
    expect(empty.locations.map((l) => l.code)).toContain("D27");
    expect(empty.movements).toHaveLength(0);
    const full = resetSnapshot(empty, "catalog-with-stock", admin.id);
    expect(full.movements.every((m) => m.personnelId === admin.id)).toBe(true);
    expect(needsSetup(full)).toBe(false);
  });
});
