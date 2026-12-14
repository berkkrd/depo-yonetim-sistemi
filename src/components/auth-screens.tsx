"use client";

import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { Check, Eye, EyeOff, Info, KeyRound, LogIn, ShieldCheck } from "lucide-react";
import { BrandMark } from "./brand";
import { BRAND } from "./brand-logo-paths";
import { TestBanner } from "./test-banner";
import { Button, Field } from "./ui";
import { PASSWORD_MIN_LENGTH } from "@/lib/domain/constants";
import type { Result, SetupInput } from "@/lib/domain/types";
import { cn } from "@/lib/format";

type Source = "local" | "supabase";

// ---------------------------------------------------------------------------
// Ortak parçalar
// ---------------------------------------------------------------------------
/** Göster/gizle düğmeli şifre alanı. */
export function PasswordInput({ id, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { id: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input id={id} type={visible ? "text" : "password"} className={cn("input pr-11", className)} spellCheck={false} {...rest} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 grid w-10 cursor-pointer place-items-center rounded-r-md text-slate-500 hover:text-slate-900"
        aria-label={visible ? "Şifreyi gizle" : "Şifreyi göster"}
        aria-controls={id}
      >
        {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
}

/** Şifre kuralları — yazarken karşılananlar işaretlenir (PasswordSchema ile aynı kurallar). */
export function PasswordRules({ password, confirm }: { password: string; confirm?: string }) {
  const rules = [
    { ok: password.length >= PASSWORD_MIN_LENGTH, label: `En az ${PASSWORD_MIN_LENGTH} karakter` },
    { ok: /\p{L}/u.test(password), label: "En az bir harf" },
    { ok: /\d/.test(password), label: "En az bir rakam" },
    ...(confirm !== undefined ? [{ ok: password.length > 0 && password === confirm, label: "Şifreler aynı" }] : []),
  ];
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs" aria-label="Şifre kuralları">
      {rules.map((r) => (
        <li key={r.label} className={cn("flex items-center gap-1.5", r.ok ? "text-emerald-700" : "text-slate-500")}>
          <Check className={cn("size-3.5", r.ok ? "opacity-100" : "opacity-30")} aria-hidden />
          {r.label}
          <span className="sr-only">{r.ok ? " (karşılandı)" : " (karşılanmadı)"}</span>
        </li>
      ))}
    </ul>
  );
}

export const passwordAcceptable = (p: string) => p.length >= PASSWORD_MIN_LENGTH && /\p{L}/u.test(p) && /\d/.test(p);

function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 ring-inset" role="alert">
      {children}
    </p>
  );
}

/** Kurulum ve giriş ekranlarının ortak çerçevesi: açılış ekranıyla aynı lacivert zemin ve marka. */
function AuthFrame({ children, source, wide }: { children: ReactNode; source: Source; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-slate-100">
      <TestBanner />
      <div className="app-splash flex flex-1 items-start justify-center px-4 py-8 sm:items-center sm:py-12">
        <div className={cn("w-full", wide ? "max-w-xl" : "max-w-md")}>
          <div className="mb-6 flex flex-col items-center text-center">
            <BrandMark depoAccent className="h-auto w-20 drop-shadow-[0_10px_30px_rgb(0_189_242/0.25)]" />
            <p className="mt-4 font-brand text-3xl leading-none font-bold tracking-tight">
              <span style={{ color: BRAND.white }}>Örnek</span> <span style={{ color: BRAND.orange }}>Depo</span>
            </p>
            <p className="mt-2 text-sm text-brand-100">Stok ve Lokasyon Kontrol Sistemi</p>
          </div>
          <div className="rounded-xl bg-white shadow-2xl ring-1 ring-black/5">{children}</div>
          <p className="mt-4 text-center text-xs text-brand-200">
            Veri kaynağı: {source === "supabase" ? "Supabase (ortak veritabanı)" : "Yerel Mod — veriler yalnızca bu tarayıcıda saklanır"}
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// İlk kurulum
// ---------------------------------------------------------------------------
export function SetupScreen({
  source,
  notice,
  onSubmit,
}: {
  source: Source;
  notice?: string;
  onSubmit: (input: SetupInput) => Promise<Result<null>>;
}) {
  const [fullName, setFullName] = useState("");
  const [title, setTitle] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const emailRequired = source === "supabase";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setError("Şifreler aynı değil.");
    setSaving(true);
    setError(null);
    const r = await onSubmit({ fullName, title, username, email, password });
    setSaving(false);
    if (!r.ok) setError(r.error);
  }

  return (
    <AuthFrame source={source} wide>
      <div className="flex items-start gap-3 border-b border-slate-200 px-6 py-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-700">
          <ShieldCheck className="size-5" aria-hidden />
        </span>
        <div>
          <h1 className="text-lg font-semibold text-slate-900">İlk Kurulum — Yönetici Hesabı</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Sistemde henüz Yönetici tanımlı değil. Oluşturacağınız hesap tüm yetkilere sahip olur; diğer kullanıcıları Personel ekranından eklersiniz.
          </p>
        </div>
      </div>
      <form onSubmit={submit} className="grid gap-4 px-6 py-5 sm:grid-cols-2">
        {notice && (
          <p className="flex gap-2 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-sky-200 ring-inset sm:col-span-2" role="status">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> {notice}
          </p>
        )}
        <Field label="Ad Soyad" required>
          {(id) => <input id={id} className="input" value={fullName} required maxLength={80} autoComplete="name" onChange={(e) => setFullName(e.target.value)} />}
        </Field>
        <Field label="Unvan">
          {(id) => <input id={id} className="input" value={title} maxLength={80} placeholder="Yönetici" onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <Field label="Kullanıcı Adı" required hint="Küçük harf, rakam ve . _ - (ör. ornek.k)">
          {(id) => (
            <input
              id={id}
              className="input font-mono"
              value={username}
              required
              maxLength={32}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
            />
          )}
        </Field>
        <Field label="E-posta" required={emailRequired} hint={emailRequired ? "Supabase giriş hesabı bu e-postaya bağlanır." : "İsteğe bağlı; e-posta ile de giriş yapılabilir."}>
          {(id) => <input id={id} className="input" type="email" value={email} required={emailRequired} maxLength={120} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label="Şifre" required>
          {(id) => <PasswordInput id={id} value={password} required autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <Field label="Şifre (tekrar)" required>
          {(id) => <PasswordInput id={id} value={confirm} required autoComplete="new-password" onChange={(e) => setConfirm(e.target.value)} />}
        </Field>
        <div className="sm:col-span-2">
          <PasswordRules password={password} confirm={confirm} />
        </div>
        {error && <div className="sm:col-span-2"><ErrorBox>{error}</ErrorBox></div>}
        <Button
          type="submit"
          variant="primary"
          icon={ShieldCheck}
          className="sm:col-span-2"
          disabled={saving || !passwordAcceptable(password) || password !== confirm}
        >
          {saving ? "Hesap oluşturuluyor…" : "Yönetici Hesabını Oluştur"}
        </Button>
      </form>
    </AuthFrame>
  );
}

// ---------------------------------------------------------------------------
// Giriş
// ---------------------------------------------------------------------------
export function LoginScreen({
  source,
  notice,
  onSubmit,
}: {
  source: Source;
  notice?: string;
  onSubmit: (identifier: string, password: string) => Promise<Result<null>>;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const r = await onSubmit(identifier, password);
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      setPassword("");
    }
  }

  return (
    <AuthFrame source={source}>
      <div className="flex items-start gap-3 border-b border-slate-200 px-6 py-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-700">
          <KeyRound className="size-5" aria-hidden />
        </span>
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Kullanıcı Girişi</h1>
          <p className="mt-0.5 text-sm text-slate-600">Yetkileriniz rolünüze göre (Yönetici, Depo Sorumlusu, Görüntüleyici) açılır.</p>
        </div>
      </div>
      <form onSubmit={submit} className="grid gap-4 px-6 py-5">
        {notice && (
          <p className="flex gap-2 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-sky-200 ring-inset" role="status">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> {notice}
          </p>
        )}
        <Field label="Kullanıcı Adı veya E-posta" required>
          {(id) => (
            <input
              id={id}
              className="input"
              value={identifier}
              required
              maxLength={120}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              onChange={(e) => setIdentifier(e.target.value)}
            />
          )}
        </Field>
        <Field label="Şifre" required>
          {(id) => <PasswordInput id={id} value={password} required autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        {error && <ErrorBox>{error}</ErrorBox>}
        <Button type="submit" variant="primary" icon={LogIn} disabled={saving || !identifier.trim() || !password}>
          {saving ? "Giriş yapılıyor…" : "Giriş Yap"}
        </Button>
        <p className="text-xs text-slate-500">
          {source === "supabase"
            ? "Şifrenizi unuttuysanız Yöneticiniz Supabase panelinden (Authentication → Users) sıfırlayabilir."
            : "Şifrenizi unuttuysanız Yöneticiniz Personel ekranından yeni şifre belirleyebilir."}
        </p>
      </form>
    </AuthFrame>
  );
}
