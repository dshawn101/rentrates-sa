// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { webcrypto } from 'node:crypto';
import { PremiseFitCard } from '../src/components/book/PremiseFitCard';
import { BookSetup } from '../src/pages/book/steps/BookSetup';
import { premiseFitInputHash, type PremiseFitResult } from '../src/lib/premise-fit';
import { useBookStore, type Book } from '../src/store/useBookStore';
import { useIntegrationStore } from '../src/store/useIntegrationStore';

const mocks = vi.hoisted(() => ({ ai: vi.fn(), key: 'test-key' as string }));
vi.mock('../src/lib/ai-provider', () => ({ MultiProviderAI: { generate: mocks.ai } }));
vi.mock('../src/store/useIntegrationStore', async original => ({
  ...await original<typeof import('../src/store/useIntegrationStore')>(),
  readCredential: () => mocks.key,
}));
vi.mock('../src/store/useToastStore', () => ({ useToastStore: () => ({ addToast: vi.fn() }) }));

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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.key = 'test-key';
  vi.stubGlobal('crypto', webcrypto);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
  useIntegrationStore.setState({ owner: 'owner', provider: 'openai', credentialsLoading: false });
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

function openCard(synopsis = book.metadata.synopsis as string) {
  render(
    <MemoryRouter>
      <PremiseFitCard book={book} title={book.title} genre="fantasy" synopsis={synopsis} />
    </MemoryRouter>,
  );
}

it('stays collapsed by default and can be dismissed after opening', () => {
  openCard();
  expect(screen.getByRole('button', { name: 'Premise & Reader Fit' }).getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText(/optional, calm notes/i)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  expect(screen.getByText(/optional, calm notes/i)).toBeTruthy();
  fireEvent.click(screen.getByText('Collapse'));
  expect(screen.queryByText(/optional, calm notes/i)).toBeNull();
});

it('shows a gentle BYOK prompt when no key is configured', () => {
  mocks.key = '';
  openCard();
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  expect(screen.getByText(/Add a BYOK key/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'AI Providers' }).getAttribute('href')).toBe('/ai-providers');
  expect(screen.queryByText('Check reader fit')).toBeNull();
});

it('shows an empty state when no premise has been entered', () => {
  openCard('   ');
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  expect(screen.getByText(/Add a synopsis or core premise above/)).toBeTruthy();
  expect(screen.queryByText('Check reader fit')).toBeNull();
});

it('shows consent, a token estimate and a ready action before any request', () => {
  openCard();
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  expect(screen.getByText(/pass through PubléStudio's \/api\/ai relay/)).toBeTruthy();
  expect(screen.getByText(/tokens/)).toBeTruthy();
  expect(screen.queryByText(/\$|USD/)).toBeNull();
  const button = screen.getByText('Check reader fit').closest('button') as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/Send the book title, genre, and premise\/synopsis/));
  expect(button.disabled).toBe(false);
  expect(mocks.ai).not.toHaveBeenCalled();
});

it('shows loading, then a success card, and persists without Gemini fallback', async () => {
  let finish!: (value: { text: string; providerUsed: string; fallbackUsed: boolean }) => void;
  mocks.ai.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  openCard();
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  fireEvent.click(screen.getByLabelText(/Send the book title, genre, and premise\/synopsis/));
  fireEvent.click(screen.getByText('Check reader fit'));
  await screen.findByText('Reading the premise and preparing reader-fit notes…');
  finish({ text: JSON.stringify(result), providerUsed: 'openai', fallbackUsed: false });
  await screen.findByText('Reader-fit notes');
  expect(screen.getByText('Piranesi')).toBeTruthy();
  expect(screen.getByText(/AI-suggested/)).toBeTruthy();
  expect(mocks.ai).toHaveBeenCalledWith(expect.stringContaining('A cartographer'), expect.objectContaining({ allowFallback: false, provider: 'openai' }));
  await waitFor(() => expect(useBookStore.getState().updateBook).toHaveBeenCalledWith('book-1', expect.objectContaining({
    metadata: expect.objectContaining({
      premiseFit: expect.objectContaining({ provider: 'openai', result: expect.objectContaining({ primaryGenre: 'Fantasy' }) }),
    }),
  })));
  fireEvent.click(screen.getByText('Copy as Markdown'));
  await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('Comparable titles (AI-suggested)')));
  fireEvent.click(screen.getByText('Dismiss'));
  expect(screen.queryByText('Reader-fit notes')).toBeNull();
});

it('ignores a second click while a reader-fit request is already running', async () => {
  let finish!: (value: { text: string; providerUsed: string; fallbackUsed: boolean }) => void;
  mocks.ai.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  openCard();
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  fireEvent.click(screen.getByLabelText(/Send the book title, genre, and premise\/synopsis/));
  fireEvent.click(screen.getByText('Check reader fit'));
  fireEvent.click(screen.getByText('Check reader fit'));
  await waitFor(() => expect(mocks.ai).toHaveBeenCalledTimes(1));
  finish({ text: JSON.stringify(result), providerUsed: 'openai', fallbackUsed: false });
  await screen.findByText('Reader-fit notes');
});

it('shows an error with retry when generation or parsing fails', async () => {
  mocks.ai.mockRejectedValueOnce(new Error('Quota reached')).mockResolvedValueOnce({ text: 'not json', providerUsed: 'openai', fallbackUsed: false }).mockResolvedValueOnce({ text: JSON.stringify(result), providerUsed: 'openai', fallbackUsed: false });
  openCard();
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  fireEvent.click(screen.getByLabelText(/Send the book title, genre, and premise\/synopsis/));
  fireEvent.click(screen.getByText('Check reader fit'));
  await screen.findByRole('alert');
  expect(screen.getByText('Quota reached')).toBeTruthy();
  fireEvent.click(screen.getByText('Retry'));
  await screen.findByText(/unreadable reader-fit notes/);
  fireEvent.click(screen.getByText('Retry'));
  await screen.findByText('Reader-fit notes');
});

it('shows a stale badge when the premise changes after a saved check', async () => {
  const hash = await premiseFitInputHash({ title: book.title, genre: 'fantasy', synopsis: book.metadata.synopsis });
  const saved = { ...book, metadata: { ...book.metadata, premiseFit: { result, generatedAt: '2026-12-26T12:00:00.000Z', provider: 'openai', inputHash: hash } } };
  const view = render(
    <MemoryRouter>
      <PremiseFitCard book={saved} title={saved.title} genre="fantasy" synopsis={saved.metadata.synopsis} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Premise & Reader Fit' }));
  await screen.findByText('Reader-fit notes');
  expect(screen.queryByText('Premise updated since last check')).toBeNull();
  view.rerender(
    <MemoryRouter>
      <PremiseFitCard book={saved} title={saved.title} genre="fantasy" synopsis="A revised premise." />
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getAllByText('Premise updated since last check').length).toBeGreaterThan(0));
});

it('places the optional card below the synopsis field and keeps setup saving intact', async () => {
  render(
    <MemoryRouter>
      <BookSetup book={book} onNext={vi.fn()} />
    </MemoryRouter>,
  );
  const synopsis = screen.getByPlaceholderText(/Briefly describe what this book is about/);
  const card = screen.getByRole('button', { name: 'Premise & Reader Fit' });
  expect(synopsis.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(card.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByText('Save Draft'));
  await waitFor(() => expect(useBookStore.getState().updateBook).toHaveBeenCalled());
});
