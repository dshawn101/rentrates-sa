// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { webcrypto } from 'node:crypto';
import { PremiseFitCard } from '../src/components/book/PremiseFitCard';
import { BookProfileCard } from '../src/components/book/BookProfileCard';
import { premiseFitInputHash, type PremiseFitResult } from '../src/lib/premise-fit';
import { chapterContentHash, type BookProfileResult } from '../src/lib/book-profile';
import { useBookStore, type Book } from '../src/store/useBookStore';
import { useIntegrationStore } from '../src/store/useIntegrationStore';

const mocks = vi.hoisted(() => ({ ai: vi.fn(), order: vi.fn(), key: 'test-key' as string }));
vi.mock('../src/lib/ai-provider', () => ({ MultiProviderAI: { generate: mocks.ai } }));
vi.mock('../src/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ order: mocks.order }) }) }) } }));
vi.mock('../src/store/useIntegrationStore', async original => ({
  ...await original<typeof import('../src/store/useIntegrationStore')>(),
  readCredential: () => mocks.key,
}));
vi.mock('../src/store/useToastStore', () => ({ useToastStore: () => ({ addToast: vi.fn() }) }));

const premiseResult: PremiseFitResult = {
  targetReaderSegments: ['Readers who enjoy quiet speculative fiction'],
  primaryGenre: 'Fantasy',
  secondaryGenres: ['Literary fiction'],
  expectedTropes: ['A found family under pressure'],
  toneAndPacingCues: ['Measured opening, then a quicker middle'],
  readerPromises: ['A complete emotional arc'],
  positioningHooks: ['A cartographer mapping a disappearing city'],
  compTitleAngles: [
    { title: 'Piranesi', author: 'Susanna Clarke', whyItFits: 'A solitary explorer learning the rules of a strange place.' },
    { title: 'The Night Circus', author: 'Erin Morgenstern', whyItFits: 'Atmosphere and wonder carry as much weight as plot.' },
    { title: 'An Invented Comp', whyItFits: 'A made-up angle for an unmatched title.' },
  ],
};

const profileResult: BookProfileResult = {
  overallToneAndPacing: 'A quiet opening that gathers speed once the city begins to vanish.',
  coreThemes: ['Memory and place'],
  keyTropes: ['A cartographer with an unfinished map'],
  contentNotes: ['Mild peril'],
  targetReaderSegments: ['Readers who enjoy atmospheric speculative fiction'],
  compTitleAngles: premiseResult.compTitleAngles,
  categoryAndKeywordIdeas: { categories: ['Fantasy / Literary'], keywords: ['cartographer', 'vanishing city'] },
  backCoverBlurbAngles: [
    { angle: 'The map', blurb: 'Maya charts a city that will not stay still.' },
    { angle: 'The cost', blurb: 'Every unmarked street asks what she is willing to remember.' },
  ],
};

const chapters = [
  { id: 'one', title: 'Opening', content: 'Maya packed the last unmarked map.', content_format: 'plain', deleted_at: null, order_index: 0 },
];

const book: Book = {
  id: 'book-1',
  user_id: 'owner',
  title: 'The Mapmaker',
  metadata: { author: 'A. Writer', genre: 'fantasy', synopsis: 'A cartographer charts a city that keeps vanishing.' },
  status: 'draft',
  tier_created: 'free',
  created_at: '',
  updated_at: '',
};

function jsonResponse(docs: unknown) {
  return { ok: true, text: async () => JSON.stringify({ docs }), json: async () => ({ docs }) };
}

function stubOpenLibrary(handler?: (url: string) => unknown) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (handler) return handler(url);
    if (url.includes('title=Piranesi')) {
      return jsonResponse([{ key: '/works/OL20893680W', title: 'Piranesi', author_name: ['Susanna Clarke'], first_publish_year: 2020, cover_i: 10226290, edition_count: 23 }]);
    }
    if (url.includes('title=The+Night+Circus') || url.includes('title=The%20Night%20Circus')) {
      return jsonResponse([{ key: '/works/OL16086747W', title: 'The Night Circus ', author_name: ['Erin Morgenstern'], first_publish_year: 2011, edition_count: 37 }]);
    }
    return jsonResponse([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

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

it('keeps Open Library verification off by default and never sends premise text', async () => {
  const fetchMock = stubOpenLibrary();
  mocks.ai.mockResolvedValueOnce({ text: JSON.stringify(premiseResult), providerUsed: 'openai', fallbackUsed: false });
  render(
    <MemoryRouter>
      <PremiseFitCard book={book} title={book.title} genre="fantasy" synopsis={book.metadata.synopsis as string} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  const toggle = screen.getByLabelText(/Verify suggested comp titles via Open Library/) as HTMLInputElement;
  expect(toggle.checked).toBe(false);
  expect(screen.getByText(/Only suggested comp title and author names are sent to Open Library — never any premise or manuscript text/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/Send the book title, genre, and premise\/synopsis/));
  fireEvent.click(screen.getByText('Check reader fit'));
  await screen.findByText('Reader-fit notes');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(screen.queryByText('Verify comps')).toBeNull();
  expect(screen.queryByText('Verified')).toBeNull();
});

it('verifies comps after an opted-in reader-fit run without sending the premise', async () => {
  const fetchMock = stubOpenLibrary();
  mocks.ai.mockResolvedValueOnce({ text: JSON.stringify(premiseResult), providerUsed: 'openai', fallbackUsed: false });
  render(
    <MemoryRouter>
      <PremiseFitCard book={book} title={book.title} genre="fantasy" synopsis={book.metadata.synopsis as string} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  fireEvent.click(screen.getByLabelText(/Verify suggested comp titles via Open Library/));
  fireEvent.click(screen.getByLabelText(/Send the book title, genre, and premise\/synopsis/));
  fireEvent.click(screen.getByText('Check reader fit'));
  await screen.findAllByText('Verified');
  expect(mocks.ai).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls.every(call => String(call[0]).startsWith('https://openlibrary.org/search.json'))).toBe(true);
  expect(fetchMock.mock.calls.some(call => String(call[0]).includes('cartographer'))).toBe(false);
});

it('verifies already-generated premise comps without re-running the BYOK call', async () => {
  const fetchMock = stubOpenLibrary();
  const hash = await premiseFitInputHash({ title: book.title, genre: 'fantasy', synopsis: book.metadata.synopsis });
  const saved = { ...book, metadata: { ...book.metadata, premiseFit: { result: premiseResult, generatedAt: '2026-12-26T12:00:00.000Z', provider: 'openai', inputHash: hash } } };
  render(
    <MemoryRouter>
      <PremiseFitCard book={saved} title={saved.title} genre="fantasy" synopsis={saved.metadata.synopsis} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  await screen.findByText('Reader-fit notes');
  fireEvent.click(screen.getByLabelText(/Verify suggested comp titles via Open Library/));
  fireEvent.click(screen.getByText('Verify comps'));
  await screen.findAllByText('Verified');
  expect(screen.getByText('Unconfirmed')).toBeTruthy();
  expect(screen.getByText('2020')).toBeTruthy();
  expect(screen.getAllByRole('link', { name: 'Open Library' })[0].getAttribute('href')).toBe('https://openlibrary.org/works/OL20893680W');
  expect(mocks.ai).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.every(call => String(call[0]).startsWith('https://openlibrary.org/search.json'))).toBe(true);
  expect(fetchMock.mock.calls.some(call => String(call[0]).includes('cartographer'))).toBe(false);
  expect(fetchMock.mock.calls.some(call => String(call[0]).includes('author=Susanna'))).toBe(true);
  await waitFor(() => expect(useBookStore.getState().updateBook).toHaveBeenCalledWith('book-1', expect.objectContaining({
    metadata: expect.objectContaining({
      premiseFit: expect.objectContaining({
        compVerifications: expect.arrayContaining([
          expect.objectContaining({ suggestedTitle: 'Piranesi', status: 'verified' }),
          expect.objectContaining({ suggestedTitle: 'An Invented Comp', status: 'unconfirmed' }),
        ]),
      }),
    }),
  })));
  fireEvent.click(screen.getByText('Copy as Markdown'));
  await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('Verified (2020) · https://openlibrary.org/works/OL20893680W')));
});

it('keeps the BYOK premise result visible when Open Library fails', async () => {
  stubOpenLibrary(() => { throw new Error('network down'); });
  const hash = await premiseFitInputHash({ title: book.title, genre: 'fantasy', synopsis: book.metadata.synopsis });
  const saved = { ...book, metadata: { ...book.metadata, premiseFit: { result: premiseResult, generatedAt: '2026-12-26T12:00:00.000Z', provider: 'openai', inputHash: hash } } };
  render(
    <MemoryRouter>
      <PremiseFitCard book={saved} title={saved.title} genre="fantasy" synopsis={saved.metadata.synopsis} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  await screen.findByText('Piranesi');
  fireEvent.click(screen.getByLabelText(/Verify suggested comp titles via Open Library/));
  fireEvent.click(screen.getByText('Verify comps'));
  expect(await screen.findByText(/Open Library could not be reached just now/)).toBeTruthy();
  expect(screen.getByText('Reader-fit notes')).toBeTruthy();
  expect(screen.getByText('Piranesi')).toBeTruthy();
  expect(screen.getAllByText('Unconfirmed').length).toBeGreaterThan(0);
});

it('shows verified and unconfirmed badges on a saved book profile and can verify without regenerating', async () => {
  const fetchMock = stubOpenLibrary();
  const hash = await chapterContentHash(chapters[0]);
  const saved = {
    ...book,
    metadata: {
      ...book.metadata,
      bookProfile: {
        result: profileResult,
        generatedAt: '2026-12-26T12:00:00.000Z',
        provider: 'openai',
        chapterHashes: [{ chapterId: 'one', contentHash: hash }],
      },
    },
  };
  render(<MemoryRouter><BookProfileCard book={saved} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Book Profile & Launch Kit' }));
  await screen.findByText('Book profile');
  const toggle = screen.getByLabelText(/Verify suggested comp titles via Open Library/) as HTMLInputElement;
  expect(toggle.checked).toBe(false);
  expect(screen.getByText(/never any premise or manuscript text/)).toBeTruthy();
  fireEvent.click(toggle);
  fireEvent.click(screen.getByText('Verify comps'));
  await screen.findAllByText('Verified');
  expect(screen.getByText('Unconfirmed')).toBeTruthy();
  expect(mocks.ai).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.some(call => String(call[0]).includes('Maya packed'))).toBe(false);
  await waitFor(() => expect(useBookStore.getState().updateBook).toHaveBeenCalledWith('book-1', expect.objectContaining({
    metadata: expect.objectContaining({
      bookProfile: expect.objectContaining({
        compVerifications: expect.arrayContaining([
          expect.objectContaining({ suggestedTitle: 'Piranesi', status: 'verified', openLibraryUrl: 'https://openlibrary.org/works/OL20893680W' }),
        ]),
      }),
    }),
  })));
});

it('renders persisted verified badges after a refresh without contacting Open Library', async () => {
  const fetchMock = stubOpenLibrary();
  const hash = await premiseFitInputHash({ title: book.title, genre: 'fantasy', synopsis: book.metadata.synopsis });
  const saved = {
    ...book,
    metadata: {
      ...book.metadata,
      premiseFit: {
        result: premiseResult,
        generatedAt: '2026-12-26T12:00:00.000Z',
        provider: 'openai',
        inputHash: hash,
        compsCheckedAt: '2026-12-26T12:05:00.000Z',
        compVerifications: [
          { suggestedTitle: 'Piranesi', status: 'verified', matchedTitle: 'Piranesi', firstPublishYear: 2020, openLibraryUrl: 'https://openlibrary.org/works/OL20893680W' },
          { suggestedTitle: 'The Night Circus', status: 'verified', matchedTitle: 'The Night Circus', firstPublishYear: 2011, openLibraryUrl: 'https://openlibrary.org/works/OL16086747W' },
          { suggestedTitle: 'An Invented Comp', status: 'unconfirmed' },
        ],
      },
    },
  };
  render(
    <MemoryRouter>
      <PremiseFitCard book={saved} title={saved.title} genre="fantasy" synopsis={saved.metadata.synopsis} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  await screen.findAllByText('Verified');
  expect(screen.getByText('Unconfirmed')).toBeTruthy();
  expect(screen.getByText('2020')).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();
});
