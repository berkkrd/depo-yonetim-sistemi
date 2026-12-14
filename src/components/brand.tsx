import { useId } from "react";
import { BRAND, DEPO_ACCENT_CUT_Y, LOGO_PATHS, MARK_VIEWBOX, type LogoPart } from "./brand-logo-paths";

/** İşaret varyantları: koyu zemin (lacivert menü) ve açık zemin. */
const PALETTE: Record<"onDark" | "onLight", Record<LogoPart, string>> = {
  onDark: { top: BRAND.cyan, side: BRAND.white },
  onLight: { top: BRAND.cyan, side: BRAND.navy },
};

/** Firma adı yer tutucusu — kendi markanızla değiştirin. */
export const COMPANY_NAME = "Örnek Teknoloji";

/** Yatay logo: kutu işareti + firma adı. Inline SVG; tek dosyalık HTML'de de kırılmaz. */
export function BrandLogo({ tone = "onDark", className }: { tone?: "onDark" | "onLight"; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className ?? ""}`} role="img" aria-label={COMPANY_NAME}>
      <BrandMark tone={tone} className="h-full w-auto" />
      <span
        className="font-brand text-sm leading-tight font-bold tracking-wide uppercase"
        style={{ color: tone === "onDark" ? BRAND.white : BRAND.navy }}
        aria-hidden
      >
        {COMPANY_NAME}
      </span>
    </span>
  );
}

/**
 * Yalnızca kutu işareti (dar alanlar, açılış ekranı).
 * `depoAccent`: yan yüzlerin alt şeridine depo turuncusu (#F57D27) vurgusu.
 */
export function BrandMark({
  tone = "onDark",
  depoAccent = false,
  className,
}: {
  tone?: "onDark" | "onLight";
  depoAccent?: boolean;
  className?: string;
}) {
  const clipId = useId();
  const [x, , w] = MARK_VIEWBOX.split(" ").map(Number) as [number, number, number, number];
  const sides = LOGO_PATHS.filter((p) => p.part === "side");
  return (
    <svg viewBox={MARK_VIEWBOX} className={className} aria-hidden>
      {LOGO_PATHS.map((p, i) => (
        <path key={i} d={p.d} fill={PALETTE[tone][p.part]} />
      ))}
      {depoAccent && (
        <>
          <clipPath id={clipId}>
            <rect x={x} y={DEPO_ACCENT_CUT_Y} width={w} height={100} />
          </clipPath>
          <g clipPath={`url(#${clipId})`}>
            {sides.map((p, i) => (
              <path key={i} d={p.d} fill={BRAND.orange} />
            ))}
          </g>
        </>
      )}
    </svg>
  );
}
