// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { webcrypto } from 'node:crypto';
import { BookProfileCard } from '../src/components/book/BookProfileCard';
import { ExportFormatter } from '../src/pages/book/steps/ExportFormatter';
import { chapterContentHash, type BookProfileResult, type ChapterDigest } from '../src/lib/book-profile';
import { useBookStore, type Book } from '../src/store/useBookStore';
import { useIntegrationStore } from '../src/store/useIntegrationStore';

const mocks = vi.hoisted(() => ({ ai: vi.fn(), order: vi.fn(), key: 'test-key' as string }));
vi.mock('../src/lib/ai-provider', () => ({ MultiProviderAI: { generate: mocks.ai } }));
vi.mock('../src/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ order: mocks.order }) }) }) } }));
vi.mock('../src/store/useIntegrationStore', async original => ({
  ...await original<typeof import('../src/store/useIntegrationStore')>(),
  readCredential: () => mocks.key,
}));
vi.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ profile: { tier: 'free' } }) }));
vi.mock('../src/store/useToastStore', () => ({ useToastStore: () => ({ addToast: vi.fn() }) }));

const chapters = [
  { id: 'one', title: 'Opening', content: 'Maya packed the last unmarked map.', content_format: 'plain', deleted_at: null, order_index: 0 },
  { id: 'two', title: 'Later', content: 'The city redrew itself overnight.', content_format: 'plain', deleted_at: null, order_index: 1 },
];
const digest = (chapter: typeof chapters[number], hash: string): ChapterDigest => ({
  chapterId: chapter.id,
  title: chapter.title,
  contentHash: hash,
  narrativeBeats: [`${chapter.title} moves the journey forward`],
  tone: 'Quiet and watchful',
  pacing: 'Measured',
  tropesAndThemes: ['A journey with incomplete knowledge'],
  contentNotes: [],
});
const digestReply = (chapter: typeof chapters[number]) => ({
  text: JSON.stringify({
    narrativeBeats: [`${chapter.title} moves the journey forward`],
    tone: 'Quiet and watchful',
    pacing: 'Measured',
    tropesAndThemes: ['A journey with incomplete knowledge'],
    contentNotes: [],
  }),
  providerUsed: 'openai',
  fallbackUsed: false,
});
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
const profileReply = { text: JSON.stringify(result), providerUsed: 'openai', fallbackUsed: false };
const book: Book = {
  id: 'book-1',
  user_id: 'owner',
  title: 'The Mapmaker',
  metadata: { author: 'A. Writer', genre: 'fantasy', synopsis: 'A cartographer charts a city that keeps vanishing.' },
  status: 'formatting',
  tier_created: 'free',
  created_at: '',
  updated_at: '',
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.key = 'test-key';
  vi.stubGlobal('crypto', webcrypto);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
  useIntegrationStore.setState({ owner: 'owner', provider: 'openai', credentialsLoading: false });
  mocks.order.mockResolvedValue({ data: chapters, error: null });
  useBookStore.setState({
    books: [book],
    updateBook: vi.fn(async (_id, changes) => {
      useBookStore.setState(state => ({
        books: state.books.map(item => item.id === book.id ? { ...item, ...changes, metadata: changes.metadata || item.metadata } : item),
      }));
    }),
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function openCard() {
  render(<MemoryRouter><BookProfileCard book={book} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Book Profile & Launch Kit' }));
}

it('stays collapsed by default and can be dismissed after opening', async () => {
  render(<MemoryRouter><BookProfileCard book={book} /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Book Profile & Launch Kit' }).getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'Book Profile & Launch Kit' }));
  expect(await screen.findByText(/Optional two-pass notes/)).toBeTruthy();
  fireEvent.click(screen.getByText('Collapse'));
  expect(screen.queryByText(/Optional two-pass notes/)).toBeNull();
});

it('shows a gentle BYOK prompt when no key is configured', async () => {
  mocks.key = '';
  openCard();
  expect(await screen.findByText(/Add a BYOK key/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'AI Providers' }).getAttribute('href')).toBe('/ai-providers');
  expect(screen.queryByText('Build book profile')).toBeNull();
});

it('shows an empty state when no saved chapters have text', async () => {
  mocks.order.mockResolvedValue({ data: [{ ...chapters[0], content: '   ' }], error: null });
  openCard();
  expect(await screen.findByText(/Save at least one chapter with text/)).toBeTruthy();
  expect(screen.queryByText('Build book profile')).toBeNull();
});

it('shows consent, token estimate and cached versus pending chapter counts', async () => {
  openCard();
  expect(await screen.findByText(/saved chapter text passes through PubléStudio's \/api\/ai relay/)).toBeTruthy();
  expect(screen.getByText(/tokens/)).toBeTruthy();
  expect(screen.getByText(/2 chapters need processing; 0 already cached/)).toBeTruthy();
  expect(screen.queryByText(/\$|USD/)).toBeNull();
  const button = screen.getByText('Build book profile').closest('button') as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/Send saved chapter text/));
  expect(button.disabled).toBe(false);
  expect(mocks.ai).not.toHaveBeenCalled();
});

it('shows progress, then a success card, and persists without Gemini fallback', async () => {
  let finish!: (value: ReturnType<typeof digestReply>) => void;
  mocks.ai.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(digestReply(chapters[1])).mockResolvedValueOnce(profileReply);
  openCard();
  fireEvent.click(await screen.findByLabelText(/Send saved chapter text/));
  fireEvent.click(screen.getByText('Build book profile'));
  await screen.findByText(/Reading chapter 1 of 2/);
  expect(screen.getByLabelText('Book profile progress')).toBeTruthy();
  finish(digestReply(chapters[0]));
  await screen.findByText('Book profile');
  expect(screen.getByText('Piranesi')).toBeTruthy();
  expect(screen.getByText(/AI-suggested/)).toBeTruthy();
  expect(mocks.ai.mock.calls.every(call => call[1].allowFallback === false)).toBe(true);
  await waitFor(() => expect(useBookStore.getState().updateBook).toHaveBeenCalledWith('book-1', expect.objectContaining({
    metadata: expect.objectContaining({
      bookProfile: expect.objectContaining({ provider: 'openai', result: expect.objectContaining({ overallToneAndPacing: result.overallToneAndPacing }) }),
    }),
  })));
  fireEvent.click(screen.getByText('Copy as Markdown'));
  await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('Comparable titles (AI-suggested)')));
  fireEvent.click(screen.getByText('Dismiss'));
  expect(screen.queryByText('Book profile')).toBeNull();
});

it('pauses after the current chapter and keeps the completed digest for resume', async () => {
  let finish!: (value: ReturnType<typeof digestReply>) => void;
  mocks.ai.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  openCard();
  fireEvent.click(await screen.findByLabelText(/Send saved chapter text/));
  fireEvent.click(screen.getByText('Build book profile'));
  await waitFor(() => expect(mocks.ai).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByText('Pause'));
  finish(digestReply(chapters[0]));
  await screen.findByText(/Profile paused/);
  expect(mocks.ai).toHaveBeenCalledTimes(1);
  expect(Object.keys(JSON.parse(localStorage.getItem('puble:book-profile:owner:book-1')!).digests)).toHaveLength(1);
});

it('resumes after a failed chapter without reprocessing the cached digest', async () => {
  mocks.ai
    .mockResolvedValueOnce(digestReply(chapters[0]))
    .mockRejectedValueOnce(new Error('Quota reached'))
    .mockResolvedValueOnce(digestReply(chapters[1]))
    .mockResolvedValueOnce(profileReply);
  openCard();
  fireEvent.click(await screen.findByLabelText(/Send saved chapter text/));
  fireEvent.click(screen.getByText('Build book profile'));
  await screen.findByText('Quota reached');
  expect(Object.keys(JSON.parse(localStorage.getItem('puble:book-profile:owner:book-1')!).digests)).toHaveLength(1);
  fireEvent.click(screen.getByText('Retry'));
  await screen.findByText('Book profile');
  expect(mocks.ai).toHaveBeenCalledTimes(4);
  expect(mocks.ai.mock.calls[2][0]).toContain('Later');
});

it('reprocesses only chapters whose content hash changed', async () => {
  const firstHash = await chapterContentHash(chapters[0]);
  const secondHash = await chapterContentHash(chapters[1]);
  localStorage.setItem('puble:book-profile:owner:book-1', JSON.stringify({
    provider: 'openai',
    model: 'gpt-4.1-mini',
    digests: { one: digest(chapters[0], firstHash), two: digest(chapters[1], secondHash) },
  }));
  useIntegrationStore.setState({ providers: { ...useIntegrationStore.getState().providers, openai: { model: 'gpt-4.1-mini' } } });
  mocks.order.mockResolvedValue({ data: [chapters[0], { ...chapters[1], content: 'The city stayed still.' }], error: null });
  mocks.ai.mockResolvedValueOnce(digestReply({ ...chapters[1], content: 'The city stayed still.' })).mockResolvedValueOnce(profileReply);
  openCard();
  expect(await screen.findByText(/1 chapter needs processing; 1 already cached/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/Send saved chapter text/));
  fireEvent.click(screen.getByText('Resume / retry profile'));
  await screen.findByText('Book profile');
  expect(mocks.ai).toHaveBeenCalledTimes(2);
  expect(mocks.ai.mock.calls[0][0]).toContain('The city stayed still.');
});

it('shows a stale badge when a saved chapter changes after the profile', async () => {
  const hashes = [
    { chapterId: 'one', contentHash: await chapterContentHash(chapters[0]) },
    { chapterId: 'two', contentHash: await chapterContentHash(chapters[1]) },
  ];
  const saved = { ...book, metadata: { ...book.metadata, bookProfile: { result, generatedAt: '2026-12-26T12:00:00.000Z', provider: 'openai', chapterHashes: hashes } } };
  mocks.order.mockResolvedValue({ data: [chapters[0], { ...chapters[1], content: 'A revised later chapter.' }], error: null });
  render(<MemoryRouter><BookProfileCard book={saved} /></MemoryRouter>);
  await waitFor(() => expect(screen.getAllByText('1 chapter updated since last profile').length).toBeGreaterThan(0));
});

it('places the optional profile card below the export download controls', () => {
  render(<MemoryRouter><ExportFormatter book={book} onPrev={vi.fn()} /></MemoryRouter>);
  const download = screen.getByText('Download DOCX');
  const card = screen.getByRole('button', { name: 'Book Profile & Launch Kit' });
  expect(download.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(card.getAttribute('aria-expanded')).toBe('false');
});
