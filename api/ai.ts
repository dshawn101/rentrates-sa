import type { IncomingMessage, ServerResponse } from 'node:http';
import { runAI, validateAIRequest } from '../server/ai-core.js';
import { allowRequest, clientKey, parseJsonBody, readRequestBody, RequestGuardError } from '../server/http-guard.js';
export const config = { maxDuration: 180 };
const MAX_AI_BODY = 150000;
export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json');
  const reply = (status: number, body: object) => { res.statusCode = status; res.end(JSON.stringify(body)); };
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reply(405, { error: 'Use POST.' }); }
  if (!allowRequest(clientKey(req, 'ai'), 40, 10 * 60 * 1000)) return reply(429, { error: 'Too many AI requests. Wait a few minutes and retry.' });
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return reply(503, { error: 'The site account service is not configured.' });
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'Sign in before using AI tools.' });
  // Validate the caller with Supabase; never trust a decoded, unverified JWT.
  try {
    const auth = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, { headers: { apikey: key, Authorization: authorization }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!auth.ok) return reply(401, { error: 'Your session expired. Please sign in again.' });
    let body: unknown;
    try { body = parseJsonBody(await readRequestBody(req, MAX_AI_BODY)); }
    catch (error) { return reply(error instanceof RequestGuardError ? error.status : 400, { error: error instanceof Error ? error.message : 'Invalid request.' }); }
    let input;
    try { input = validateAIRequest(body); } catch (error) { return reply(400, { error: error instanceof Error ? error.message : 'Invalid request.' }); }
    // User keys are held only for this request, sent only to the selected provider (custom endpoints require public-IP validation),
    // and never logged, cached, written to Supabase, or shared with another provider by this relay.
    return reply(200, await runAI(input));
  } catch (error) {
    const message = error instanceof Error && /^(The provider|Provider quota|This model|No image)/.test(error.message) ? error.message : 'The provider could not be reached or timed out. Retry when your connection is stable.';
    return reply(502, { error: message });
  }
}
