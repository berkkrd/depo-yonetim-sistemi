/**
 * Varsayılan (sistem) kategorileri. Kategori listesi artık veride tutulur (snapshot.categories /
 * product_categories tablosu); bunlar her kurulumda bulunur, Yönetici "Yeni Kalem Ekle" içinden yenisini ekler.
 * Kodda kategori listesi sabitlenmez — ekranlar snapshot.categories'ten beslenir.
 */
export const DEFAULT_CATEGORIES = [
  { key: "network", label: "Ağ Ekipmanı", skuPrefix: "AG" },
  { key: "server_storage", label: "Sunucu & Depolama", skuPrefix: "SV" },
  { key: "power", label: "Güç & UPS", skuPrefix: "GU" },
  { key: "cabling", label: "Kablo & Bağlantı", skuPrefix: "KB" },
  { key: "end_user", label: "Son Kullanıcı Donanımı", skuPrefix: "SK" },
  { key: "field", label: "Saha / Kurulum Malzemesi", skuPrefix: "SH" },
  { key: "consumable", label: "Sarf Malzeme", skuPrefix: "SR" },
] as const;
export type DefaultCategoryKey = (typeof DEFAULT_CATEGORIES)[number]["key"];

/** Kategori SKU öneki: 2-4 büyük harf (Türkçe karakter yok — SKU deseniyle uyumlu). */
export const CATEGORY_PREFIX_PATTERN = /^[A-Z]{2,4}$/;
/** Sonradan eklenen kategorinin anahtarı önekten türetilir (TS ve SQL aynı kuralı uygular). */
export const customCategoryKey = (skuPrefix: string) => `cat_${skuPrefix.toLowerCase()}`;

/** Kritik stok uyarısı açıkken eşik kuralı (form ve Zod aynı metni kullanır). */
export const CRITICAL_THRESHOLD_MESSAGE = "Kritik stok uyarısı açıkken eşik en az 1 olmalıdır.";

/** Ürün kartı açılırken girilen başlangıç stoğu hareketinin açıklaması. */
export const OPENING_STOCK_NOTE = "Ürün kartı açılışında girilen başlangıç stoğu";

export const UNITS = ["adet", "metre", "kutu", "makara"] as const;
export type Unit = (typeof UNITS)[number];

export const UNIT_LABEL: Record<Unit, string> = {
  adet: "Adet",
  metre: "Metre",
  kutu: "Kutu",
  makara: "Makara",
};

export const ROLES = ["admin", "warehouse", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Yönetici",
  warehouse: "Depo Sorumlusu",
  viewer: "Görüntüleyici",
};

export const MOVEMENT_TYPES = ["IN", "OUT", "TRANSFER", "ADJUST"] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  IN: "Stok Girişi",
  OUT: "Stok Çıkışı",
  TRANSFER: "Transfer",
  ADJUST: "Sayım Düzeltmesi",
};

export const SERIAL_STATUS_LABEL = {
  in_stock: "Stokta",
  issued: "Çıkışı Yapıldı",
} as const;

/** Rol yetkileri — arayüz bunlara göre buton gösterir; stok kapısı da kontrol eder. */
export function canMoveStock(role: Role): boolean {
  return role === "admin" || role === "warehouse";
}
/** Ürün kartı ve kategori yönetimi yalnızca Yönetici'dedir. */
export function canManageCatalog(role: Role): boolean {
  return role === "admin";
}
export function canManagePersonnel(role: Role): boolean {
  return role === "admin";
}
/** Genel Sayım Onayı fiili sayım yapmadan tüm depoların sayacını sıfırlar; bu yüzden yalnızca Yönetici'dedir. */
export function canApproveGeneralCount(role: Role): boolean {
  return role === "admin";
}

/** Yeni lokasyon (depo) ekleme yalnızca Yönetici'dedir. */
export function canManageLocations(role: Role): boolean {
  return role === "admin";
}
/** Etkinlik / erişim logu yalnızca Yönetici tarafından görülür. */
export function canViewActivity(role: Role): boolean {
  return role === "admin";
}
/** Sistem ayarları (veri kaynağı, yedek, sıfırlama) yalnızca Yönetici'dedir. */
export function canManageSettings(role: Role): boolean {
  return role === "admin";
}

/**
 * Sayfa erişimi — menü ve sayfa koruması aynı tabloyu kullanır.
 * Listede olmayan sayfalar tüm giriş yapmış kullanıcılara açıktır.
 */
export const ROUTE_ACCESS: { prefix: string; allowed: (role: Role) => boolean; label: string }[] = [
  { prefix: "/sayim", allowed: canMoveStock, label: "Sayım" },
  { prefix: "/personel", allowed: canManagePersonnel, label: "Personel" },
  { prefix: "/etkinlik", allowed: canViewActivity, label: "Etkinlik Logu" },
  { prefix: "/ayarlar", allowed: canManageSettings, label: "Ayarlar" },
];
export function canAccessPath(role: Role, pathname: string): boolean {
  const rule = ROUTE_ACCESS.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  return rule ? rule.allowed(role) : true;
}

/** Sayım türleri: tek depo fiili sayımı veya tüm depolar için toplu (genel) sayım onayı. */
export const COUNT_KINDS = ["location", "general"] as const;
export type CountKind = (typeof COUNT_KINDS)[number];
export const COUNT_KIND_LABEL: Record<CountKind, string> = {
  location: "Depo Sayımı",
  general: "Genel Sayım Onayı",
};
/** Bir deponun son sayımından bu kadar gün geçince "sayım gecikti" uyarısı verilir. */
export const COUNT_DUE_DAYS = 30;

export const SKU_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,31}$/;

/** Lokasyon kodu: 2-12 karakter, büyük harf/rakam/tire (ör. D27, SAHA-1). */
export const LOCATION_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,11}$/;

/** Kullanıcı adı: 3-32 karakter, küçük harf/rakam ve . _ - */
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const PASSWORD_MIN_LENGTH = 8;
/** Oturum süresi (saat). Süre dolunca yeniden giriş istenir. */
export const SESSION_HOURS = 12;
/** Art arda bu kadar hatalı girişten sonra hesap kısa süre kilitlenir (Yerel Mod). */
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_SECONDS = 60;

/** Etkinlik / erişim logu olay türleri (stok hareketlerinden ayrı, değiştirilemez). */
export const ACTIVITY_TYPES = [
  "SETUP_COMPLETED",
  "LOGIN",
  "LOGOUT",
  "LOGIN_FAILED",
  "USER_CREATED",
  "USER_UPDATED",
  "USER_DELETED",
  "ROLE_CHANGED",
  "STATUS_CHANGED",
  "PASSWORD_SET",
  "PASSWORD_CHANGED",
  "LOCATION_CREATED",
  "CATEGORY_CREATED",
  "DATA_RESET",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export type ActivityGroup = "session" | "user" | "location" | "catalog" | "system";
export const ACTIVITY_META: Record<ActivityType, { label: string; group: ActivityGroup; tone: "brand" | "green" | "amber" | "red" | "slate" | "sky" }> = {
  SETUP_COMPLETED: { label: "İlk Kurulum", group: "system", tone: "brand" },
  LOGIN: { label: "Giriş", group: "session", tone: "green" },
  LOGOUT: { label: "Çıkış", group: "session", tone: "slate" },
  LOGIN_FAILED: { label: "Başarısız Giriş", group: "session", tone: "red" },
  USER_CREATED: { label: "Kullanıcı Eklendi", group: "user", tone: "sky" },
  USER_UPDATED: { label: "Kullanıcı Güncellendi", group: "user", tone: "slate" },
  USER_DELETED: { label: "Kullanıcı Silindi", group: "user", tone: "red" },
  ROLE_CHANGED: { label: "Rol Değişikliği", group: "user", tone: "amber" },
  STATUS_CHANGED: { label: "Durum Değişikliği", group: "user", tone: "amber" },
  PASSWORD_SET: { label: "Şifre Belirlendi", group: "user", tone: "slate" },
  PASSWORD_CHANGED: { label: "Şifre Değiştirildi", group: "user", tone: "slate" },
  LOCATION_CREATED: { label: "Lokasyon Eklendi", group: "location", tone: "brand" },
  CATEGORY_CREATED: { label: "Kategori Eklendi", group: "catalog", tone: "sky" },
  DATA_RESET: { label: "Veri Sıfırlama", group: "system", tone: "red" },
};
export const ACTIVITY_GROUP_LABEL: Record<ActivityGroup, string> = {
  session: "Oturum",
  user: "Kullanıcı yönetimi",
  location: "Lokasyon",
  catalog: "Katalog",
  system: "Sistem",
};
