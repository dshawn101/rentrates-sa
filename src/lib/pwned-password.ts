export const PWNED_PASSWORD_MESSAGE = 'This password has appeared in a known data breach. Please choose a different password.';
const RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const TIMEOUT_MS = 3000;

function toHex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export async function sha1Hex(password: string) {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password));
  return toHex(digest);
}

export function pwnedRangeContains(body: string, suffix: string) {
  const wanted = suffix.toUpperCase();
  for (const line of body.split(/\r?\n/)) {
    const split = line.indexOf(':');
    if (split < 1) continue;
    if (line.slice(0, split).trim().toUpperCase() === wanted && Number(line.slice(split + 1)) > 0) return true;
  }
  return false;
}

/** Returns true only when the password is known-breached. Network, timeout, and missing Web Crypto fail open. */
export async function isPasswordPwned(password: string, fetchImpl: typeof fetch = fetch, timeoutMs = TIMEOUT_MS) {
  try {
    if (!globalThis.crypto?.subtle) return false;
    const hash = await sha1Hex(password);
    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${RANGE_URL}${prefix}`, {
        method: 'GET',
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!response.ok) return false;
      return pwnedRangeContains(await response.text(), suffix);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

export async function rejectBreachedPassword(password: string, fetchImpl: typeof fetch = fetch) {
  if (await isPasswordPwned(password, fetchImpl)) throw new Error(PWNED_PASSWORD_MESSAGE);
}
