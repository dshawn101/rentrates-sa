import { z } from 'zod';

export const OPEN_LIBRARY_SEARCH_URL = 'https://openlibrary.org/search.json';
export const OPEN_LIBRARY_FIELDS = 'key,title,author_name,first_publish_year,cover_i,edition_count';
export const OPEN_LIBRARY_TIMEOUT_MS = 5000;
export const OPEN_LIBRARY_UNAVAILABLE =
  'Open Library could not be reached just now. The AI-suggested comps are still shown.';

const boundedText = (max: number) => z.string().trim().min(1).max(max);

export const suggestedCompTitleSchema = z.object({
  title: boundedText(160),
  whyItFits: boundedText(280),
  author: boundedText(160).optional(),
});

export const compVerificationSchema = z.object({
  suggestedTitle: boundedText(160),
  suggestedAuthor: boundedText(160).optional(),
  status: z.enum(['verified', 'unconfirmed']),
  matchedTitle: boundedText(200).optional(),
  matchedAuthor: boundedText(200).optional(),
  firstPublishYear: z.number().int().min(0).max(3000).optional(),
  openLibraryUrl: z.string().url().refine(isOpenLibraryUrl).optional(),
  coverId: z.number().int().positive().optional(),
}).superRefine((value, ctx) => {
  if (value.status === 'verified' && (!value.matchedTitle || !value.openLibraryUrl)) {
    ctx.addIssue({ code: 'custom', message: 'Verified comps need a matched title and Open Library URL.' });
  }
});

export type SuggestedCompTitle = z.infer<typeof suggestedCompTitleSchema>;
export type CompVerification = z.infer<typeof compVerificationSchema>;

export interface CompLookupQuery {
  title: string;
  author?: string;
}

export interface CompVerificationBatch {
  items: CompVerification[];
  checkedAt: string;
  degraded: boolean;
}

export interface OpenLibraryLookupOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface OpenLibraryDoc {
  key?: unknown;
  title?: unknown;
  author_name?: unknown;
  first_publish_year?: unknown;
  cover_i?: unknown;
  edition_count?: unknown;
}

const clip = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function isOpenLibraryUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'openlibrary.org' && !url.username && !url.password && !url.port && url.pathname.startsWith('/');
  } catch {
    return false;
  }
}

export function isOpenLibraryKey(value: string) {
  return /^\/(?:works|books|authors)\/[A-Za-z0-9]+$/.test(value);
}

export function normalizeCatalogText(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function splitCompTitle(item: { title: string; author?: string }): CompLookupQuery {
  const author = item.author?.trim();
  if (author) return { title: item.title.trim(), author };
  const match = item.title.trim().match(/^(.*?)\s+by\s+(.+)$/i);
  if (match?.[1]?.trim() && match[2]?.trim()) return { title: match[1].trim(), author: match[2].trim() };
  return { title: item.title.trim() };
}

export function coerceSuggestedComp(item: unknown): unknown {
  if (!item || typeof item !== 'object') return item;
  const row = item as Record<string, unknown>;
  const title = clip(row.title, 160);
  const whyItFits = clip(row.whyItFits, 280);
  const author = clip(row.author, 160);
  return author ? { title, author, whyItFits } : { title, whyItFits };
}

export function readCompVerifications(value: unknown): CompVerification[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  const items = value.flatMap(item => {
    const parsed = compVerificationSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  return items.length ? items : undefined;
}

export function findCompVerification(verifications: CompVerification[] | undefined, title: string) {
  if (!verifications?.length) return undefined;
  const wanted = normalizeCatalogText(title);
  return verifications.find(item => normalizeCatalogText(item.suggestedTitle) === wanted);
}

export function buildOpenLibrarySearchUrl(query: CompLookupQuery) {
  const params = new URLSearchParams({
    title: query.title.trim(),
    fields: OPEN_LIBRARY_FIELDS,
    limit: '3',
  });
  if (query.author?.trim()) params.set('author', query.author.trim());
  return `${OPEN_LIBRARY_SEARCH_URL}?${params.toString()}`;
}

function asAuthors(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean)
    : [];
}

function titlesMatch(candidate: string, wanted: string) {
  const left = normalizeCatalogText(candidate);
  const right = normalizeCatalogText(wanted);
  if (!left || !right) return 0;
  if (left === right) return 3;
  if (left.includes(right) || right.includes(left)) return 1;
  return 0;
}

function authorsMatch(authors: string[], wanted?: string) {
  if (!wanted?.trim()) return 0;
  const right = normalizeCatalogText(wanted);
  return authors.some(author => {
    const left = normalizeCatalogText(author);
    return left === right || left.includes(right) || right.includes(left);
  }) ? 2 : -1;
}

export function pickBestOpenLibraryMatch(docs: unknown, query: CompLookupQuery) {
  if (!Array.isArray(docs)) return null;
  const seen = new Set<string>();
  const candidates: {
    key: string;
    title: string;
    authors: string[];
    year?: number;
    coverId?: number;
    titleScore: number;
    authorScore: number;
    editions: number;
  }[] = [];

  for (const raw of docs) {
    if (!raw || typeof raw !== 'object') continue;
    const doc = raw as OpenLibraryDoc;
    const key = typeof doc.key === 'string' ? doc.key.trim() : '';
    const title = typeof doc.title === 'string' ? doc.title.trim() : '';
    if (!isOpenLibraryKey(key) || !title || seen.has(key)) continue;
    seen.add(key);
    const titleScore = titlesMatch(title, query.title);
    if (!titleScore) continue;
    const authors = asAuthors(doc.author_name);
    const authorScore = authorsMatch(authors, query.author);
    if (query.author?.trim() && authorScore < 0) continue;
    const year = typeof doc.first_publish_year === 'number' && Number.isFinite(doc.first_publish_year)
      ? Math.trunc(doc.first_publish_year)
      : undefined;
    const coverId = typeof doc.cover_i === 'number' && Number.isFinite(doc.cover_i) && doc.cover_i > 0
      ? Math.trunc(doc.cover_i)
      : undefined;
    const editions = typeof doc.edition_count === 'number' && Number.isFinite(doc.edition_count) ? doc.edition_count : 0;
    candidates.push({ key, title, authors, year, coverId, titleScore, authorScore, editions });
  }

  candidates.sort((left, right) =>
    right.titleScore - left.titleScore || right.authorScore - left.authorScore || right.editions - left.editions,
  );
  return candidates[0] || null;
}

function unconfirmed(query: CompLookupQuery, suggestedTitle: string): CompVerification {
  return {
    suggestedTitle,
    ...(query.author ? { suggestedAuthor: query.author } : {}),
    status: 'unconfirmed',
  };
}

function verified(query: CompLookupQuery, suggestedTitle: string, match: NonNullable<ReturnType<typeof pickBestOpenLibraryMatch>>): CompVerification {
  return {
    suggestedTitle,
    ...(query.author ? { suggestedAuthor: query.author } : {}),
    status: 'verified',
    matchedTitle: match.title,
    ...(match.authors[0] ? { matchedAuthor: match.authors[0] } : {}),
    ...(match.year !== undefined ? { firstPublishYear: match.year } : {}),
    openLibraryUrl: `https://openlibrary.org${match.key}`,
    ...(match.coverId !== undefined ? { coverId: match.coverId } : {}),
  };
}

async function fetchWithTimeout(url: string, timeoutMs: number, fetchImpl: typeof fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { signal: controller.signal, headers: { Accept: 'application/json' }, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupOpenLibraryComp(item: { title: string; author?: string }, options: OpenLibraryLookupOptions = {}): Promise<CompVerification> {
  const query = splitCompTitle(item);
  const suggestedTitle = item.title.trim();
  if (!query.title) return unconfirmed(query, suggestedTitle || item.title);
  const timeoutMs = options.timeoutMs ?? OPEN_LIBRARY_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchWithTimeout(buildOpenLibrarySearchUrl(query), timeoutMs, fetchImpl);
  if (!response.ok) throw new Error('Open Library lookup failed.');
  const text = await response.text();
  if (text.length > 200_000) throw new Error('Open Library lookup failed.');
  const payload = JSON.parse(text) as { docs?: unknown };
  const match = pickBestOpenLibraryMatch(payload.docs, query);
  return match ? verified(query, suggestedTitle, match) : unconfirmed(query, suggestedTitle);
}

export async function verifySuggestedComps(
  comps: { title: string; author?: string }[],
  options: OpenLibraryLookupOptions = {},
): Promise<CompVerificationBatch> {
  const settled = await Promise.all(comps.map(async item => {
    try {
      return { item: await lookupOpenLibraryComp(item, options), failed: false };
    } catch {
      const query = splitCompTitle(item);
      return { item: unconfirmed(query, item.title.trim() || item.title), failed: true };
    }
  }));
  return {
    items: settled.map(entry => entry.item),
    checkedAt: new Date().toISOString(),
    degraded: settled.some(entry => entry.failed),
  };
}

export function comparableTitlesMarkdown(
  comps: SuggestedCompTitle[],
  verifications?: CompVerification[],
) {
  const lines = ['## Comparable titles (AI-suggested)'];
  if (verifications?.length) {
    lines.push('These titles were suggested by the model. Open Library was asked only for the suggested title and author names.');
  } else {
    lines.push('These titles were suggested by the model and have not been verified against an external catalogue.');
  }
  for (const item of comps) {
    const check = findCompVerification(verifications, item.title);
    const author = item.author ? ` by ${item.author}` : '';
    let extra = '';
    if (check?.status === 'verified') {
      extra = ` Verified${check.firstPublishYear !== undefined ? ` (${check.firstPublishYear})` : ''}${check.openLibraryUrl ? ` · ${check.openLibraryUrl}` : ''}`;
    } else if (check?.status === 'unconfirmed') {
      extra = ' Unconfirmed';
    }
    lines.push(`- **${item.title}**${author} — ${item.whyItFits}${extra}`);
  }
  return lines;
}
