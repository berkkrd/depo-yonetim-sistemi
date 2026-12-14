# Örnek Depo

Kurum içi depo ve saha operasyonları için geliştirilen **stok, seri numarası ve lokasyon kontrol sistemi**. Tamamen Türkçe, kurumsal B2B arayüzlü; masaüstü ve mobil tarayıcıda çalışır.

> Bu belge kodla birlikte güncel tutulur. Onaylanmış mimari kararların kaynağı [`docs/MIMARI_KARARLAR.md`](docs/MIMARI_KARARLAR.md), aşama planı [`docs/UYGULAMA_PLANI.md`](docs/UYGULAMA_PLANI.md) dosyasıdır.

---

## İçindekiler

1. [Proje Özeti ve Amacı](#1-proje-özeti-ve-amacı)
2. [Teknoloji Yığını](#2-teknoloji-yığını)
3. [Mimari ve Klasör Yapısı](#3-mimari-ve-klasör-yapısı)
4. [Temel İş Kuralları ve Veri Modeli](#4-temel-iş-kuralları-ve-veri-modeli)
5. [Kurulum, Çalıştırma ve Derleme](#5-kurulum-çalıştırma-ve-derleme)

---

## 1. Proje Özeti ve Amacı

### Ne çözüyor?

Stok birden çok fiziksel noktaya (ofis içi dolap ve harici depolar) dağılmış durumdadır. Sunucu, firewall, switch ve UPS gibi cihazlar **seri numarasıyla**, SFP, kablo ve montaj kiti gibi malzemeler **adet, metre, kutu veya makara** ile izlenmek zorunda. Örnek Depo bu iki takip modelini tek uygulamada birleştirir:

- **Her kalemin nerede, kaçar adet olduğu** (lokasyon bazında ve toplamda) ve hangi seri numaralı cihazın hangi depoda durduğu.
- **Değiştirilemez hareket geçmişi:** Her giriş, çıkış, transfer ve sayım düzeltmesi, işlemi yapan kişinin adı ve zamanla kaydedilir. Kayıtlar silinmez ve düzeltilmez; hata, açıklamalı ters bir hareketle giderilir.
- **Kritik stok ve tükenme uyarıları**, depo bazında **son sayımdan bu yana geçen gün** sayacı (30 günü aşan depo uyarı verir).
- **Rol bazlı erişim** (Yönetici, Depo Sorumlusu, Görüntüleyici) ve yöneticinin görebildiği **etkinlik / erişim logu**.
- Kameraya ihtiyaç duymadan **USB/Bluetooth barkod okuyucu** ile SKU veya seri numarası okutma.
- Türkçe Excel ile uyumlu **CSV dışa aktarım** ve **JSON yedek**.

### Mevcut aşama: ekip içi test

Uygulama şu an **test ve geri bildirim aşamasındadır**:

- Ekibe [`npm run build:standalone`](#tek-dosyalık-taşınabilir-html-test-paketi) ile üretilen **tek dosyalık HTML paketi** (`dist-standalone/Ornek-Depo.html`) dağıtılır. Bu dosya çift tıklanarak, sunucu ve internet bağlantısı olmadan açılır ve verisini tarayıcıda saklar (**Yerel Mod**).
- Pakette her ekranın üstünde bir **test bandı** görünür. Bant, bu dosyada girilen verinin kalıcı olmadığını ve geliştirmenin orijinal proje dosyaları üzerinden yürüdüğünü hatırlatır.

### Hedeflenen dağıtım: ofis içi LAN / VLAN

Hedef, uygulamanın ofis ağındaki bir sunucuda (`next start`, `0.0.0.0:3000`) çalışması ve aynı LAN veya VLAN'daki istemcilerin tarayıcıdan bağlanmasıdır. Veri tek bir PostgreSQL'de (Supabase) tutulur ve tüm kullanıcılar aynı stoğu görür.

```
 ┌─────────────── Ofis LAN / Depo VLAN ───────────────┐
 │                                                    │
 │  Masaüstü / tablet / el terminali (tarayıcı)       │
 │          │  https://ornek-depo.<iç-alan-adı>         │
 │          ▼                                         │
 │  Ters vekil (TLS) ──► Next.js (`next start`)       │
 │                       0.0.0.0:3000                 │
 │          │                                         │
 │          ▼  supabase-js (REST + Auth)              │
 │  Supabase (PostgreSQL + Auth + RLS)                │
 │   - Supabase Cloud ya da LAN'da kendi kurulumunuz  │
 └────────────────────────────────────────────────────┘
```

Bu mimarinin iki teknik ön koşulu var. İkisi de [5. bölümde](#ofis-içi-lan--vlan-yayını-00003000) ayrıntılıdır:

1. **Ortak veri için Supabase gerekir.** Yerel Mod verisi her tarayıcının kendi `localStorage`'ındadır; LAN'daki istemciler birbirinin verisini görmez.
2. **Yerel Mod yalnızca güvenli bağlamda çalışır.** Parola özeti Web Crypto (`crypto.subtle`) ile hesaplanır ve tarayıcılar bunu yalnızca `https`, `localhost` ve `file://` üzerinde açar. Düz `http://192.168.x.x:3000` adresinde Yerel Mod'da kurulum ve giriş yapılamaz. (Supabase modunda parola işini Supabase Auth yapar; yine de LAN'da TLS önerilir.)

---

## 2. Teknoloji Yığını

| Katman | Teknoloji | Projedeki rolü |
|---|---|---|
| Dil | **TypeScript** (strict, TS 7) | Tüm uygulama ve domain kodu. `tsc --noEmit` ile tip kontrolü yapılır. |
| Dil | **SQL** (PostgreSQL / PL/pgSQL) | `supabase/schema.sql`: tablolar, kısıtlar, RLS politikaları ve stok, sayım ve hesap işlemlerini yapan RPC fonksiyonları. |
| Dil | **HTML / CSS** | Tailwind v4 tema token'ları `src/app/globals.css` ve `standalone/styles.css` dosyalarında. Tek dosyalık paketin iskeleti `standalone/index.html`. |
| Framework | **Next.js 16** (App Router) | Sayfa yönlendirme, `next/font` ile yazı tipleri, üretim sunucusu (`next start`). Sayfaların tümü istemci bileşenidir (`"use client"`); veri tarayıcıdan çekilir. |
| UI | **React 19** | Bileşenler, Context tabanlı tek store (`store.tsx`), modallar. |
| Stil | **Tailwind CSS v4** | Lacivert/slate kurumsal tema, yoğun ama okunur tablolar, mobil uyum. Next tarafında `@tailwindcss/postcss`, standalone tarafında `@tailwindcss/vite`. |
| Doğrulama | **Zod 4** | Kayıt şemaları (`Snapshot`, `Product`, `Movement`…) ve tüm form ve komut girdileri. Hata mesajları Türkçedir ve doğrudan kullanıcıya gösterilir. |
| İkonlar | **Lucide React** | Arayüz ikonları (SVG). |
| Veritabanı | **Supabase** (`@supabase/supabase-js`) | PostgreSQL, Supabase Auth (e-posta + şifre) ve Row Level Security. Ortam değişkenleri tanımlıysa devreye girer. |
| Tarayıcı depolama | **localStorage** | Yerel Mod: snapshot, parola özetleri, oturum ve etkinlik logu. |
| Kriptografi | **Web Crypto API** | Yerel Mod'da PBKDF2-SHA256 parola özeti (`crypto.subtle`) ve UUID üretimi (`crypto.randomUUID`; yoksa `getRandomValues`). |
| Yazı tipleri | Fira Sans / Fira Code / Montserrat | Metin, kod/SKU/sayı ve marka yazısı. Next'te `next/font/google`, standalone'da `@fontsource/*` paketleri (gömülü). |
| Test | **Vitest 5** | `src/**/*.test.ts`: domain katmanının saf fonksiyon testleri. |
| Paketleme | **Vite 8** + `vite-plugin-singlefile` | `build:standalone`: tüm uygulamayı tek bir HTML dosyasına gömer. |
| İkon üretimi | `@resvg/resvg-js` | Marka SVG'sinden sekme ikonlarını (ICO/PNG) üretir (`npm run icons`, standalone ikonları). |

---

## 3. Mimari ve Klasör Yapısı

### Katmanlar

```
┌──────────────────────────────────────────────────────────────────────┐
│ UI katmanı  (src/app, src/components)                                │
│  Sayfalar · AppShell · modallar (Giriş/Çıkış/Transfer/Yeni Kalem…)    │
│        │ useInventory()                                              │
│        ▼                                                             │
│ İstemci store'u  (src/components/store.tsx)                          │
│  Durum: yükleniyor → ilk kurulum → giriş → hazır(snapshot, kullanıcı) │
│        │ InventoryRepository arayüzü                                 │
│        ▼                                                             │
│ Veri katmanı  (src/lib/data)                                         │
│  createRepository() ── env var? ──► supabase.ts  (PostgreSQL + RPC)  │
│                     └── yoksa ───► local.ts     (localStorage)       │
│        │ her iki uygulama da domain fonksiyonlarını çağırır           │
│        ▼                                                             │
│ Domain katmanı  (src/lib/domain) — saf TS, React/IO yok, Vitest      │
│  types · constants · movements · counts · catalog · categories ·     │
│  accounts · locations · activity · stock · overview · csv            │
└──────────────────────────────────────────────────────────────────────┘
```

**Domain katmanı (`src/lib/domain/`)** — iş kurallarının tek kaynağı.
- Tüm fonksiyonlar saftır: bir `Snapshot` alır, yeni bir `Snapshot` ya da `Result<T>` (`{ ok: true, value } | { ok: false, error }`) döndürür. Girdiyi değiştirmez.
- `error` alanı kullanıcıya gösterilecek Türkçe metindir.
- React veya IO bağımlılığı yoktur; bu yüzden Vitest ile doğrudan test edilir.

**Repository deseni (`src/lib/data/repository.ts`)** — `InventoryRepository` arayüzü, uygulamanın veri kaynağından beklediği her şeyi tanımlar:
- Kimlik: `authStatus`, `setupAdmin`, `login`, `logout`, `changeOwnPassword`.
- Veri: `load`, `applyMovements`, `confirmCount`, `confirmGeneralCount`, `saveProduct`, `savePersonnel`, `deletePersonnel`, `createLocation`, `createCategory`, `loadActivity`, isteğe bağlı `reset` ve `subscribe`.

`createRepository()` kaynağı ortam değişkenlerine göre seçer:

| Koşul | Uygulama | Davranış |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` **ve** `NEXT_PUBLIC_SUPABASE_ANON_KEY` tanımlı | `createSupabaseRepository` (`supabase.ts`) | Okuma doğrudan tablolardan (RLS ile korunur). Yazmadan önce domain fonksiyonuyla anında doğrulama yapılır, ardından yazma ilgili RPC'ye gider. Başka kullanıcıların değişiklikleri sekmeye dönüldüğünde ve 60 sn'de bir yenilenir. |
| Tanımlı değil | `createLocalRepository` (`local.ts`) | **Yerel Mod:** domain fonksiyonunun sonucu doğrudan `localStorage`'a yazılır. Diğer sekmelerdeki değişiklikler `storage` olayıyla yansır. |

**Kural eşliği (önemli).** Her stok ve hesap kuralı iki yerde uygulanır: TypeScript domain fonksiyonunda ve SQL'deki karşılığında. Birini değiştiren diğerini de değiştirmelidir.

| TS (domain) | SQL (Supabase RPC) |
|---|---|
| `applyMovement` — `movements.ts` | `apply_stock_movement` |
| `confirmCount` / `confirmGeneralCount` — `counts.ts` | `confirm_stock_count` / `confirm_general_count` |
| `setupAdmin`, `savePersonnel`, `deletePersonnel` — `accounts.ts` | `bootstrap_admin`, `save_personnel`, `delete_personnel` |
| `createLocation` — `locations.ts` | `create_location` |
| `createCategory` — `categories.ts` | `create_category` |
| `saveProduct` (yeni kart + açılış stoğu) — `catalog.ts` | `create_product` (içeride `apply_stock_movement`) |

**UI katmanı.**
- `src/components/store.tsx`: tek istemci store'u. Snapshot'ı, giriş yapan kullanıcıyı, stok indeksini ve tüm aksiyonları `useInventory()` ile sunar.
- Kimlik durumuna göre ilk kurulum ekranı (`SetupScreen`), giriş ekranı (`LoginScreen`) ya da uygulama kabuğu (`AppShell`) çizilir.
- Giriş/Çıkış/Transfer/Yeni Kalem gibi işlemler `actions.tsx` içindeki modallardır ve her sayfadan `useActions()` ile açılır.

### Tek dosyalık paketleme akışı (`build:standalone`)

```
src/app/**/page.tsx ─┐
src/components/**    ├─► standalone/main.tsx ──► Vite + React + Tailwind ──► vite-plugin-singlefile ──► dist-standalone/Ornek-Depo.html
src/lib/**           ┘     (hash yönlendirici,
                            ROUTES tablosu)
```

- Next.js projesine **dokunmaz**. Aynı sayfa ve bileşenleri kullanır; yalnızca `next/link` ve `next/navigation` importları Vite alias'larıyla `standalone/next-link.tsx` ve `standalone/next-navigation.ts` dosyalarına yönlenir.
- Yönlendirme hash tabanlıdır (`#/envanter/…`), böylece `file://` altında çalışır. **Yeni sayfa eklenirse `standalone/main.tsx` içindeki `ROUTES` tablosuna da eklenmelidir.**
- Derlemede `NEXT_PUBLIC_SUPABASE_*` boş, `NEXT_PUBLIC_TEST_BANNER=1` sabitlenir. Paket her zaman Yerel Mod'da çalışır ve test bandını gösterir.
- JS, CSS, yazı tipleri ve sekme ikonları (PNG/SVG data URI) dosyanın içine gömülür; dış kaynak isteği yapılmaz.

### Klasör yapısı

```
depo-yonetim-sistemi/
├── docs/MIMARI_KARARLAR.md    # Onaylanmış mimari kararlar ve iş kuralları (kaynak doküman)
├── docs/UYGULAMA_PLANI.md     # Aşama planı
├── .env.example               # NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY
├── next.config.ts · tsconfig.json · postcss.config.mjs · vitest.config.mts
├── scripts/
│   ├── generate-seed-sql.ts   # src/lib/seed-data.ts → supabase/seed.sql
│   └── generate-icons.ts      # brandIconSvg() → icon.svg, favicon.ico, apple-icon.png
├── supabase/
│   ├── schema.sql             # Tablolar, kısıtlar, tetikleyiciler, RPC'ler, RLS (yeniden çalıştırılabilir)
│   └── seed.sql               # Örnek rol kayıtları + katalog + açılış stoğu (otomatik üretilir)
├── src/
│   ├── app/                   # Sayfalar (App Router)
│   │   ├── layout.tsx         # Sağlayıcılar, yazı tipleri, açılış ekranı
│   │   ├── page.tsx           # Genel Bakış
│   │   ├── envanter/          # Envanter listesi + [id] ürün detayı
│   │   ├── hareketler/        # Hareket Geçmişi
│   │   ├── sayim/             # Sayım
│   │   ├── lokasyonlar/       # Lokasyonlar + [id] lokasyon detayı
│   │   ├── personel/          # Personel / kullanıcı yönetimi
│   │   ├── etkinlik/          # Etkinlik Logu (yalnız Yönetici)
│   │   ├── ayarlar/           # Ayarlar: veri kaynağı, yedek, sıfırlama
│   │   └── globals.css        # Tailwind v4 tema token'ları
│   ├── components/
│   │   ├── store.tsx          # Tek istemci store'u + kurulum/giriş akışı
│   │   ├── shell.tsx          # Kenar menü, üst bar, barkod arama, kullanıcı menüsü, erişim koruması
│   │   ├── actions.tsx        # Giriş/Çıkış/Transfer, Yeni Kalem, Personel, Lokasyon, Şifre modalları
│   │   ├── auth-screens.tsx   # İlk Kurulum ve Kullanıcı Girişi ekranları
│   │   ├── inventory-table.tsx · movements-table.tsx · count-status.tsx
│   │   ├── ui.tsx · toast.tsx · splash.tsx · test-banner.tsx
│   │   └── brand.tsx · brand-logo-paths.ts   # Genel logo işareti (inline SVG, yer tutucu) ve marka renkleri
│   └── lib/
│       ├── domain/            # Saf iş kuralları + *.test.ts
│       ├── data/              # repository.ts · local.ts · supabase.ts
│       ├── auth/password.ts   # PBKDF2-SHA256 (Web Crypto)
│       ├── seed-data.ts · seed.ts   # Başlangıç verisi (Yerel Mod ve seed.sql ortak kaynağı)
│       ├── format.ts · uuid.ts
└── standalone/                # Tek dosyalık test paketi
    ├── vite.config.mts        # Alias'lar, env sabitleri, ikon gömme, singlefile
    ├── main.tsx · router.tsx  # Giriş noktası + hash yönlendirici + ROUTES
    ├── next-link.tsx · next-navigation.ts
    └── index.html · styles.css
```

---

## 4. Temel İş Kuralları ve Veri Modeli

### Veri modeli

| TS kaydı (`types.ts`) | Supabase tablosu | Açıklama |
|---|---|---|
| `Location` | `locations` | Depo / lokasyon (`code`, `name`, `shortName`, `sortOrder`). |
| `Category` | `product_categories` | Ürün kategorisi (`key`, `label`, `skuPrefix`, `isSystem`). |
| `Personnel` | `personnel` | Kullanıcı / personel (`role`, `username`, `hasLogin` ↔ `auth_user_id`, `deletedAt`). |
| `Product` | `products` | Ürün kartı (`sku`, `category`, `unit`, `isSerialized`, `criticalThreshold`, `active`). |
| `StockLevel` | `stock_levels` | Adet bazlı ürünün lokasyondaki miktarı. |
| `SerialItem` | `serial_items` | Seri numaralı cihaz (`locationId`, `status`: `in_stock` / `issued`). |
| `Movement` | `stock_movements` | Değiştirilemez stok hareketi. |
| `CountRecord` | `stock_counts` | Değiştirilemez sayım kaydı. |
| `ActivityEvent` | `activity_log` | Değiştirilemez etkinlik / erişim logu (Yerel Mod'da snapshot'tan ayrı anahtar). |

`Snapshot` bu kayıtların tamamıdır. Yerel Mod'da tek JSON olarak saklanır; Supabase modunda tablolardan okunup aynı Zod şemasıyla doğrulanır. Etkinlik logu snapshot'a dahil değildir ve ayrı yüklenir.

### Lokasyonlar

- Başlangıç lokasyonları `src/lib/seed-data.ts` (Yerel Mod) ve `supabase/schema.sql` (Supabase) içinde tohumlanır. Örnek veri bir ofis dolabı ve birkaç harici depodan oluşur; kendi depolarınıza göre bu iki yeri düzenleyin.

- Raf veya göz gibi alt lokasyon yoktur.
- **Yönetici**, Lokasyonlar ve Ayarlar ekranlarındaki **"Yeni Lokasyon Ekle"** ile depo ekler.
  - Kod 2–12 karakterdir; büyük harf, rakam ve tire içerebilir.
  - Kod ve ad benzersizdir.
  - Ekleme etkinlik loguna yazılır.
- Lokasyon **silinmez**, çünkü hareket geçmişi lokasyonlara bağlıdır.
- Kodda lokasyon sayısı ya da ID'si sabitlenmez. KPI kartları, envanter sütunları, giriş/çıkış/transfer seçimleri, sayım ekranı ve Genel Sayım Onayı `snapshot.locations` listesinden beslenir; yeni lokasyon hepsine kendiliğinden eklenir.

### Karma stok takibi

Ürün kartındaki `isSerialized` alanı takip modelini belirler:

| Model | Örnek | Nerede tutulur | Lokasyondaki miktar |
|---|---|---|---|
| **Seri numaralı** | Sunucu, firewall, switch, UPS, AP | `serial_items` (cihaz başına bir kayıt) | O lokasyonda `in_stock` durumundaki seri kayıt sayısı |
| **Adet bazlı** | SFP, kablo, montaj kiti, sarf | `stock_levels` | Doğrudan miktar |

- **Birimler:** `adet`, `metre`, `kutu`, `makara`. Seri numaralı ürünün birimi her zaman `adet`'tir.
- Toplamlarda metre ile izlenen kalemler adetle karıştırılmaz, "+ N m" olarak ayrı gösterilir.
- Seri numaraları kırpılır ve büyük harfe çevrilir. Aynı ürün içinde benzersizdir ve tekrar girilemez.
- Hareketi olan ürünün takip modeli ve birimi değiştirilemez (SQL'de `guard_product_update` tetikleyicisi).
- Ürün **silinmez**; pasife alınır. Pasif ürüne giriş veya transfer yapılamaz.

### Stok hareketleri, atomik transfer ve değiştirilemez geçmiş

Stok yalnızca **tek kapıdan** değişir: TS'de `applyMovement`, SQL'de `apply_stock_movement`. Hareket semantiği tektir: `from_location_id` azalır, `to_location_id` artar.

| Tür | Etiket | Kaynak | Hedef | Kural |
|---|---|---|---|---|
| `IN` | Stok Girişi (+) | — | ✔ | Seri numaralıda yeni seri numaraları girilir. |
| `OUT` | Stok Çıkışı (−) | ✔ | — | **Açıklama zorunludur.** Seri numaralıda cihazlar seçilir ve durumları `issued` olur. |
| `TRANSFER` | Lokasyonlar Arası Transfer (⇄) | ✔ | ✔ | Anlık ve atomiktir ("yolda" durumu yoktur). Kaynak ≠ hedef olmalı ve kaynakta yeterli stok bulunmalıdır. |
| `ADJUST` | Sayım Düzeltmesi | ✔ (eksik) | ✔ (fazla) | Kaynak ve hedeften **yalnız biri** doludur; tek lokasyona uygulanır. **Açıklama zorunludur.** Yalnızca adet bazlı ürünlerde kullanılır. |

- **Stok asla negatife düşmez.** Miktar her zaman > 0 olmalıdır.
- Her hareket şunları içerir: tür, ürün, miktar, kaynak/hedef, seri numaraları, **işlemi yapan (id + o anki ad)**, referans (irsaliye/iş emri) ve açıklama.
- `stock_movements` **güncellenemez ve silinemez** (`forbid_movement_mutation` tetikleyicisi). Hata, açıklamalı ters bir hareketle düzeltilir.
- Birden çok hareket tek seferde uygulanırsa "hepsi ya da hiçbiri" kuralı geçerlidir.
- **Akıllı kaynak seçimi** (Transfer ve Stok Çıkışı, `suggestSourceLocation`):
  - Ürün yalnız bir depoda varsa kaynak otomatik seçilir.
  - Birden çok depoda varsa kullanıcı seçer; stoksuz depolar seçilemez.
  - Hiçbir depoda yoksa uyarı gösterilir ve kayıt butonu kapanır.

### Sayım ve son sayım sayacı

- **Depo Sayımı:**
  1. Bir lokasyon seçilir ve adet bazlı ürünlerin fiili adedi girilir.
  2. Farklar `ADJUST` hareketi olarak yazılır.
  3. Onaylanan her sayım `stock_counts` tablosuna değiştirilemez bir kayıt bırakır; fark çıkmasa da kayıt yazılır.
  4. Düzeltmeler ve kayıt tek işlemde yazılır (`confirm_stock_count`).
- **Hızlı sayım (sahada "yalnızca farkı yaz"):**
  - **Tümünü Sistemle Eşitle** (araç çubuğu): tüm satırların Sayılan değerini Sistem adediyle doldurur.
  - Satır başındaki **✓ (Sistemle Aynı)** kısayolu yalnızca o satırı doldurur.
  - Birkaç satıra değer girildiğinde onay panelinde **"Boş satırları sistem stoğuyla aynı say"** seçeneği ve **Kalanları Sistemle Eşitle** butonu çıkar. Değer girilmeyen satırlar fark 0 sayılır; yalnızca fark çıkan kalemler için `ADJUST` yazılır ve lokasyonun tamamı sayılmış kabul edilir.
  - **Farksız Sayımı Onayla:** değer girilmeden de aktiftir. Stok değişmez; tüm adet bazlı kalemler sistemle aynı sayılır, notu *"[Lokasyon] farksız sayıldı"* olan bir sayım kaydı oluşur ve sayaç 0 güne iner.
  - Fark çıkan satırlar yeşil (+) veya kırmızı (−) vurgulanır; eşit satırlar "Eşit" rozetiyle, geçersiz değerler "Geçersiz" olarak gösterilir ve onayı kapatır. Sağ panelde lokasyonun son 5 sayım kaydı ("Farksız" / "N düzeltme") listelenir.
  - Plan hesabı saf fonksiyonlardadır (`buildCountPlan`, `countAdjustments`, `noDiffCountNote` — `counts.ts`); SQL tarafında aynı `confirm_stock_count` kullanılır.
- Seri numaralı ürünler sayımda salt okunur listelenir; seri bazında giriş/çıkışla düzeltilir.
- **Genel Sayım Onayı** (yalnız Yönetici; açıklama ve onay kutusu zorunlu): stoğa dokunmadan **tüm lokasyonlar** için birer `general` sayım kaydı oluşturur.
- **Son Sayımdan Geçen Gün** (Genel Bakış):
  - Her deponun son sayım tarihi sayım kayıtlarından türetilir.
  - Gün sayımı İstanbul takvim gününe göre yapılır.
  - `COUNT_DUE_DAYS` = 30 günü aşan ya da hiç sayılmamış depo uyarı verir.

### Kimlik, parola güvenliği ve roller

**İlk kurulum.** Giriş yapabilen bir Yönetici yoksa uygulama **"İlk Kurulum — Yönetici Hesabı"** ekranıyla açılır.
- Ad soyad, kullanıcı adı, isteğe bağlı e-posta ve şifre girilir.
- Kurulum, başlangıç verisindeki Yönetici kaydını devralır; böylece açılış hareketleri sahipsiz kalmaz.
- Ardından **Kullanıcı Girişi** ekranı gelir. Giriş kullanıcı adı veya e-posta ile yapılır.

**Şifre kuralı:** en az 8 karakter, en az bir harf ve bir rakam (`PasswordSchema`).

| | Yerel Mod | Supabase modu |
|---|---|---|
| Parola saklama | **PBKDF2-SHA256**, 210.000 iterasyon, 16 bayt rastgele tuz, sabit zamanlı karşılaştırma (`src/lib/auth/password.ts`, Web Crypto). Özetler snapshot'tan ayrı `ornek-depo:kimlik` anahtarında tutulur ve JSON yedeğe girmez. | **Supabase Auth** (e-posta + şifre). `personnel.auth_user_id` Auth kullanıcısını personel kaydına bağlar. Kullanıcı adıyla giriş `login_email` RPC'si ile e-postaya çevrilir. |
| Oturum | `ornek-depo:oturum`, 12 saat | Supabase oturumu (`ornek-depo:supabase-auth`) |
| Kaba kuvvet koruması | 5 hatalı deneme → aynı kimlik için 60 sn kilit; kullanıcı bulunamasa da aynı süre harcanır | Başarısız giriş logu dakikada en çok 30 kayıtla sınırlıdır; giriş sınırları Supabase Auth'tadır |
| Yazma yetkisi | Domain fonksiyonları | RPC'ler `security definer` ve `assert_actor` ile çalışır: işlem yalnızca **oturumdaki kullanıcı adına** kaydedilebilir. RLS: yalnız aktif personel kaydı olan oturumlar okur, `anon` hiçbir tabloyu okuyamaz. |

> Yerel Mod tek cihazlık test ve geçiş modudur. Tarayıcıya erişimi olan biri `localStorage`'ı değiştirebileceğinden çok kullanıcılı gerçek güvenlik sağlamaz. Gerçek güvenlik Supabase Auth ve RLS ile sağlanır.

**Roller ve erişim.** Menü ve sayfa erişimi tek tablodan yönetilir (`ROUTE_ACCESS` / `canAccessPath`, `constants.ts`). Adresle açılan yetkisiz sayfa **"Erişim yetkiniz yok"** gösterir.

| Yetki | Yönetici (`admin`) | Depo Sorumlusu (`warehouse`) | Görüntüleyici (`viewer`) |
|---|:-:|:-:|:-:|
| Genel Bakış, Envanter, Hareket Geçmişi, Lokasyonlar (okuma) | ✔ | ✔ | ✔ |
| Stok Girişi / Çıkışı / Transfer, Depo Sayımı (`/sayim`) | ✔ | ✔ | — |
| Ürün kartı ve kategori yönetimi | ✔ | — | — |
| Lokasyon ekleme, Genel Sayım Onayı | ✔ | — | — |
| Personel (`/personel`), Etkinlik Logu (`/etkinlik`), Ayarlar (`/ayarlar`) | ✔ | — | — |

**Kullanıcı yönetimi ve silme korumaları** (yalnız Yönetici):
- Yeni kullanıcıya şifre zorunludur. Kullanıcı adı ve e-posta, silinmemiş kullanıcılar arasında benzersizdir.
- **Silme yumuşak silmedir:** `deletedAt` işaretlenir ve kullanıcının girişi kaldırılır (Supabase'de `auth.users` kaydı da silinir). Hareket ve sayım kayıtlarındaki ad korunur ve listelerde "(silindi)" ekiyle görünür.
- **Son girişli aktif Yönetici** silinemez, pasife alınamaz ve rolü düşürülemez.
- Kullanıcı kendini silemez ve pasife alamaz.
- Herkes kendi şifresini **"Şifremi Değiştir"** ile değiştirebilir. Supabase modunda başka bir kullanıcının şifresi Supabase panelinden sıfırlanır.

**Etkinlik / erişim logu** (`/etkinlik`, yalnız Yönetici):
- `stock_movements`'tan ayrı, değiştirilemez bir logdur.
- Yerel Mod'da en çok 10.000 kayıt saklanır; daha eskileri düşer.
- Kaydedilen olaylar: `SETUP_COMPLETED`, `LOGIN`, `LOGOUT`, `LOGIN_FAILED`, `USER_CREATED`, `USER_UPDATED`, `USER_DELETED`, `ROLE_CHANGED`, `STATUS_CHANGED`, `PASSWORD_SET`, `PASSWORD_CHANGED`, `LOCATION_CREATED`, `CATEGORY_CREATED`, `DATA_RESET`.
- Sayfada arama, grup/tür filtresi ve CSV dışa aktarım vardır.

### Katalog: dinamik kategori, SKU, açılış stoğu, kritik eşik

**Kategoriler** veride tutulur (`snapshot.categories` ↔ `product_categories`).
- 7 varsayılan kategori (`DEFAULT_CATEGORIES`) her zaman bulunur:

  | Kategori | SKU öneki |
  |---|---|
  | Ağ Ekipmanı | `AG` |
  | Sunucu & Depolama | `SV` |
  | Güç & UPS | `GU` |
  | Kablo & Bağlantı | `KB` |
  | Son Kullanıcı Donanımı | `SK` |
  | Saha / Kurulum Malzemesi | `SH` |
  | Sarf Malzeme | `SR` |

- Yönetici, **"Yeni Kalem Ekle"** penceresindeki `+ Yeni Kategori` butonundan ya da listedeki `+ Yeni kategori ekle…` seçeneğinden kategori ekler.
- Kategori için **ad** ve **2–4 büyük harflik SKU öneki** girilir. Önek boşsa addan önerilir: *Güvenlik Sistemleri* → `GS`. Türkçe harfler sadeleşir ve çakışmada farklı bir kombinasyon denenir.
- Ad ve önek benzersizdir. Anahtar `cat_<önek>` olur. Kategori silinmez.
- Yeni kategori Genel Bakış dağılımına, Envanter ve Sayım filtrelerine kendiliğinden yansır.

**SKU** kategori önekiyle otomatik önerilir (`STK-GS-0001`), düzenlenebilir ve benzersizdir (`^[A-Z0-9][A-Z0-9-]{2,31}$`).

**Açılış stoğu** (yalnız yeni kart, isteğe bağlı):
- Hedef lokasyon seçilir. Adet bazlı üründe **açılış miktarı**, seri numaralıda **satır başına bir seri numarası** girilir; isteğe bağlı referans da eklenebilir.
- Doluysa kart ile birlikte bir `IN` hareketi yazılır. Bu "hepsi ya da hiçbiri" kuralına tabidir: TS `saveProduct`, SQL `create_product`.
- Boş bırakılırsa kart 0 stokla açılır.

**Kritik stok eşiği** (ürün başına tek eşik, tüm lokasyonların toplamı üzerinden):
- "Kritik stok uyarısı tanımla" kutusu kapalıysa `criticalThreshold: null` olur. Bu durumda yalnızca toplam 0'da **Tükendi** gösterilir.
- Kutu açıkken eşik **en az 1** olmalıdır; 0 veya boş değer form, Zod ve SQL `check` kısıtıyla reddedilir. Toplam ≤ eşik olduğunda **Kritik Stok** gösterilir.
- Eski verideki 0 eşiği "uyarı kapalı" olarak okunur.

**Parasal değer:** Arayüzde fiyat ve maliyet (₺) gösterilmez ve girilmez. `unit_cost` sütunu geriye dönük uyumluluk için durur; kart düzenlenirken mevcut değer korunur.

### Barkod okuyucu

- Kamera kullanılmaz. Üst bardaki arama kutusu USB/Bluetooth klavye-kama okuyucularla uyumludur.
- **Enter**'a basıldığında SKU veya seri numarası **tam eşleşirse** doğrudan ürün detayına gidilir; eşleşme yoksa Envanter'de serbest arama yapılır.
- Stok Girişi ve açılış stoğundaki seri numarası alanları satır başına bir kayıt alır; okuyucuyla art arda okutulabilir.

### Dışa aktarım ve yedek

- **CSV:** UTF-8 BOM, `;` ayraç, CRLF satır sonu. Türkçe Excel'de doğrudan açılır.
- **Ayarlar → Yedek İndir:** snapshot'ın JSON yedeği.
- **Yerel Mod sıfırlama** ("Gerçek açılış sayımına başla" / "Başlangıç verisini yeniden yükle"):
  - Lokasyonlar, kategoriler ve kullanıcı hesapları korunur.
  - Katalog, stok ve hareketler sıfırlanır.

---

## 5. Kurulum, Çalıştırma ve Derleme

### Gereksinimler

- **Node.js 22.18 veya üzeri** (geliştirme Node 26 ile yapıldı). `scripts/*.ts` dosyaları `node` ile doğrudan çalıştırılır ve Node'un yerleşik TypeScript desteğini kullanır.
- npm. Bağımlılık sürümleri `package-lock.json` ile sabitlenmiştir.
- `npm run build` sırasında **internet erişimi** gerekir: `next/font/google` yazı tiplerini derleme anında indirip pakete gömer. Çalışma anında yazı tipleri sunucudan servis edilir. `build:standalone` ise yazı tiplerini `@fontsource` paketlerinden alır.

### Geliştirme ortamı

```bash
npm install
```

```bash
npm run dev
```

- Uygulama <http://localhost:3000> adresinde açılır. `localhost` güvenli bağlam olduğundan Web Crypto çalışır.
- `.env.local` yoksa **Yerel Mod** başlar. İlk açılışta İlk Kurulum ekranı gelir; başlangıç verisi `src/lib/seed-data.ts` dosyasından yüklenir.

**Supabase'e bağlanmak için:**

1. Supabase SQL Editor'de `supabase/schema.sql` dosyasını çalıştırın. Dosya yeniden çalıştırılabilir ve önceki sürümden kurulmuş veritabanını yükseltir.
2. İsterseniz **boş** veritabanında `supabase/seed.sql` dosyasını çalıştırın (örnek rol kayıtları, katalog ve açılış stoğu). Bu dosya `npm run seed:sql` ile `src/lib/seed-data.ts`'ten üretilir.
3. Supabase'te **Authentication → Providers → Email** açık olmalıdır. E-posta doğrulaması açıksa yeni kullanıcılar e-postalarını doğrulayana kadar giriş yapamaz.
4. Ortam değişkenlerini tanımlayın:

   ```bash
   cp .env.example .env.local
   ```

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://<proje>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
   ```

5. `npm run dev` ile uygulamayı açın. İlk Kurulum ekranı Supabase Auth hesabını oluşturur ve `bootstrap_admin` ile Yönetici kaydına bağlar.

`NEXT_PUBLIC_*` değişkenleri derleme anında pakete gömülür; değiştirdikten sonra yeniden derleyin.

### Test ve tip kontrolü

```bash
npm run typecheck
```

```bash
npm test
```

- `typecheck`: `tsc --noEmit`, strict mod.
- `test`: `vitest run` — `src/lib/domain/*.test.ts` altındaki hareket, sayım, katalog/kategori, hesap/lokasyon ve genel bakış hesap testleri.
- SQL şeması için otomatik bir test komutu yoktur. Şema değişikliklerini bir Supabase test projesinde ya da yerel bir PostgreSQL'de `schema.sql` dosyasını iki kez çalıştırarak doğrulayın.

### Üretim derlemesi ve ofis içi LAN/VLAN yayını (`0.0.0.0:3000`)

```bash
npm run build
```

```bash
npm run start -- -H 0.0.0.0 -p 3000
```

- `next start` varsayılan olarak zaten `0.0.0.0` üzerinde dinler; yukarıdaki komut bunu açıkça belirtir. İstemciler `http://<sunucu-ip>:3000` adresinden erişir.
- Sunucu güvenlik duvarında yalnızca ilgili VLAN'dan 3000 numaralı porta (ya da ters vekilin 443 portuna) izin verin.

**LAN'da ortak kullanım için iki ön koşul:**

1. **Supabase'i yapılandırın.** `NEXT_PUBLIC_SUPABASE_*` tanımlı değilse uygulama Yerel Mod'da çalışır ve her istemcinin verisi kendi tarayıcısında kalır. Ortak stok için Supabase gerekir: Supabase Cloud ya da LAN içinde kendi kurduğunuz Supabase. İstemci tarayıcıların Supabase adresine erişebilmesi gerekir; uygulama Supabase'e sunucudan değil, doğrudan tarayıcıdan bağlanır.
2. **HTTPS kullanın.** Tarayıcılar `crypto.subtle` API'sini yalnızca güvenli bağlamda açar.
   - Düz `http://<LAN-IP>:3000` adresinde Yerel Mod'da kurulum ve giriş yapılamaz. Uygulama *"Bu tarayıcı bağlamında şifreleme (Web Crypto) kullanılamıyor…"* hatası verir.
   - Supabase modunda bu kısıt yoktur, ancak şifre ve oturum ağda açık metin taşınmasın diye yine TLS önerilir.
   - Öneri: `next start` önüne iç sertifikalı bir ters vekil (Caddy, nginx vb.) koyun.
   - Yalnızca deneme için `npx next dev --experimental-https -H 0.0.0.0` kendinden imzalı sertifikayla çalışır; üretimde kullanmayın.

### Tek dosyalık taşınabilir HTML test paketi

```bash
npm run build:standalone
```

- Çıktı: **`dist-standalone/Ornek-Depo.html`** (~1,7 MB). Kurulum, sunucu ve internet gerektirmez; dosya çift tıklanarak açılır.
- Her zaman **Yerel Mod** ve **test bandı** ile derlenir. Veri, dosyayı açan tarayıcının `localStorage`'ında kalır.
- `file://` Chromium tabanlı tarayıcılarda güvenli bağlam sayılır; Web Crypto çalışır (Chrome'da doğrulandı).
- Kodda yeni bir sayfa eklendiğinde `standalone/main.tsx` içindeki `ROUTES` tablosunu güncelleyin.

### Diğer komutlar

| Komut | Ne yapar |
|---|---|
| `npm run icons` | `brandIconSvg()` kaynağından `src/app/icon.svg`, `favicon.ico` ve `apple-icon.png` üretir. Safari SVG favicon kullanmadığı için ICO/PNG gereklidir. |
| `npm run seed:sql` | `src/lib/seed-data.ts` dosyasından `supabase/seed.sql` üretir. Böylece Yerel Mod ile Supabase'in örnek verisi aynı kalır. |

### Yerel Mod `localStorage` anahtarları

| Anahtar | İçerik |
|---|---|
| `ornek-depo:v1` | Snapshot (lokasyonlar, kategoriler, personel, katalog, stok, seri kayıtları, hareketler, sayımlar). Okunamayan veri silinmez, `ornek-depo:v1:bozuk-<zaman>` adıyla yedeklenir. |
| `ornek-depo:kimlik` | PBKDF2 parola özetleri |
| `ornek-depo:oturum` | Açık oturum (12 saat) |
| `ornek-depo:etkinlik` | Etkinlik logu (en yeni başta, en çok 10.000) |
| `ornek-depo:giris-kilidi` | Hatalı giriş sayaçları |
