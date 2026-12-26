import type { IncomingMessage } from 'node:http';

const buckets = new Map<string, { count: number; reset: number }>();

export class RequestGuardError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function clientKey(req: IncomingMessage, extra = '') {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const ip = raw?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  return extra ? `${ip}:${extra}` : ip;
}

export function allowRequest(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [entry, value] of buckets) if (value.reset <= now) buckets.delete(entry);
    if (buckets.size > 5000) buckets.clear();
  }
  const current = buckets.get(key);
  if (!current || current.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

export function resetRateLimits() {
  buckets.clear();
}

export async function readRequestBody(req: IncomingMessage & { body?: unknown }, limit: number) {
  if (typeof req.body === 'string') {
    if (req.body.length > limit) throw new RequestGuardError(413, 'Request too large.');
    return req.body;
  }
  if (req.body !== undefined) {
    const raw = JSON.stringify(req.body);
    if (raw.length > limit) throw new RequestGuardError(413, 'Request too large.');
    return raw;
  }
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw new RequestGuardError(413, 'Request too large.');
  }
  return raw;
}

export function parseJsonBody(raw: string) {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    throw new RequestGuardError(400, 'Invalid request.');
  }
}
