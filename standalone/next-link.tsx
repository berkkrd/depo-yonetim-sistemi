/**
 * `next/link` yerine geçen bileşen: href'i hash adresine çevirir (#/envanter/...).
 * Yeni sekmede açma, kopyalama gibi tarayıcı davranışları normal <a> olarak korunur.
 */
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { toHash } from "./router";

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
  children?: ReactNode;
  prefetch?: boolean;
  replace?: boolean;
  scroll?: boolean;
};

export default function Link({ href, prefetch: _p, replace: _r, scroll: _s, ...rest }: LinkProps) {
  return <a href={toHash(href)} {...rest} />;
}
