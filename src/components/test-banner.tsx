import { FlaskConical } from "lucide-react";

/**
 * Ekip içi test sürümü bandı. Yalnızca NEXT_PUBLIC_TEST_BANNER=1 iken görünür:
 * tek dosyalık test paketi (npm run build:standalone) bunu her zaman açar,
 * normal Next.js derlemesinde kapalıdır.
 */
export function TestBanner() {
  if (process.env.NEXT_PUBLIC_TEST_BANNER !== "1") return null;
  return (
    <div role="note" aria-label="Test sürümü bilgisi" className="border-b border-accent-600/30 bg-accent-50 text-accent-700">
      <div className="mx-auto flex max-w-[1600px] items-start gap-2.5 px-4 py-2 text-xs leading-relaxed sm:items-center sm:px-6 lg:px-8">
        <FlaskConical className="mt-0.5 size-4 shrink-0 sm:mt-0" aria-hidden />
        <p className="text-slate-800">
          <span className="mr-1.5 inline-flex items-center rounded bg-brand-700 px-1.5 py-px text-[10px] font-semibold tracking-wider text-white uppercase">
            Test Sürümü
          </span>
          Bu sürüm ekip içi <strong className="font-semibold">test ve geri bildirim</strong> amaçlıdır. Geri bildirimleriniz toplanacak;
          tüm güncellemeler ve geliştirmeler <strong className="font-semibold">orijinal proje dosyaları</strong> üzerinden yapılacaktır.
          Bu dosyada girilen veriler yalnızca bu tarayıcıda saklanır.
        </p>
      </div>
    </div>
  );
}
