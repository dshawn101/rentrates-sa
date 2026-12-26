import { expect, it, beforeEach } from 'vitest';
import { allowRequest, parseJsonBody, readRequestBody, resetRateLimits, RequestGuardError } from '../server/http-guard';
import type { IncomingMessage } from 'node:http';

beforeEach(() => resetRateLimits());

it('limits repeated requests for the same key and window', () => {
  expect(allowRequest('ai:1', 2, 60_000)).toBe(true);
  expect(allowRequest('ai:1', 2, 60_000)).toBe(true);
  expect(allowRequest('ai:1', 2, 60_000)).toBe(false);
  expect(allowRequest('ai:2', 2, 60_000)).toBe(true);
});

it('rejects oversized pre-parsed and streamed bodies', async () => {
  await expect(readRequestBody({ body: { prompt: 'x'.repeat(20) } } as IncomingMessage & { body?: unknown }, 10)).rejects.toMatchObject({ status: 413 });
  await expect(readRequestBody({ body: 'x'.repeat(20) } as IncomingMessage & { body?: unknown }, 10)).rejects.toBeInstanceOf(RequestGuardError);
});

it('parses JSON bodies and rejects malformed payloads', () => {
  expect(parseJsonBody('{"ok":true}')).toEqual({ ok: true });
  expect(() => parseJsonBody('{')).toThrow('Invalid request.');
});
