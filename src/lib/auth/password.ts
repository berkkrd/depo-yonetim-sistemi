/**
 * Şifre özeti (Yerel Mod). PBKDF2-SHA256, 16 bayt rastgele tuz, 210.000 tur (OWASP 2023 önerisi).
 * Şifrenin kendisi hiçbir yerde saklanmaz. Supabase modunda şifreler Supabase Auth'tadır; bu modül kullanılmaz.
 */
export interface PasswordHash {
  v: 1;
  alg: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  hash: string;
}

export const PBKDF2_ITERATIONS = 210_000;

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    throw new Error(
      "Bu tarayıcı bağlamında şifreleme (Web Crypto) kullanılamıyor. Uygulamayı https, localhost veya doğrudan dosyadan (file://) güncel bir tarayıcıyla açın.",
    );
  }
  return s;
}

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const s = subtle();
  const key = await s.importKey("raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await s.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<PasswordHash> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, iterations);
  return { v: 1, alg: "PBKDF2-SHA256", iterations, salt: toB64(salt), hash: toB64(hash) };
}

/** Sabit süreli karşılaştırma (zamanlama farkından bilgi sızmasın). */
export async function verifyPassword(password: string, stored: PasswordHash): Promise<boolean> {
  const expected = fromB64(stored.hash);
  const actual = await derive(password, fromB64(stored.salt), stored.iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i]! ^ expected[i]!;
  return diff === 0;
}
