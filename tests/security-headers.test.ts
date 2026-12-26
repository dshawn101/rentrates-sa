import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { safeCoverSrc } from '../src/lib/covers';
import { getGeminiClient } from '../src/lib/gemini';
import { getPicaClient } from '../src/lib/pica';

it('ships browser security headers for the authenticated app without weakening the Series Bible CSP', () => {
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const app = vercel.routes.find((route: { src?: string; headers?: Record<string, string> }) => route.src === '/(?!series-bible(?:/|$)).*');
  const tool = vercel.routes.find((route: { headers?: Record<string, string> }) => route.headers?.['Content-Security-Policy']?.includes('https://openrouter.ai'));
  expect(app.headers['Content-Security-Policy']).toContain("default-src 'none'");
  expect(app.headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
  expect(app.headers['Content-Security-Policy']).toContain('https://www.youtube.com');
  expect(app.headers['Content-Security-Policy']).toContain('https://openlibrary.org');
  expect(app.headers['Content-Security-Policy']).toContain('https://api.pwnedpasswords.com');
  expect(app.headers['X-Frame-Options']).toBe('DENY');
  expect(app.headers['X-Content-Type-Options']).toBe('nosniff');
  expect(app.headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
  expect(app.headers['Permissions-Policy']).toContain('camera=()');
  expect(app.headers['Strict-Transport-Security']).toContain('max-age=63072000');
  expect(tool.headers['Content-Security-Policy']).toContain("script-src 'self'");
  expect(tool.headers['Content-Security-Policy']).not.toContain('unsafe-eval');
  expect(tool.headers['X-Frame-Options']).toBe('DENY');
  expect(tool.headers['X-Content-Type-Options']).toBe('nosniff');
  expect(tool.headers['Strict-Transport-Security']).toContain('max-age=63072000');
});

it('allows only safe cover image sources and never loads legacy browser platform keys', () => {
  expect(safeCoverSrc('https://project.supabase.co/storage/v1/object/sign/book-covers/a.jpg')).toContain('https://');
  expect(safeCoverSrc('javascript:alert(1)')).toBe('');
  expect(safeCoverSrc('data:text/html;base64,PHNjcmlwdD4=')).toBe('');
  expect(safeCoverSrc('http://cdn.example/cover.jpg')).toBe('');
  expect(() => getGeminiClient()).toThrow(/AI Providers/);
  expect(() => getPicaClient()).toThrow(/Design tools/);
});
