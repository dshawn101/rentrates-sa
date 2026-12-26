import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { isPasswordPwned, pwnedRangeContains, rejectBreachedPassword, PWNED_PASSWORD_MESSAGE, sha1Hex } from '../src/lib/pwned-password';

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex').toUpperCase();

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('hashes with SHA-1 and sends only the 5-character prefix to the range API', async () => {
  const password = 'correct horse battery staple';
  const hash = sha1(password);
  expect(await sha1Hex(password)).toBe(hash);
  const fetchImpl = vi.fn().mockImplementation(async () => new Response(`${hash.slice(5)}:0\n`, { status: 200 }));
  await expect(isPasswordPwned(password, fetchImpl)).resolves.toBe(false);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(fetchImpl.mock.calls[0][0]).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
  expect(String(fetchImpl.mock.calls[0][0])).not.toContain(hash);
  expect(String(fetchImpl.mock.calls[0][0])).not.toContain(password);
  expect(fetchImpl.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'omit' });
  expect(fetchImpl.mock.calls[0][1].headers).toBeUndefined();
});

it('blocks a breached password and allows a password that is absent from the range', async () => {
  const breached = 'password';
  const hash = sha1(breached);
  const fetchImpl = vi.fn().mockImplementation(async () => new Response(`00000000000000000000000000000000000:12\n${hash.slice(5)}:3861493\n`, { status: 200 }));
  await expect(isPasswordPwned(breached, fetchImpl)).resolves.toBe(true);
  await expect(rejectBreachedPassword(breached, fetchImpl)).rejects.toThrow(PWNED_PASSWORD_MESSAGE);
  fetchImpl.mockImplementation(async () => new Response('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:9\n', { status: 200 }));
  await expect(isPasswordPwned('a-unique-unpublished-passphrase', fetchImpl)).resolves.toBe(false);
  expect(pwnedRangeContains(`${hash.slice(5)}:0`, hash.slice(5))).toBe(false);
});

it('fails open on timeout, network errors, non-200 responses, and missing Web Crypto', async () => {
  const hanging = vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
  }));
  await expect(isPasswordPwned('password', hanging as unknown as typeof fetch, 20)).resolves.toBe(false);

  await expect(isPasswordPwned('password', vi.fn().mockRejectedValue(new Error('network down')) as unknown as typeof fetch)).resolves.toBe(false);
  await expect(isPasswordPwned('password', vi.fn().mockResolvedValue(new Response('nope', { status: 503 })) as unknown as typeof fetch)).resolves.toBe(false);

  vi.stubGlobal('crypto', { subtle: undefined });
  const fetchImpl = vi.fn();
  await expect(isPasswordPwned('password', fetchImpl)).resolves.toBe(false);
  expect(fetchImpl).not.toHaveBeenCalled();
});
