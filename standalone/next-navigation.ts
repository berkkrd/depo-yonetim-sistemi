/**
 * `next/navigation` yerine geçen ince katman (yalnızca tek dosyalık derlemede alias ile kullanılır).
 * Uygulama kodunda kullanılan API'ler: usePathname, useRouter, useParams, useSearchParams.
 */
import { useMemo } from "react";
import { navigate, useHashLocation, useRouteParams } from "./router";

export function usePathname(): string {
  return useHashLocation().pathname;
}

export function useSearchParams(): URLSearchParams {
  const { search } = useHashLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export function useParams<T extends Record<string, string> = Record<string, string>>(): T {
  return useRouteParams() as T;
}

const router = {
  push: (href: string) => navigate(href),
  replace: (href: string) => navigate(href, true),
  back: () => history.back(),
  forward: () => history.forward(),
  refresh: () => {},
  prefetch: () => {},
};

export function useRouter() {
  return router;
}
