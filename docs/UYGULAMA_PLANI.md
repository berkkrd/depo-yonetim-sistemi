# Örnek Depo — Uygulama Planı

Kararlar: `docs/MIMARI_KARARLAR.md` → "Onaylanmış Mimari Kararlar". Bu plan o kararların nasıl inşa edildiğini sıralar.

## Aşama 1 — İskelet
- Next.js 16 App Router + TypeScript strict + Tailwind v4 + Lucide + Zod + supabase-js, vitest.
- Fira Sans / Fira Code (`next/font`, latin-ext), lacivert/slate tasarım token'ları `globals.css` içinde.

## Aşama 2 — Domain (saf TS, test edilir)
- `domain/types.ts`: Zod şemaları → Location, Personnel, Product, StockLevel, SerialItem, Movement, Snapshot, MovementInput, ProductInput, PersonnelInput.
- `domain/constants.ts`: kategoriler (+SKU önekleri), birimler, roller, hareket türleri, Türkçe etiketler, rol yetkileri.
- `domain/stock.ts`: stok indeksi (adet + seri), toplam, durum (Normal / Kritik / Tükendi), değer.
- `domain/movements.ts`: `applyMovement(snapshot, input, actor)` — SQL `apply_stock_movement` ile aynı kurallar.
- `domain/csv.ts`: UTF-8 BOM + `;` ayraçlı CSV.
- Testler: giriş/çıkış/transfer/düzeltme, negatif stok engeli, seri kuralları, yetki.

## Aşama 3 — Veri katmanı
- `InventoryRepository` arayüzü: `load`, `applyMovement`, `saveProduct`, `savePersonnel`, `reset?`.
- `local`: localStorage (`ornek-depo:v1`), seed ile başlatma, sekmeler arası senkron.
- `supabase`: tablo okuma + `apply_stock_movement` RPC; her yazmadan sonra snapshot tazelenir.
- `seed-data.ts`: tek kaynak; `scripts/generate-seed-sql.ts` aynı veriden `supabase/seed.sql` üretir. Açılış stoğu, "Açılış stoku" açıklamalı IN hareketleriyle oluşturulur (denetim izi tutarlı).

## Aşama 4 — Arayüz
- Kabuk: kenar menü (mobilde çekmece), üst bar (barkod uyumlu arama, hızlı işlemler, aktif kullanıcı, veri kaynağı rozeti).
- Sayfalar: Genel Bakış, Envanter, Ürün Detay, Hareket Geçmişi, Sayım, Lokasyonlar (+detay), Personel, Ayarlar.
- Modallar: Stok Girişi, Stok Çıkışı, Transfer, Ürün Kartı (yeni/düzenle), Personel.
- CSV dışa aktarım: Envanter, Lokasyon detayı, Hareket Geçmişi.

## Aşama 5 — Doğrulama
- `npm run typecheck`, `npm test`, `npm run build`.
- Tarayıcıda uçtan uca: giriş → transfer → çıkış → sayım → hareket geçmişi → CSV; mobil görünüm.

## Bilinçli olarak kapsam dışı (v1)
- Gerçek kimlik doğrulama (Supabase Auth) — rol kontrolü şimdilik arayüzde.
- İki aşamalı transfer, raf/göz lokasyonu, kamera ile barkod, lokasyon CRUD.
