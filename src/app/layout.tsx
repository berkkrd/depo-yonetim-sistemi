import type { Metadata, Viewport } from "next";
import { Fira_Code, Fira_Sans, Montserrat } from "next/font/google";
import { ActionsProvider } from "@/components/actions";
import { AppShell } from "@/components/shell";
import { SplashScreen } from "@/components/splash";
import { InventoryProvider } from "@/components/store";
import { ToastProvider } from "@/components/toast";
import "./globals.css";

const firaSans = Fira_Sans({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-fira-sans",
  display: "swap",
});
const firaCode = Fira_Code({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
  variable: "--font-fira-code",
  display: "swap",
});

/** Marka yazı tipi — yalnızca marka yazısında kullanılır. */
const montserrat = Montserrat({
  subsets: ["latin", "latin-ext"],
  weight: ["700"],
  variable: "--font-montserrat",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Örnek Depo", template: "%s · Örnek Depo" },
  description: "Örnek Teknoloji kurumsal stok ve lokasyon kontrol sistemi",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#183b75",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className={`${firaSans.variable} ${firaCode.variable} ${montserrat.variable}`}>
      <body className="font-sans">
        <SplashScreen />
        <ToastProvider>
          <InventoryProvider>
            <ActionsProvider>
              <AppShell>{children}</AppShell>
            </ActionsProvider>
          </InventoryProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
