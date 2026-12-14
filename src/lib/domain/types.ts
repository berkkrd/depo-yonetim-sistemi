import { z } from "zod";
import {
  ACTIVITY_TYPES,
  CATEGORY_PREFIX_PATTERN,
  CRITICAL_THRESHOLD_MESSAGE,
  COUNT_KINDS,
  DEFAULT_CATEGORIES,
  LOCATION_CODE_PATTERN,
  MOVEMENT_TYPES,
  PASSWORD_MIN_LENGTH,
  ROLES,
  SKU_PATTERN,
  UNITS,
  USERNAME_PATTERN,
} from "./constants";

const id = z.string().min(1);
const isoDate = z.string().min(1);

// ---------------------------------------------------------------------------
// Kayıtlar (veri kaynağından okunan, kalıcı)
// ---------------------------------------------------------------------------
export const LocationSchema = z.object({
  id,
  code: z.string(),
  name: z.string(),
  shortName: z.string(),
  description: z.string().nullable(),
  sortOrder: z.number().int(),
});
export type Location = z.infer<typeof LocationSchema>;

export const PersonnelSchema = z.object({
  id,
  fullName: z.string(),
  title: z.string().nullable(),
  email: z.string().nullable(),
  role: z.enum(ROLES),
  active: z.boolean(),
  createdAt: isoDate,
  /** Giriş adı (küçük harf). Eski kayıtlarda yoktur; şifre belirlenirken zorunlu olur. */
  username: z.string().nullable().default(null),
  /** Giriş hesabı (şifre / Supabase Auth bağlantısı) var mı. Şifresi olmayan kayıt giriş yapamaz. */
  hasLogin: z.boolean().default(false),
  /**
   * Silinme zamanı. Silinen kullanıcı listelerden kalkar ve giriş yapamaz; geçmiş hareket ve
   * sayım kayıtlarında adı (anlık görüntü) korunur — değiştirilemez kayıt kuralı.
   */
  deletedAt: z.string().nullable().default(null),
});
export type Personnel = z.infer<typeof PersonnelSchema>;

/** Ürün kategorisi. key ürün kartında saklanır; ad ve SKU öneki benzersizdir. */
export const CategorySchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  skuPrefix: z.string(),
  sortOrder: z.number().int(),
  /** Varsayılan 7 kategoriden biri mi. */
  isSystem: z.boolean(),
  createdAt: z.string().nullable(),
});
export type Category = z.infer<typeof CategorySchema>;

/** Varsayılan kategorilerden eksik olanları ekler (eski yerel veri ve boş tablo için). */
export function withDefaultCategories(categories: Category[]): Category[] {
  const keys = new Set(categories.map((c) => c.key));
  const missing: Category[] = DEFAULT_CATEGORIES.filter((d) => !keys.has(d.key)).map((d) => ({
    key: d.key,
    label: d.label,
    skuPrefix: d.skuPrefix,
    sortOrder: DEFAULT_CATEGORIES.findIndex((x) => x.key === d.key) + 1,
    isSystem: true,
    createdAt: null,
  }));
  return missing.length ? [...categories, ...missing] : categories;
}

export const ProductSchema = z.object({
  id,
  sku: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  /** Kategori anahtarı (snapshot.categories[].key). */
  category: z.string().min(1),
  unit: z.enum(UNITS),
  /**
   * Kritik stok eşiği (≥1) veya null = kritik stok uyarısı kapalı (yalnızca "Tükendi" çalışır).
   * Eski kayıtlardaki 0 eşiği anlamca "uyarı yok" olduğundan null'a çevrilir.
   */
  criticalThreshold: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .transform((v) => (v === 0 ? null : v)),
  unitCost: z.number().nonnegative().nullable(),
  isSerialized: z.boolean(),
  description: z.string().nullable(),
  active: z.boolean(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type Product = z.infer<typeof ProductSchema>;

export const StockLevelSchema = z.object({
  productId: id,
  locationId: id,
  quantity: z.number().int().nonnegative(),
});
export type StockLevel = z.infer<typeof StockLevelSchema>;

export const SerialItemSchema = z.object({
  id,
  productId: id,
  serialNumber: z.string(),
  locationId: id.nullable(),
  status: z.enum(["in_stock", "issued"]),
  updatedAt: isoDate,
});
export type SerialItem = z.infer<typeof SerialItemSchema>;

export const MovementSchema = z.object({
  id,
  createdAt: isoDate,
  type: z.enum(MOVEMENT_TYPES),
  productId: id,
  quantity: z.number().int().positive(),
  fromLocationId: id.nullable(),
  toLocationId: id.nullable(),
  serialNumbers: z.array(z.string()),
  personnelId: id,
  personnelName: z.string(),
  reference: z.string().nullable(),
  note: z.string().nullable(),
});
export type Movement = z.infer<typeof MovementSchema>;

/**
 * Onaylanmış sayım kaydı (değiştirilemez). Her depo için "son sayım tarihi" bu kayıtlardan türetilir.
 * Fark çıkmayan sayım da kaydedilir; düzeltmeler ayrıca ADJUST hareketi olarak yazılır.
 */
export const CountRecordSchema = z.object({
  id,
  createdAt: isoDate,
  locationId: id,
  kind: z.enum(COUNT_KINDS),
  personnelId: id,
  personnelName: z.string(),
  /** Fiili adedi girilen kalem sayısı (genel onayda 0). */
  countedLines: z.number().int().nonnegative(),
  /** Bu sayımla yazılan Sayım Düzeltmesi hareketi sayısı. */
  adjustedLines: z.number().int().nonnegative(),
  note: z.string().nullable(),
});
export type CountRecord = z.infer<typeof CountRecordSchema>;

/**
 * Etkinlik / erişim logu kaydı (değiştirilemez). Stok hareketlerinden ayrıdır; yalnızca Yönetici görür.
 * actor: olayı yapan (başarısız girişte bilinmiyorsa null) · target: etkilenen kullanıcı/lokasyon.
 */
export const ActivityEventSchema = z.object({
  id,
  createdAt: isoDate,
  type: z.enum(ACTIVITY_TYPES),
  actorId: id.nullable(),
  actorName: z.string().nullable(),
  targetId: z.string().nullable(),
  targetLabel: z.string().nullable(),
  detail: z.string().nullable(),
});
export type ActivityEvent = z.infer<typeof ActivityEventSchema>;

export const SnapshotSchema = z
  .object({
  locations: z.array(LocationSchema),
  /** Kategori listesi. Eski yerel verilerde yoktur; varsayılan 7 kategori her zaman tamamlanır. */
  categories: z.array(CategorySchema).default([]),
  personnel: z.array(PersonnelSchema),
  products: z.array(ProductSchema),
  stock: z.array(StockLevelSchema),
  serials: z.array(SerialItemSchema),
  /** En yeni hareket başta. */
  movements: z.array(MovementSchema),
  /** En yeni sayım başta. Eski yerel verilerde alan yoksa boş kabul edilir (veri kaybı olmasın). */
  counts: z.array(CountRecordSchema).default([]),
  })
  .transform((s) => ({ ...s, categories: withDefaultCategories(s.categories) }));
export type Snapshot = z.infer<typeof SnapshotSchema>;

// ---------------------------------------------------------------------------
// Girdiler (formlardan gelen komutlar)
// ---------------------------------------------------------------------------
const optionalText = z
  .string()
  .trim()
  .max(500)
  .transform((v) => (v === "" ? null : v));

export const MovementInputSchema = z.object({
  type: z.enum(MOVEMENT_TYPES),
  productId: id,
  /** Adet bazlı üründe zorunlu; seri numaralı üründe seri sayısından hesaplanır. */
  quantity: z.number().int().nonnegative(),
  fromLocationId: id.nullable(),
  toLocationId: id.nullable(),
  serialNumbers: z.array(z.string()),
  reference: optionalText,
  note: optionalText,
});
export type MovementInput = z.input<typeof MovementInputSchema>;
export type ParsedMovementInput = z.output<typeof MovementInputSchema>;

export const CountConfirmInputSchema = z.object({
  locationId: id,
  /** Fiili adedi girilen kalem sayısı. */
  countedLines: z.number().int().nonnegative(),
  note: z.string().trim().min(3, "Sayım açıklaması zorunludur (en az 3 karakter).").max(300),
  /** Farklar — yalnızca bu lokasyona ait ADJUST hareketleri. */
  adjustments: z.array(MovementInputSchema),
});
export type CountConfirmInput = z.input<typeof CountConfirmInputSchema>;

export const GeneralCountInputSchema = z.object({
  note: z.string().trim().min(3, "Genel sayım onayı için açıklama zorunludur (en az 3 karakter).").max(300),
});
export type GeneralCountInput = z.input<typeof GeneralCountInputSchema>;

export const ProductInputSchema = z
  .object({
    id: id.optional(),
    sku: z
      .string()
      .trim()
      .toUpperCase()
      .regex(SKU_PATTERN, "SKU 3-32 karakter olmalı; yalnızca büyük harf, rakam ve tire içerebilir."),
    name: z.string().trim().min(2, "Ürün adı en az 2 karakter olmalı.").max(120),
    brand: optionalText,
    model: optionalText,
    category: z.string("Kategori seçin.").min(1, "Kategori seçin."),
    unit: z.enum(UNITS),
    /** null: kritik stok uyarısı kapalı. Açıkken en az 1 (0 kabul edilmez). */
    criticalThreshold: z
      .number(CRITICAL_THRESHOLD_MESSAGE)
      .int("Kritik stok eşiği tam sayı olmalı.")
      .min(1, CRITICAL_THRESHOLD_MESSAGE)
      .nullable(),
    unitCost: z.number().min(0, "Birim maliyet negatif olamaz.").nullable(),
    isSerialized: z.boolean(),
    description: optionalText,
    active: z.boolean(),
    /**
     * Yalnızca yeni kartta: isteğe bağlı açılış stoğu. Doluysa kart ile birlikte hedef lokasyona
     * IN (Stok Girişi) hareketi yazılır — hepsi ya da hiçbiri. Seri takipli üründe miktar seri sayısıdır.
     */
    opening: z
      .object({
        locationId: z.string().min(1, "Açılış stoğu için hedef lokasyon seçin."),
        quantity: z.number("Açılış miktarı bir sayı olmalı.").int("Açılış miktarı tam sayı olmalı.").min(0, "Açılış miktarı negatif olamaz."),
        serialNumbers: z.array(z.string()).default([]),
        reference: z.string().trim().max(500).nullish().transform((v) => (v ? v : null)),
      })
      .nullable()
      .default(null),
  })
  .refine((p) => !p.isSerialized || p.unit === "adet", {
    message: "Seri numaralı ürünlerin birimi Adet olmalıdır.",
    path: ["unit"],
  });
export type ProductInput = z.input<typeof ProductInputSchema>;
export type ParsedProductInput = z.output<typeof ProductInputSchema>;

const fullNameSchema = z.string().trim().min(2, "Ad soyad en az 2 karakter olmalı.").max(80);
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.email("Geçerli bir e-posta girin.").nullable());
const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => (v === "" ? null : v))
  .pipe(
    z
      .string()
      .regex(USERNAME_PATTERN, "Kullanıcı adı 3-32 karakter olmalı; küçük harf, rakam ve . _ - içerebilir (Türkçe karakter kullanmayın).")
      .nullable(),
  );

/** Şifre kuralı: en az 8 karakter, en az bir harf ve bir rakam. */
export const PasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Şifre en az ${PASSWORD_MIN_LENGTH} karakter olmalı.`)
  .max(128, "Şifre en fazla 128 karakter olabilir.")
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), "Şifre en az bir harf ve bir rakam içermelidir.");

export const PersonnelInputSchema = z.object({
  id: id.optional(),
  fullName: fullNameSchema,
  title: optionalText,
  email: emailSchema,
  username: usernameSchema.default(null),
  role: z.enum(ROLES),
  active: z.boolean(),
  /**
   * Yeni kullanıcıda zorunlu; mevcut kullanıcıda girilirse şifre belirlenir/sıfırlanır.
   * Domain yalnızca kuralı doğrular; özetleme (hash) veri kaynağında yapılır, şifre snapshot'a yazılmaz.
   */
  password: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(PasswordSchema.optional()),
});
export type PersonnelInput = z.input<typeof PersonnelInputSchema>;
export type ParsedPersonnelInput = z.output<typeof PersonnelInputSchema>;

/** İlk kurulum: ilk Yönetici hesabı (kullanıcı adı ve/veya e-posta ile giriş yapar). */
export const SetupInputSchema = z.object({
  fullName: fullNameSchema,
  title: optionalText,
  username: usernameSchema.pipe(z.string("Kullanıcı adı zorunludur.")),
  email: emailSchema,
  password: PasswordSchema,
});
export type SetupInput = z.input<typeof SetupInputSchema>;
export type ParsedSetupInput = z.output<typeof SetupInputSchema>;

export const LocationInputSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(LOCATION_CODE_PATTERN, "Lokasyon kodu 2-12 karakter olmalı; büyük harf, rakam ve tire içerebilir (ör. D27)."),
  name: z.string().trim().min(2, "Lokasyon adı en az 2 karakter olmalı.").max(60),
  /** Boşsa addan türetilir (kart ve tablolarda kısa ad). */
  shortName: z
    .string()
    .trim()
    .max(24, "Kısa ad en fazla 24 karakter olabilir.")
    .transform((v) => (v === "" ? null : v)),
  description: optionalText,
});
export type LocationInput = z.input<typeof LocationInputSchema>;
export type ParsedLocationInput = z.output<typeof LocationInputSchema>;

export const CategoryInputSchema = z.object({
  label: z.string().trim().min(2, "Kategori adı en az 2 karakter olmalı.").max(40, "Kategori adı en fazla 40 karakter olabilir."),
  /** Boşsa kategori adından önerilir. */
  skuPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.string().regex(CATEGORY_PREFIX_PATTERN, "SKU öneki 2-4 büyük harf olmalı (A-Z, Türkçe karakter kullanmayın).").nullable()),
});
export type CategoryInput = z.input<typeof CategoryInputSchema>;

/** Domain işlemlerinin dönüş tipi — hata mesajları kullanıcıya gösterilecek Türkçe metinlerdir. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function firstZodError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Geçersiz giriş.";
}
