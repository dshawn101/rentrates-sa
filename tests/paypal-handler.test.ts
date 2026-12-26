import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import handler from '../api/paypal';
import { resetRateLimits } from '../server/http-guard';
import type { IncomingMessage, ServerResponse } from 'node:http';

let status = 0;
let output = '';
const response = () => ({ setHeader: vi.fn(), set statusCode(value: number) { status = value; }, end: (body?: string) => { output = body || ''; } }) as unknown as ServerResponse;

beforeEach(() => {
  status = 0;
  output = '';
  resetRateLimits();
  vi.stubEnv('PAYPAL_ENVIRONMENT', 'sandbox');
  vi.stubEnv('PAYPAL_CLIENT_ID', 'client');
  vi.stubEnv('PAYPAL_CLIENT_SECRET', 'secret');
  vi.stubEnv('PAYPAL_LITE_PLAN_ID', 'P-TEST');
  vi.stubEnv('PAYPAL_WEBHOOK_ID', 'WH-TEST');
  vi.stubEnv('APP_ORIGIN', 'https://www.publestudio.com');
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_private');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it('rate-limits billing actions without blocking PayPal webhook retries on a separate budget', async () => {
  const send = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }));
  vi.stubGlobal('fetch', send);
  const billing = { method: 'POST', url: '/api/paypal', headers: { origin: 'https://www.publestudio.com' }, body: { action: 'status' } } as IncomingMessage;
  for (let i = 0; i < 30; i++) await handler(billing, response());
  await handler(billing, response());
  expect(status).toBe(429);
  await handler({ method: 'POST', url: '/api/paypal?action=webhook', query: { action: 'webhook' }, headers: {}, body: { id: 'evt' } } as IncomingMessage & { query?: Record<string, string> }, response());
  expect(status).toBe(503);
  expect(output).not.toContain('secret');
});

it('returns a generic readiness failure instead of internal PayPal errors', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('client-secret-leaked')));
  await handler({ method: 'GET', headers: {} } as IncomingMessage, response());
  expect(status).toBe(200);
  expect(output).toContain('Checkout verification failed.');
  expect(output).not.toContain('client-secret-leaked');
});
