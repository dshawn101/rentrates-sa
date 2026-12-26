import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import handler from '../api/series-bible-event';
import { resetRateLimits } from '../server/http-guard';
import type { IncomingMessage, ServerResponse } from 'node:http';

let status = 0;
const response = () => ({ setHeader: vi.fn(), set statusCode(value: number) { status = value; }, end: () => undefined }) as unknown as ServerResponse;

beforeEach(() => {
  status = 0;
  resetRateLimits();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
  vi.stubEnv('APP_ORIGIN', 'https://www.publestudio.com');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it('rejects foreign origins and oversized event bodies', async () => {
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  await handler({ method: 'POST', headers: { origin: 'https://evil.invalid' }, body: 'start' } as IncomingMessage, response());
  expect(status).toBe(403);
  await handler({ method: 'POST', headers: { origin: 'https://www.publestudio.com' }, body: 'x'.repeat(80) } as IncomingMessage, response());
  expect(status).toBe(400);
  expect(send).not.toHaveBeenCalled();
});

it('accepts a predefined event from the site origin', async () => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', send);
  await handler({ method: 'POST', headers: { origin: 'https://www.publestudio.com' }, body: 'export' } as IncomingMessage, response());
  expect(status).toBe(204);
  expect(send.mock.calls[0][1].body).toBe(JSON.stringify({ event: 'export' }));
});
