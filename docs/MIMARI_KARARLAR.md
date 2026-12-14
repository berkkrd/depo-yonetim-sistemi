# Örnek Depo - Kurumsal Stok ve Lokasyon Kontrol Sistemi

## Genel Bakış
Bir IT/saha hizmetleri firmasının günlük depo ve saha operasyonları için tasarlanmış canlı stok ve envanter kontrol uygulaması (marka ve lokasyon adları örnek veridir).
Sistem 4 fiziksel lokasyondan oluşur (veritabanında `locations` tablosuna tohumlanır, kodda sabit ID yazılmaz):
1. `MRK` — Merkez Dolap
2. `D1` — Depo 1 (Harici depo)
3. `D2` — Depo 2 (Harici depo)
4. `D3` — Depo 3 (Harici depo)

Raf/göz gibi alt lokasyon yoktur. Yönetici, Lokasyonlar/Ayarlar ekranından "Yeni Lokasyon Ekle" ile depo ekler (kod + ad benzersiz); lokasyon silinmez. Hiçbir ekran lokasyon sayısını veya ID'sini sabit yazmaz — KPI, envanter sütunları, giriş/çıkış/transfer seçimleri ve sayım `snapshot.locations`'tan beslenir.

## Teknoloji Yığını
- Next.js (App Router, TypeScript strict), Tailwind CSS v4, Lucide React ikonları
- Doğrulama: Zod (tüm form girdileri ve stok komutları)
- Veritabanı: Supabase (PostgreSQL) — şema `supabase/schema.sql`
- Veri kaynağı seçimi: `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` tanımlıysa Supabase, değilse tarayıcı `localStorage` (Yerel Mod). Yerel Mod başlangıç verisi `src/lib/seed.ts`.
- Dil: Tamamen Türkçe, kurumsal ve sade B2B/IT arayüz dili.
- Tasarım: lacivert/slate, Fira Sans (metin) + Fira Code (SKU, seri no, sayılar), yoğun ama okunur tablolar, masaüstü + mobil.

## Onaylanmış Mimari Kararlar (2026-12-03)
1. **Karma takip:** Ürün kartında `is_serialized`. Seri numaralı ürünler (sunucu, firewall, switch, UPS, AP…) `serial_items` ile cihaz bazında; diğerleri (SFP, kablo, montaj kiti…) `stock_levels` ile adet bazında izlenir. Seri numaralı ürünün lokasyondaki adedi = o lokasyonda `in_stock` durumundaki seri kayıt sayısı.
2. **Kimlik (2026-12-04 revizyonu):** Giriş ekranı vardır. Hiç girişi olan Yönetici yoksa "İlk Kurulum" ekranı Yönetici hesabını oluşturur (tohum Yönetici kaydını üstlenir). Roller: `admin` (Yönetici), `warehouse` (Depo Sorumlusu), `viewer` (Görüntüleyici); her hareket oturumdaki kişiye (id + ad anlık görüntüsü) yazılır. Menü ve sayfa erişimi `ROUTE_ACCESS` / `canAccessPath` (constants.ts) tablosundan gelir; adresle açılan yetkisiz sayfa "Erişim yetkiniz yok" gösterir.
   - Yerel Mod: PBKDF2-SHA256 (Web Crypto, `src/lib/auth/password.ts`); özetler `ornek-depo:kimlik`, oturum `ornek-depo:oturum` (12 saat), 5 hatalı giriş → 60 sn kilit. Yerel Mod tarayıcıya erişen herkese karşı gerçek güvenlik sağlamaz (test/tek cihaz içindir).
   - Supabase: Supabase Auth (e-posta + şifre), `personnel.auth_user_id`; kullanıcı adıyla giriş `login_email` RPC ile çözülür. RLS: yalnız aktif personel kaydı olan oturumlar okur; tüm yazmalar RPC'den ve `assert_actor` ile oturumdaki kişiye bağlıdır.
   - Kullanıcı silme yalnız Yönetici; yumuşak silme (`deleted_at`, giriş kaldırılır, hareketlerdeki ad korunur). Son girişli aktif Yönetici silinemez/pasife alınamaz/rolü düşürülemez; kişi kendini silemez/pasife alamaz.
   - Parite: TS `src/lib/domain/accounts.ts` + `locations.ts` ↔ SQL `bootstrap_admin` / `save_personnel` / `delete_personnel` / `create_location`. Birini değiştiren diğerini de değiştirir.
   - **Etkinlik Logu** (`/etkinlik`, yalnız Yönetici): `stock_movements`'tan ayrı, değiştirilemez `activity_log` (TS `ornek-depo:etkinlik`, en çok 10.000). Kurulum, giriş/çıkış, başarısız giriş, kullanıcı ekle/düzenle/sil, rol/durum/şifre değişikliği, lokasyon ekleme ve veri sıfırlama yazılır.
3. **Kritik eşik (2026-12-04 revizyonu):** Ürün başına isteğe bağlı tek eşik, tüm lokasyonların toplamı üzerinden. Kartta "Kritik stok uyarısı tanımla" kutusu: kapalıysa `criticalThreshold: null` (yalnızca toplam 0 → "Tükendi"); açıksa eşik en az 1 (0/boş reddedilir — form + Zod + SQL `check`), toplam ≤ eşik → "Kritik Stok". Eski verideki 0 eşiği null okunur (SQL'de null'a çevrilir).
4. **Transfer:** Anlık ve atomik (iki aşamalı "yolda" yok). Kaynak ≠ hedef, kaynakta yeterli stok şart. Seri numaralı üründe taşınan seri numaraları seçilir. Akıllı kaynak (`suggestSourceLocation`, stock.ts): ürün yalnız bir depoda varsa kaynak otomatik seçilir, birden çok depoda varsa kullanıcı seçer (stoksuz depolar seçilemez), hiçbir yerde yoksa uyarı gösterilir ve kayıt kapanır. Aynı kural Stok Çıkışı'nda da geçerlidir.
5. **Değiştirilemez kayıt:** Stok asla negatife düşmez. `stock_movements` güncellenemez/silinemez; hata, açıklamalı ters hareketle düzeltilir. Ürün silinmez, pasife alınır.
6. **Sayım:** Bir lokasyon seçilir, adet bazlı ürünlerin fiili adedi girilir, farklar `ADJUST` (Sayım Düzeltmesi) hareketi olarak yazılır. Seri numaralı ürünler sayımda salt okunur listelenir; seri bazında giriş/çıkış ile düzeltilir.
   - **Sayım kaydı (2026-12-03 eki):** Onaylanan her sayım `stock_counts` tablosuna (TS: `snapshot.counts`) değiştirilemez bir kayıt yazar — fark çıkmasa da. Her deponun "son sayım tarihi" bu kayıtlardan türetilir; Genel Bakış'ta "Son Sayımdan Geçen Gün" göstergesi (İstanbul takvim günü, `COUNT_DUE_DAYS` = 30 günü geçen depo uyarı verir).
   - **Genel Sayım Onayı:** stoğa dokunmadan 4 depo için birer `general` sayım kaydı oluşturur; yalnızca Yönetici, açıklama + onay kutusu zorunlu.
   - **Hızlı sayım (2026-12-04):** Sayım ekranında "Tümünü Sistemle Eşitle" (tüm Sayılan = Sistem), satır başına ✓ "Sistemle Aynı", "Kalanları Sistemle Eşitle" ve "Boş satırları sistem stoğuyla aynı say" seçeneği vardır; yalnızca fark çıkan kalem yazılır, kalanlar fark 0 sayılır ve lokasyonun tamamı sayılmış kabul edilir. "Farksız Sayımı Onayla" değer girilmeden de aktiftir: stoğa dokunmadan tüm adet bazlı kalemleri sistemle aynı sayar, notu "[Lokasyon] farksız sayıldı" olan sayım kaydı yazar (sayaç 0 gün). Plan hesabı saf fonksiyondur: `buildCountPlan` / `countAdjustments` / `noDiffCountNote` (counts.ts); SQL tarafı değişmez (aynı `confirm_stock_count`).
   - Sayım kapısı da tektir: TS `confirmCount` / `confirmGeneralCount` (src/lib/domain/counts.ts) ↔ SQL `confirm_stock_count` / `confirm_general_count` (düzeltmeler + kayıt tek transaction).
7. **Parasal değer (2026-12-03 revizyonu):** Arayüzde fiyat/maliyet (₺) gösterilmez ve girilmez — Genel Bakış saha/operasyon metrikleriyle çalışır (aktif seri no / katalog kapsamı, depo bazında kalem · kritik · tükenen · son hareket/sayım, kategoriye göre kalem/stok dağılımı; hesaplar `src/lib/domain/overview.ts`). `unit_cost` sütunu veritabanında geriye dönük uyumluluk için kalır; ürün kartı kaydedilirken mevcut değer korunur. Stok birimi toplamlarında metre ile izlenen kalemler adetle karıştırılmaz, "+ N m" olarak ayrı gösterilir.
8. **Katalog:** Kategoriler veridedir (`snapshot.categories` ↔ `product_categories` tablosu). 7 varsayılan kategori (`DEFAULT_CATEGORIES`, constants.ts) her zaman bulunur; Yönetici "Yeni Kalem Ekle" içinden (`+ Yeni Kategori` / listedeki `+ Yeni kategori ekle…`) ad + 2-4 harf SKU öneki ile yenisini ekler (önek boşsa addan önerilir: Güvenlik Sistemleri → GS; anahtar `cat_<önek>`). Ad ve önek benzersizdir, kategori silinmez, eklenmesi etkinlik loguna `CATEGORY_CREATED` yazar. Ekranlar kategori listesini sabitlemez (`inv.categories`, `inv.categoryLabel`). SKU kategori önekiyle otomatik önerilir (`STK-GS-0001`), düzenlenebilir, benzersizdir. Parite: TS `categories.ts` ↔ SQL `create_category`.
   - **Açılış stoğu:** Yeni kartta isteğe bağlı Hedef Lokasyon + miktar (seri takipte seri numaraları, satır başına bir). Doluysa kart ile birlikte IN hareketi yazılır — hepsi ya da hiçbiri: TS `saveProduct` (catalog.ts) ↔ SQL `create_product` (içeride `apply_stock_movement`). Boşsa kart 0 stokla açılır. Mevcut karta açılış girilmez (Stok Girişi kullanılır).
9. **Sayfalar:** Genel Bakış, Envanter, Ürün Detay, Hareket Geçmişi, Sayım, Lokasyonlar (+ detay), Personel, Etkinlik Logu, Ayarlar. Giriş/Çıkış/Transfer/Yeni Kalem her yerden açılan modallardır. Ayarlar'daki veri sıfırlama lokasyonları ve kullanıcı hesaplarını korur, yalnız kataloğu/stoğu yeniden kurar.
10. **Barkod:** Kamera yok; arama kutusu USB/Bluetooth okuyucu ile uyumlu (Enter ile SKU/seri no tam eşleşmesi ürüne gider).

## Temel İş Kuralları
- 4 hareket türü: `IN` Stok Girişi (+), `OUT` Stok Çıkışı (-), `TRANSFER` Lokasyonlar Arası Transfer (⇄), `ADJUST` Sayım Düzeltmesi.
- Hareket semantiği tektir: `from_location_id` azalır, `to_location_id` artar. IN yalnız `to`, OUT yalnız `from`, TRANSFER ikisi, ADJUST biri.
- Her hareket: tür, ürün, miktar (>0), kaynak/hedef, seri numaraları, işlemi yapan (id + ad), referans (irsaliye/iş emri), açıklama, zaman.
- Stok Çıkışı ve Sayım Düzeltmesi için açıklama zorunludur.
- Stok değişikliği yalnızca tek kapıdan yapılır: TS tarafında `applyMovement` (src/lib/domain/movements.ts), Supabase tarafında `apply_stock_movement` RPC. İki uygulama aynı kuralları uygular; birini değiştiren diğerini de değiştirir.
- CSV dışa aktarım: UTF-8 BOM + `;` ayraç (Türkçe Excel uyumlu).

## Kod Düzeni
- `src/lib/domain/` — saf tipler (Zod), sabitler, stok hesapları, hareket uygulama. React/IO bağımlılığı yok; `vitest` ile test edilir.
- `src/lib/data/` — `InventoryRepository` arayüzü, `local` ve `supabase` uygulamaları.
- `src/components/store.tsx` — tek istemci store'u (snapshot + aksiyonlar + aktif kullanıcı).
- `src/app/` — sayfalar; `src/components/` — kabuk, tablolar, modallar, UI parçaları.
- `src/components/brand.tsx` + `brand-logo-paths.ts` — genel kutu işareti + firma adı yer tutucusu (`COMPANY_NAME`, inline SVG; kendi markanızla değiştirilebilir). Renkler: lacivert `#1C478E` (`brand-700`), camgöbeği `#00BDF2` (`accent-400`). Camgöbeği beyaz zeminde metin rengi olarak kullanılmaz (kontrast); metin için `accent-600/700`.
- **Örnek Depo vurgusu:** turuncu `#F57D27` (`text-depo`, `BRAND.orange`) — ürün adında "Depo", açılış ekranında kutu işaretinin yan yüzlerinin alt şeridi, sekme ikonunda raf çizgisi. Marka yazısı Montserrat 700 (`font-brand`). Yatay logo (`BrandLogo`) turuncusuz kalır.
- Sekme ikonları `npm run icons` ile üretilir (`src/app/icon.svg`, `favicon.ico`, `apple-icon.png`; kaynak `brandIconSvg()`); Safari SVG favicon kullanmadığı için ICO/PNG şarttır. Standalone paket aynı kaynaktan PNG/SVG data URI gömer.
- `standalone/` — tek dosyalık test paketi (Vite + vite-plugin-singlefile). Aynı sayfa/bileşenleri hash yönlendiriciyle derler; `next/link` ve `next/navigation` yalnız burada `standalone/next-*.ts(x)` ile değiştirilir. Yeni sayfa eklenirse `standalone/main.tsx` rota tablosuna da eklenir. Paket her zaman Yerel Mod + test bandı (`NEXT_PUBLIC_TEST_BANNER=1`) ile derlenir.

## Komutlar
- `npm run dev` / `npm run build` / `npm run typecheck` / `npm test`
- `npm run build:standalone` → `dist-standalone/Ornek-Depo.html` (file:// ile çalışan ekip içi test sürümü)
- `npm run icons` → sekme/uygulama ikonlarını yeniden üretir
