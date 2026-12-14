"use client";

import { useEffect, useState } from "react";
import { BrandMark } from "./brand";
import { BRAND } from "./brand-logo-paths";

/** Açılış ekranının görünür kalma süresi (sayfa yüklenmeye başladığı andan itibaren). */
const HOLD_MS = 2500;
const FADE_MS = 500;
/** Hareket azaltma tercihinde: kısa bekleme, animasyonsuz kapanış. */
const REDUCED_HOLD_MS = 400;

type Phase = "visible" | "leaving" | "gone";

/**
 * Tam ekran açılış ekranı.
 * Sunucu HTML'inde de render edilir; böylece ilk boyamada uygulama arayüzü görünmeden logo gelir.
 * Süre performance.now() ile sayfa açılışından ölçülür; hydration gecikmesi beklemeye eklenmez.
 * Kapanırken pointer-events kapanır, geçiş bitince bileşen DOM'dan kalkar.
 */
export function SplashScreen() {
  const [phase, setPhase] = useState<Phase>("visible");

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hold = Math.max(0, (reduced ? REDUCED_HOLD_MS : HOLD_MS) - performance.now());
    const fade = reduced ? 0 : FADE_MS;
    const t1 = window.setTimeout(() => setPhase("leaving"), hold);
    const t2 = window.setTimeout(() => setPhase("gone"), hold + fade);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  if (phase === "gone") return null;
  const leaving = phase === "leaving";

  return (
    <div
      aria-hidden={leaving}
      className="app-splash fixed inset-0 z-[100] grid place-items-center transition-opacity duration-500 ease-out motion-reduce:transition-none"
      style={{ opacity: leaving ? 0 : 1, pointerEvents: leaving ? "none" : "auto" }}
    >
      <div role="status" className="flex flex-col items-center">
        <BrandMark depoAccent className="app-splash-mark h-auto w-36 drop-shadow-[0_10px_30px_rgb(0_189_242/0.25)] sm:w-48" />
        {/* Kurumsal yazı tipi (Montserrat 700); "Örnek" logodaki beyaz, "Depo" #F57D27 turuncu */}
        <p className="app-splash-word mt-7 font-brand text-4xl leading-none font-bold tracking-tight sm:mt-8 sm:text-5xl">
          <span style={{ color: BRAND.white }}>Örnek</span> <span style={{ color: BRAND.orange }}>Depo</span>
        </p>
        <span className="sr-only">yükleniyor</span>
      </div>
    </div>
  );
}
