import type {
  ActivityEvent,
  CountConfirmInput,
  GeneralCountInput,
  CategoryInput,
  LocationInput,
  MovementInput,
  PersonnelInput,
  ProductInput,
  Result,
  SetupInput,
  Snapshot,
} from "../domain/types";
import type { SeedMode } from "../seed";

/** Açılışta kimlik durumu: kurulum mu, giriş mi, yoksa geçerli oturum mu. */
export interface AuthStatus {
  setupRequired: boolean;
  /** Geçerli oturumun personel kimliği (yoksa null). */
  personnelId: string | null;
  /** Oturum düşürüldüyse kullanıcıya gösterilecek açıklama (süre doldu, hesap pasif…). */
  notice?: string;
}

/**
 * Veri kaynağı soyutlaması. Her yazma işlemi güncel snapshot'ı alır, doğrular ve
 * kalıcı hâle getirdikten sonra yeni snapshot'ı döndürür. Kimlik doğrulama da veri kaynağındadır:
 * Yerel Mod'da PBKDF2 şifre özeti + tarayıcı oturumu, Supabase'de Supabase Auth.
 */
export interface InventoryRepository {
  readonly kind: "local" | "supabase";

  // --- Kimlik ---------------------------------------------------------------
  authStatus(): Promise<AuthStatus>;
  /** İlk Yönetici hesabını oluşturur; mümkünse oturumu da açar (personnelId). */
  setupAdmin(input: SetupInput): Promise<Result<{ personnelId: string | null; notice?: string }>>;
  login(identifier: string, password: string): Promise<Result<{ personnelId: string }>>;
  logout(personnelId: string): Promise<void>;
  changeOwnPassword(personnelId: string, currentPassword: string, nextPassword: string): Promise<Result<null>>;

  // --- Veri -----------------------------------------------------------------
  load(): Promise<Snapshot>;
  /** Hareketleri sırayla uygular (sayımda birden çok düzeltme tek seferde gelir). */
  applyMovements(current: Snapshot, inputs: MovementInput[], actorId: string): Promise<Result<Snapshot>>;
  /** Tek depo sayımı: düzeltmeler + sayım kaydı tek işlemde (atomik). */
  confirmCount(current: Snapshot, input: CountConfirmInput, actorId: string): Promise<Result<Snapshot>>;
  /** Genel Sayım Onayı: stoğa dokunmadan tüm depolar için sayım kaydı. */
  confirmGeneralCount(current: Snapshot, input: GeneralCountInput, actorId: string): Promise<Result<Snapshot>>;
  saveProduct(current: Snapshot, input: ProductInput, actorId: string): Promise<Result<Snapshot>>;
  /** Personel ekleme/düzenleme; şifre girildiyse giriş hesabı açılır veya şifre sıfırlanır. */
  savePersonnel(current: Snapshot, input: PersonnelInput, actorId: string): Promise<Result<Snapshot>>;
  /** Yalnızca Yönetici; son aktif Yönetici ve kişinin kendisi silinemez. */
  deletePersonnel(current: Snapshot, personnelId: string, actorId: string): Promise<Result<Snapshot>>;
  /** Yalnızca Yönetici: yeni depo/lokasyon. */
  createLocation(current: Snapshot, input: LocationInput, actorId: string): Promise<Result<Snapshot>>;
  /** Yeni ürün kategorisi (yalnızca Yönetici; etkinlik loguna yazılır). */
  createCategory(current: Snapshot, input: CategoryInput, actorId: string): Promise<Result<Snapshot>>;
  /** Etkinlik / erişim logu (en yeni başta) — yalnızca Yönetici. */
  loadActivity(actorId: string): Promise<Result<ActivityEvent[]>>;
  /** Yalnızca Yerel Mod: katalog/stok verisini başlangıç durumuna döndürür (hesaplar ve lokasyonlar korunur). */
  reset?(current: Snapshot, mode: SeedMode, actorId: string): Promise<Result<Snapshot>>;
  /** Başka sekme/kullanıcı veriyi veya oturumu değiştirdiğinde haber verir. */
  subscribe?(onChange: () => void): () => void;
}

export function createRepository(): Promise<InventoryRepository> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && key) {
    return import("./supabase").then((m) => m.createSupabaseRepository(url, key));
  }
  return import("./local").then((m) => m.createLocalRepository());
}
