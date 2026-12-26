import { afterEach, expect, it, vi } from 'vitest';
import {
  OPEN_LIBRARY_FIELDS,
  OPEN_LIBRARY_SEARCH_URL,
  buildOpenLibrarySearchUrl,
  isOpenLibraryUrl,
  lookupOpenLibraryComp,
  normalizeCatalogText,
  pickBestOpenLibraryMatch,
  splitCompTitle,
  verifySuggestedComps,
} from '../src/lib/open-library';
import { premiseFitMarkdown, readPremiseFitRecord, type PremiseFitRecord, type PremiseFitResult } from '../src/lib/premise-fit';
import { bookProfileMarkdown, readBookProfileRecord, type BookProfileRecord, type BookProfileResult } from '../src/lib/book-profile';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const nightCircusDocs = [
  { author_name: ['Erin Morgenstern'], cover_i: 8773134, edition_count: 37, first_publish_year: 2011, key: '/works/OL16086747W', title: 'The Night Circus' },
  { author_name: ['Ben Gazzara'], edition_count: 1, first_publish_year: 1958, key: '/works/OL16494520W', title: 'The night circus' },
  { author_name: ['Erin Morgenstern'], cover_i: 15566604, edition_count: 1, first_publish_year: 2011, key: '/works/OL46939263W', title: 'The Night Circus ' },
  { author_name: ['Erin Morgenstern'], cover_i: 8773134, edition_count: 37, first_publish_year: 2011, key: '/works/OL16086747W', title: 'The Night Circus' },
];

it('normalizes case, whitespace and trailing spaces when picking the best Open Library match', () => {
  expect(normalizeCatalogText('  The   Night Circus ')).toBe('the night circus');
  const match = pickBestOpenLibraryMatch(nightCircusDocs, { title: 'the night circus' });
  expect(match?.key).toBe('/works/OL16086747W');
  expect(match?.title).toBe('The Night Circus');
  expect(match?.authors[0]).toBe('Erin Morgenstern');
  expect(pickBestOpenLibraryMatch(nightCircusDocs, { title: 'The Night Circus', author: 'Erin Morgenstern' })?.key).toBe('/works/OL16086747W');
});

it('builds a zero-key search URL with only title, author and the requested fields', () => {
  const url = buildOpenLibrarySearchUrl({ title: 'Piranesi', author: 'Susanna Clarke' });
  expect(url.startsWith(`${OPEN_LIBRARY_SEARCH_URL}?`)).toBe(true);
  const params = new URL(url).searchParams;
  expect(params.get('title')).toBe('Piranesi');
  expect(params.get('author')).toBe('Susanna Clarke');
  expect(params.get('fields')).toBe(OPEN_LIBRARY_FIELDS);
  expect(params.get('limit')).toBe('3');
  expect(url).not.toMatch(/synopsis|manuscript|premise/i);
  expect(splitCompTitle({ title: 'Piranesi by Susanna Clarke' })).toEqual({ title: 'Piranesi', author: 'Susanna Clarke' });
});

it('marks a missing catalogue match as unconfirmed instead of dropping the suggestion', async () => {
  const fetchImpl = vi.fn().mockResolvedValue({
    ok: true,
    text: async () => JSON.stringify({ docs: [{ key: '/works/OL1W', title: 'A Different Book', author_name: ['Someone Else'] }] }),
  });
  const result = await lookupOpenLibraryComp({ title: 'An Invented Comp', author: 'Nobody' }, { fetchImpl: fetchImpl as unknown as typeof fetch });
  expect(result).toMatchObject({ suggestedTitle: 'An Invented Comp', status: 'unconfirmed' });
  expect(result.openLibraryUrl).toBeUndefined();
});

it('attaches verified metadata from a matching Open Library work', async () => {
  const fetchImpl = vi.fn().mockResolvedValue({
    ok: true,
    text: async () => JSON.stringify({
      docs: [{ key: '/works/OL20893680W', title: 'Piranesi', author_name: ['Susanna Clarke'], first_publish_year: 2020, cover_i: 10226290, edition_count: 23 }],
    }),
  });
  const result = await lookupOpenLibraryComp({ title: 'Piranesi', author: 'Susanna Clarke' }, { fetchImpl: fetchImpl as unknown as typeof fetch });
  expect(result).toMatchObject({
    status: 'verified',
    matchedTitle: 'Piranesi',
    matchedAuthor: 'Susanna Clarke',
    firstPublishYear: 2020,
    openLibraryUrl: 'https://openlibrary.org/works/OL20893680W',
    coverId: 10226290,
  });
  expect(String(fetchImpl.mock.calls[0][0])).toContain('title=Piranesi');
  expect(String(fetchImpl.mock.calls[0][0])).toContain('author=Susanna+Clarke');
  expect(fetchImpl.mock.calls[0][1]).toMatchObject({ credentials: 'omit', redirect: 'error' });
});
it('rejects lookalike Open Library URLs and catalogue keys that are not work or book paths', () => {
  expect(isOpenLibraryUrl('https://openlibrary.org/works/OL20893680W')).toBe(true);
  expect(isOpenLibraryUrl('https://openlibrary.org.evil.invalid/works/OL1W')).toBe(false);
  expect(isOpenLibraryUrl('javascript:alert(1)')).toBe(false);
  expect(pickBestOpenLibraryMatch([{ key: '//evil.invalid/works/OL1W', title: 'Piranesi' }], { title: 'Piranesi' })).toBeNull();
});

it('keeps suggestions visible when Open Library fails or times out', async () => {
  const network = vi.fn().mockRejectedValue(new Error('network down'));
  const failed = await verifySuggestedComps([{ title: 'Piranesi' }, { title: 'The Night Circus' }], { fetchImpl: network as unknown as typeof fetch });
  expect(failed.degraded).toBe(true);
  expect(failed.items.map(item => item.status)).toEqual(['unconfirmed', 'unconfirmed']);
  expect(failed.items.map(item => item.suggestedTitle)).toEqual(['Piranesi', 'The Night Circus']);

  const hanging = vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
  }));
  const timedOut = await lookupOpenLibraryComp({ title: 'Piranesi' }, { timeoutMs: 20, fetchImpl: hanging as unknown as typeof fetch }).catch(() => null);
  expect(timedOut).toBeNull();
  const batch = await verifySuggestedComps([{ title: 'Piranesi' }], { timeoutMs: 20, fetchImpl: hanging as unknown as typeof fetch });
  expect(batch.degraded).toBe(true);
  expect(batch.items[0]).toMatchObject({ suggestedTitle: 'Piranesi', status: 'unconfirmed' });
});

const premiseResult: PremiseFitResult = {
  targetReaderSegments: ['Readers who enjoy quiet speculative fiction'],
  primaryGenre: 'Fantasy',
  secondaryGenres: ['Literary fiction'],
  expectedTropes: ['A found family under pressure'],
  toneAndPacingCues: ['Measured opening, then a quicker middle'],
  readerPromises: ['A complete emotional arc'],
  positioningHooks: ['A cartographer mapping a disappearing city'],
  compTitleAngles: [
    { title: 'Piranesi', whyItFits: 'A solitary explorer learning the rules of a strange place.' },
    { title: 'The Night Circus', whyItFits: 'Atmosphere and wonder carry as much weight as plot.' },
    { title: 'Jonathan Strange & Mr Norrell', whyItFits: 'A patient, bookish fantasy with a precise voice.' },
  ],
};

it('persists verified comp metadata on premise-fit and book-profile records and includes it in Markdown', () => {
  const verifications = [
    { suggestedTitle: 'Piranesi', status: 'verified' as const, matchedTitle: 'Piranesi', matchedAuthor: 'Susanna Clarke', firstPublishYear: 2020, openLibraryUrl: 'https://openlibrary.org/works/OL20893680W' },
    { suggestedTitle: 'The Night Circus', status: 'unconfirmed' as const },
    { suggestedTitle: 'Jonathan Strange & Mr Norrell', status: 'verified' as const, matchedTitle: 'Jonathan Strange & Mr Norrell', firstPublishYear: 2004, openLibraryUrl: 'https://openlibrary.org/works/OL5735363W' },
  ];
  const premise: PremiseFitRecord = {
    result: premiseResult,
    generatedAt: '2026-12-26T12:00:00.000Z',
    provider: 'openai',
    inputHash: 'a'.repeat(64),
    compVerifications: verifications,
    compsCheckedAt: '2026-12-26T12:05:00.000Z',
  };
  expect(readPremiseFitRecord(premise)?.compVerifications).toHaveLength(3);
  const premiseMarkdown = premiseFitMarkdown(premise, { title: 'The Mapmaker', genre: 'fantasy', synopsis: 'Premise' });
  expect(premiseMarkdown).toContain('Verified (2020) · https://openlibrary.org/works/OL20893680W');
  expect(premiseMarkdown).toContain('Unconfirmed');
  expect(premiseMarkdown).toContain('Open Library was asked only for the suggested title and author names.');

  const profileResult: BookProfileResult = {
    overallToneAndPacing: 'Quiet.',
    coreThemes: ['Memory and place'],
    keyTropes: ['A cartographer with an unfinished map'],
    contentNotes: [],
    targetReaderSegments: ['Readers who enjoy atmospheric speculative fiction'],
    compTitleAngles: premiseResult.compTitleAngles,
    categoryAndKeywordIdeas: { categories: ['Fantasy / Literary'], keywords: ['cartographer'] },
    backCoverBlurbAngles: [
      { angle: 'The map', blurb: 'Maya charts a city that will not stay still.' },
      { angle: 'The cost', blurb: 'Every unmarked street asks what she is willing to remember.' },
    ],
  };
  const profile: BookProfileRecord = {
    result: profileResult,
    generatedAt: '2026-12-26T12:00:00.000Z',
    provider: 'openai',
    chapterHashes: [{ chapterId: 'one', contentHash: 'a'.repeat(64) }],
    compVerifications: verifications,
    compsCheckedAt: '2026-12-26T12:05:00.000Z',
  };
  expect(readBookProfileRecord(profile)?.compVerifications?.[1].status).toBe('unconfirmed');
  expect(bookProfileMarkdown(profile, 'The Mapmaker')).toContain('https://openlibrary.org/works/OL5735363W');
});
