import { expect, it } from 'vitest';
import { webcrypto } from 'node:crypto';
import {
  buildPremiseFitPrompt,
  estimatePremiseFitInputTokens,
  isPremiseFitStale,
  parsePremiseFitResult,
  premiseFitInputHash,
  premiseFitMarkdown,
  premiseFitResultSchema,
  readPremiseFitRecord,
  type PremiseFitRecord,
  type PremiseFitResult,
} from '../src/lib/premise-fit';

const result: PremiseFitResult = {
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

const record: PremiseFitRecord = {
  result,
  generatedAt: '2026-12-26T12:00:00.000Z',
  provider: 'openai',
  inputHash: 'a'.repeat(64),
};

it('accepts a complete reader-fit result and rejects incomplete comparable titles', () => {
  expect(premiseFitResultSchema.parse(result).compTitleAngles).toHaveLength(3);
  expect(premiseFitResultSchema.safeParse({ ...result, compTitleAngles: result.compTitleAngles.slice(0, 2) }).success).toBe(false);
  expect(premiseFitResultSchema.safeParse({ ...result, targetReaderSegments: [] }).success).toBe(false);
});

it('parses fenced JSON and rejects malformed or incomplete provider output', () => {
  expect(parsePremiseFitResult('```json\n' + JSON.stringify(result) + '\n```').primaryGenre).toBe('Fantasy');
  expect(parsePremiseFitResult('Here are the notes:\n' + JSON.stringify(result)).positioningHooks).toHaveLength(1);
  expect(() => parsePremiseFitResult('truncated {')).toThrow(/unreadable/);
  expect(() => parsePremiseFitResult(JSON.stringify({ primaryGenre: 'Fantasy' }))).toThrow(/incomplete/);
});

it('detects staleness when title, genre or premise changes', async () => {
  const original = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  try {
    const input = { title: 'The Mapmaker', genre: 'fantasy', synopsis: 'A cartographer charts a city that keeps vanishing.' };
    const hash = await premiseFitInputHash(input);
    const saved = { ...record, inputHash: hash };
    expect(await isPremiseFitStale(saved, input)).toBe(false);
    expect(await isPremiseFitStale(saved, { ...input, synopsis: 'A different premise.' })).toBe(true);
    expect(await isPremiseFitStale(saved, { ...input, title: 'New title' })).toBe(true);
    expect(await isPremiseFitStale(saved, { ...input, genre: 'romance' })).toBe(true);
  } finally {
    Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true });
  }
});

it('estimates input tokens without inventing a price and labels comparable titles as AI-suggested', () => {
  const prompt = buildPremiseFitPrompt({ title: 'The Mapmaker', genre: 'fantasy', synopsis: 'A cartographer charts a city that keeps vanishing.' });
  expect(estimatePremiseFitInputTokens(prompt)).toBe(Math.ceil(prompt.length / 3) + 100);
  expect(prompt).toContain('not a market verdict');
  const markdown = premiseFitMarkdown(record, { title: 'The Mapmaker', genre: 'fantasy', synopsis: 'Premise' });
  expect(markdown).toContain('Comparable titles (AI-suggested)');
  expect(markdown).toContain('Piranesi');
  expect(markdown).not.toMatch(/\$|USD|price/i);
});

it('reads only complete persisted records', () => {
  expect(readPremiseFitRecord(record)?.provider).toBe('openai');
  expect(readPremiseFitRecord({ ...record, inputHash: 'nope' })).toBeNull();
  expect(readPremiseFitRecord({ result })).toBeNull();
});
