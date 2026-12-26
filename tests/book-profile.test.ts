import { expect, it } from 'vitest';
import { webcrypto } from 'node:crypto';
import {
  bookProfileResultSchema,
  bookProfileMarkdown,
  chapterContentHash,
  chapterDigestSchema,
  countUpdatedProfileChapters,
  hashProfileChapters,
  parseBookProfileResult,
  parseChapterDigest,
  readBookProfileRecord,
  reusableDigest,
  type BookProfileRecord,
  type BookProfileResult,
  type ChapterDigest,
} from '../src/lib/book-profile';

const chapter = { id: 'one', title: 'Opening', content: 'Maya packed the last unmarked map.', content_format: 'plain' as const };
const digest: ChapterDigest = {
  chapterId: 'one',
  title: 'Opening',
  contentHash: 'a'.repeat(64),
  narrativeBeats: ['Maya packs the last unmarked map'],
  tone: 'Quiet and watchful',
  pacing: 'Measured',
  tropesAndThemes: ['A journey with incomplete knowledge'],
  contentNotes: [],
};
const result: BookProfileResult = {
  overallToneAndPacing: 'A quiet opening that gathers speed once the city begins to vanish.',
  coreThemes: ['Memory and place'],
  keyTropes: ['A cartographer with an unfinished map'],
  contentNotes: ['Mild peril'],
  targetReaderSegments: ['Readers who enjoy atmospheric speculative fiction'],
  compTitleAngles: [
    { title: 'Piranesi', whyItFits: 'A solitary explorer learning a strange place.' },
    { title: 'The Night Circus', whyItFits: 'Atmosphere carries as much weight as plot.' },
    { title: 'Jonathan Strange & Mr Norrell', whyItFits: 'A patient, bookish fantasy voice.' },
  ],
  categoryAndKeywordIdeas: { categories: ['Fantasy / Literary'], keywords: ['cartographer', 'vanishing city'] },
  backCoverBlurbAngles: [
    { angle: 'The map', blurb: 'Maya charts a city that will not stay still.' },
    { angle: 'The cost', blurb: 'Every unmarked street asks what she is willing to remember.' },
  ],
};
const record: BookProfileRecord = {
  result,
  generatedAt: '2026-12-26T12:00:00.000Z',
  provider: 'openai',
  chapterHashes: [{ chapterId: 'one', contentHash: 'a'.repeat(64) }],
};

it('validates chapter digests and the book profile schema', () => {
  expect(chapterDigestSchema.parse(digest).tone).toBe('Quiet and watchful');
  expect(bookProfileResultSchema.parse(result).backCoverBlurbAngles).toHaveLength(2);
  expect(bookProfileResultSchema.safeParse({ ...result, compTitleAngles: result.compTitleAngles.slice(0, 2) }).success).toBe(false);
  expect(bookProfileResultSchema.safeParse({ ...result, backCoverBlurbAngles: result.backCoverBlurbAngles.slice(0, 1) }).success).toBe(false);
});

it('parses fenced JSON and rejects malformed chapter or profile output', () => {
  expect(parseChapterDigest('```json\n' + JSON.stringify(digest) + '\n```', chapter, digest.contentHash).pacing).toBe('Measured');
  expect(parseBookProfileResult('Notes:\n' + JSON.stringify(result)).coreThemes).toEqual(['Memory and place']);
  expect(() => parseChapterDigest('truncated {', chapter, digest.contentHash)).toThrow(/unreadable/);
  expect(() => parseBookProfileResult(JSON.stringify({ overallToneAndPacing: 'Quiet' }))).toThrow(/incomplete/);
});

it('reuses a cached chapter digest only when the content hash still matches', async () => {
  const original = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  try {
    const hash = await chapterContentHash(chapter);
    const cached = { ...digest, contentHash: hash };
    const checkpoint = { provider: 'openai', model: 'gpt-4.1-mini', digests: { one: cached } };
    expect(reusableDigest(checkpoint, 'one', hash, 'openai', 'gpt-4.1-mini')?.title).toBe('Opening');
    expect(reusableDigest(checkpoint, 'one', 'b'.repeat(64), 'openai', 'gpt-4.1-mini')).toBeNull();
    expect(reusableDigest(checkpoint, 'one', hash, 'gemini', 'gpt-4.1-mini')).toBeNull();
    const hashes = await hashProfileChapters([chapter, { ...chapter, id: 'two', content: 'The city redrew itself overnight.' }]);
    expect(countUpdatedProfileChapters({ ...record, chapterHashes: hashes }, hashes)).toBe(0);
    expect(countUpdatedProfileChapters({ ...record, chapterHashes: hashes }, [{ ...hashes[0], contentHash: 'c'.repeat(64) }, hashes[1]])).toBe(1);
  } finally {
    Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true });
  }
});

it('reads only complete persisted profiles and labels comparable titles as AI-suggested', () => {
  expect(readBookProfileRecord(record)?.provider).toBe('openai');
  expect(readBookProfileRecord({ ...record, chapterHashes: [] })).toBeNull();
  const markdown = bookProfileMarkdown(record, 'The Mapmaker');
  expect(markdown).toContain('Comparable titles (AI-suggested)');
  expect(markdown).toContain('Piranesi');
  expect(markdown).not.toMatch(/\$|USD|price/i);
});
