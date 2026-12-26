import type { IncomingMessage, ServerResponse } from 'node:http';
import { allowRequest, clientKey, parseJsonBody, readRequestBody } from '../server/http-guard.js';

function allowedOrigin() {
  try { return process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : 'https://www.publestudio.com'; }
  catch { return 'https://www.publestudio.com'; }
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const finish = (status: number) => { res.statusCode = status; res.end(); };
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return finish(405); }
  if (req.headers.origin !== allowedOrigin()) return finish(403);
  if (!allowRequest(clientKey(req, 'series-bible'), 20, 60 * 1000)) return finish(429);
  let event: unknown;
  try {
    const raw = (await readRequestBody(req, 64)).trim();
    event = raw.startsWith('"') ? parseJsonBody(raw) : raw;
  } catch {
    return finish(400);
  }
  if (event !== 'start' && event !== 'export' && event !== 'signup') return finish(400);
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return finish(503);
  try {
    const result = await fetch(new URL('/rest/v1/series_bible_event_input', url), {
      method: 'POST',
      headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ event }),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    return finish(result.ok ? 204 : 503);
  } catch {
    return finish(503);
  }
}
