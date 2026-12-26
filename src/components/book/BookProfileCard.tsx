import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MultiProviderAI } from '../../lib/ai-provider';
import { supabase } from '../../lib/supabase';
import {
  activeProfileChapters,
  bookProfileMarkdown,
  bookProfileStorageKey,
  buildBookProfilePrompt,
  buildChapterDigestPrompt,
  countUpdatedProfileChapters,
  estimateBookProfileInputTokens,
  hashProfileChapters,
  parseBookProfileResult,
  parseChapterDigest,
  readBookProfileCheckpoint,
  readBookProfileRecord,
  reusableDigest,
  type BookProfileCheckpoint,
  type BookProfileRecord,
  type ProfileChapter,
} from '../../lib/book-profile';
import { OPEN_LIBRARY_UNAVAILABLE, verifySuggestedComps } from '../../lib/open-library';
import { PROVIDERS, readCredential, useIntegrationStore } from '../../store/useIntegrationStore';
import { useBookStore, type Book } from '../../store/useBookStore';
import { Badge } from '../ui/Badge';
import { GlassButton } from '../ui/GlassButton';
import { CompTitleList, CompVerificationToggle } from './CompTitleVerification';

function ListBlock({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="text-sm font-semibold text-white mb-1">{title}</h4>
      <ul className="list-disc pl-5 space-y-1 text-sm text-slate-300">
        {items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
      </ul>
    </div>
  );
}

export function BookProfileCard({ book }: { book: Book }) {
  const settings = useIntegrationStore();
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [verifyOptIn, setVerifyOptIn] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState('');
  const [chapters, setChapters] = useState<ProfileChapter[]>([]);
  const [chaptersReady, setChaptersReady] = useState(false);
  const [hashes, setHashes] = useState<{ chapterId: string; contentHash: string }[]>([]);
  const [record, setRecord] = useState<BookProfileRecord | null>(() => readBookProfileRecord(book.metadata?.bookProfile));
  const [checkpoint, setCheckpoint] = useState<BookProfileCheckpoint | null>(null);
  const [updatedCount, setUpdatedCount] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const control = useRef({ stop: false, mounted: true, running: false });
  const provider = settings.provider;
  const model = settings.providers[provider].model;
  const providerName = PROVIDERS.find(item => item.id === provider)?.name || provider;
  const hasKey = Boolean(readCredential(provider));
  const storageKey = bookProfileStorageKey(book.user_id, book.id);
  const cachedCount = hashes.filter(item => reusableDigest(checkpoint, item.chapterId, item.contentHash, provider, model)).length;
  const pendingCount = Math.max(0, hashes.length - cachedCount);
  const previewCharacters = chapters.reduce((sum, chapter) => sum + Math.min(chapter.content.length, 24000) + chapter.title.length, 0) + 1200;
  const tokens = estimateBookProfileInputTokens(previewCharacters);

  useEffect(() => {
    const current = control.current;
    current.mounted = true;
    return () => { current.stop = true; current.mounted = false; };
  }, [book.id]);

  useEffect(() => {
    setRecord(readBookProfileRecord(book.metadata?.bookProfile));
  }, [book.id, book.metadata?.bookProfile]);

  useEffect(() => {
    try {
      setCheckpoint(readBookProfileCheckpoint(JSON.parse(localStorage.getItem(storageKey) || 'null')));
    } catch {
      setCheckpoint(null);
    }
  }, [storageKey]);

  const loadChapters = useCallback(async () => {
    const { data, error } = await supabase.from('chapters').select('id,title,content,content_format,deleted_at,order_index').eq('book_id', book.id).order('order_index', { ascending: true });
    if (error) throw new Error('Could not load the saved chapters. Retry.');
    const next = activeProfileChapters((data || []).map(chapter => ({ ...chapter, content: chapter.content || '' })));
    const nextHashes = await hashProfileChapters(next);
    if (control.current.mounted) {
      setChapters(next);
      setHashes(nextHashes);
      setChaptersReady(true);
    }
    return { chapters: next, hashes: nextHashes };
  }, [book.id]);

  useEffect(() => {
    if (!open && !record) return;
    let active = true;
    void loadChapters().then(loaded => {
      if (!active || !record) return;
      setUpdatedCount(countUpdatedProfileChapters(record, loaded.hashes));
    }).catch(() => {
      if (active) setError('Could not load the saved chapters. Retry.');
    });
    return () => { active = false; };
  }, [open, record, loadChapters]);

  const persistCheckpoint = (next: BookProfileCheckpoint) => {
    if (control.current.mounted) setCheckpoint(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  };

  const persistRecord = async (next: BookProfileRecord) => {
    const current = useBookStore.getState().books.find(item => item.id === book.id) || book;
    await useBookStore.getState().updateBook(book.id, {
      metadata: { ...current.metadata, bookProfile: next },
    });
  };

  const applyVerification = async (base: BookProfileRecord) => {
    setVerifying(true);
    setVerifyNotice('');
    try {
      const checked = await verifySuggestedComps(base.result.compTitleAngles);
      const next: BookProfileRecord = { ...base, compVerifications: checked.items, compsCheckedAt: checked.checkedAt };
      setRecord(next);
      if (checked.degraded) setVerifyNotice(OPEN_LIBRARY_UNAVAILABLE);
      try {
        await persistRecord(next);
      } catch {
        setError('The book profile is ready, but it could not be saved to this book. Retry to save it.');
      }
    } catch {
      setVerifyNotice(OPEN_LIBRARY_UNAVAILABLE);
    } finally {
      setVerifying(false);
    }
  };

  const retrySave = async () => {
    if (!record || busy) return;
    setBusy(true);
    try {
      await persistRecord(record);
      setError('');
    } catch {
      setError('The book profile is ready, but it could not be saved to this book. Retry to save it.');
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (control.current.running || !consent || !hasKey) return;
    control.current.running = true;
    control.current.stop = false;
    setBusy(true);
    setError('');
    setCopied(false);
    const owner = settings.owner;
    try {
      if (owner !== book.user_id || !readCredential(provider)) {
        throw new Error('Add your chosen AI provider key in AI Providers before building this optional profile.');
      }
      setMessage('Loading saved chapters…');
      const loaded = await loadChapters();
      if (!loaded.chapters.length) throw new Error('Save at least one chapter with text before building a book profile.');
      if (loaded.chapters.length > 80) throw new Error('This optional profile supports up to 80 saved chapters.');
      let current: BookProfileCheckpoint = checkpoint && checkpoint.provider === provider && checkpoint.model === model
        ? checkpoint
        : { provider, model, digests: {} };
      const stopped = () => control.current.stop || !control.current.mounted || useIntegrationStore.getState().owner !== owner;
      const generate = async (prompt: string, maxOutputTokens: number) => {
        if (stopped()) throw new Error('Profile paused. Completed chapter notes are saved on this device.');
        const generated = await MultiProviderAI.generate(prompt, { provider, modelOverride: model, maxOutputTokens, allowFallback: false });
        if (useIntegrationStore.getState().owner !== owner) throw new Error('Your account changed. Please try again.');
        return generated;
      };
      let done = loaded.hashes.filter(item => reusableDigest(current, item.chapterId, item.contentHash, provider, model)).length;
      setProgress({ done, total: loaded.chapters.length });
      for (let index = 0; index < loaded.chapters.length; index += 1) {
        const chapter = loaded.chapters[index];
        const contentHash = loaded.hashes[index].contentHash;
        if (reusableDigest(current, chapter.id, contentHash, provider, model)) continue;
        setMessage(`Reading chapter ${index + 1} of ${loaded.chapters.length} · ${chapter.title}`);
        const generated = await generate(buildChapterDigestPrompt(chapter), 1800);
        const digest = parseChapterDigest(generated.text, chapter, contentHash);
        current = { ...current, digests: { ...current.digests, [chapter.id]: digest } };
        persistCheckpoint(current);
        done += 1;
        setProgress({ done, total: loaded.chapters.length });
        if (stopped()) throw new Error('Profile paused. Completed chapter notes are saved on this device.');
      }
      setMessage('Synthesising the book profile from the chapter notes…');
      const ordered = loaded.chapters.map(chapter => current.digests[chapter.id]).filter(Boolean);
      const generated = await generate(buildBookProfilePrompt({
        title: book.title,
        genre: book.metadata?.genre,
        synopsis: book.metadata?.synopsis,
        tone: book.metadata?.tone,
      }, ordered), 2800);
      const result = parseBookProfileResult(generated.text);
      const fresh = await loadChapters();
      if (countUpdatedProfileChapters({ result, generatedAt: '', provider, chapterHashes: loaded.hashes }, fresh.hashes)) {
        throw new Error('Saved chapters changed while the profile was running. Resume to use the current text.');
      }
      const next: BookProfileRecord = {
        result,
        generatedAt: new Date().toISOString(),
        provider: generated.providerUsed,
        chapterHashes: loaded.hashes,
      };
      setRecord(next);
      setUpdatedCount(0);
      setVerifyNotice('');
      try {
        await persistRecord(next);
        setMessage('Book profile ready. These notes are suggestions for your own launch prep.');
      } catch {
        setError('The book profile is ready, but it could not be saved to this book. Retry to save it.');
      }
      if (verifyOptIn) await applyVerification(next);
    } catch (caught) {
      if (control.current.mounted) setError(caught instanceof Error ? caught.message : 'The book profile could not be generated. Retry when you are ready.');
    } finally {
      control.current.running = false;
      if (control.current.mounted) setBusy(false);
    }
  };

  const copyMarkdown = async () => {
    if (!record) return;
    try {
      await navigator.clipboard.writeText(bookProfileMarkdown(record, book.title));
      setCopied(true);
    } catch {
      setError('Could not copy the profile. You can still read it here.');
    }
  };

  const requestStop = (kind: 'pause' | 'cancel') => {
    control.current.stop = true;
    setMessage(kind === 'cancel' ? 'Cancelling after the current request…' : 'Pausing after the current request…');
  };

  return (
    <section className="rounded-xl border border-white/10 p-4 space-y-3 text-slate-300" aria-labelledby="book-profile-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          id="book-profile-heading"
          aria-expanded={open}
          onClick={() => setOpen(value => !value)}
          className="rounded p-2 text-left text-white"
        >
          Book Profile & Launch Kit
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {record && updatedCount > 0 && <Badge variant="warning">{updatedCount} chapter{updatedCount === 1 ? '' : 's'} updated since last profile</Badge>}
          {open && (
            <GlassButton type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Collapse
            </GlassButton>
          )}
        </div>
      </div>

      {!open && (
        <p className="text-sm text-slate-400">
          Optional profile and launch notes from the saved manuscript. Collapsed so export stays simple.
          {record ? ' A saved profile stays with this book.' : ''}
        </p>
      )}

      {open && (
        <div className="space-y-4">
          <p className="text-sm">
            Optional two-pass notes: chapter summaries first, then a whole-book profile. This is a sidecar for launch prep, not a requirement to export.
          </p>

          {settings.credentialsLoading && <p role="status" className="text-sm">Checking your saved AI provider…</p>}

          {!settings.credentialsLoading && !hasKey && (
            <p className="text-sm text-amber-100">
              Add a BYOK key in <Link className="underline text-purple-300" to="/ai-providers">AI Providers</Link> if you want to build this optional profile. You can still export without it.
            </p>
          )}

          {!chaptersReady && <p role="status" className="text-sm text-slate-400">Loading saved chapters…</p>}

          {chaptersReady && !chapters.length && (
            <p role="status" className="text-sm text-slate-400">
              Save at least one chapter with text before building a book profile. Nothing is sent until you choose to run it.
            </p>
          )}

          <CompVerificationToggle checked={verifyOptIn} disabled={busy || verifying} onChange={setVerifyOptIn} />

          {chaptersReady && chapters.length > 0 && hasKey && !settings.credentialsLoading && (
            <>
              <p className="text-sm">
                If you run this profile, saved chapter text passes through PubléStudio&apos;s /api/ai relay to {providerName}{model ? ` / ${model}` : ''}. Approximate input size: {tokens.toLocaleString()} tokens. This is a token estimate only, not a price quote. {pendingCount} chapter{pendingCount === 1 ? '' : 's'} {pendingCount === 1 ? 'needs' : 'need'} processing; {cachedCount} already cached. Requests go only to the provider you selected.
              </p>
              <label className="block text-sm">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy}
                  onChange={event => setConsent(event.target.checked)}
                />{' '}
                Send saved chapter text to {providerName} through PubléStudio&apos;s /api/ai relay for this optional profile.
              </label>
              <div className="flex flex-wrap gap-3">
                <GlassButton type="button" disabled={busy || !consent} isLoading={busy} onClick={() => void run()}>
                  {checkpoint && Object.keys(checkpoint.digests).length ? 'Resume / retry profile' : record ? 'Regenerate profile' : 'Build book profile'}
                </GlassButton>
                <GlassButton type="button" variant="secondary" disabled={!busy} onClick={() => requestStop('pause')}>
                  Pause
                </GlassButton>
                <GlassButton type="button" variant="secondary" disabled={!busy} onClick={() => requestStop('cancel')}>
                  Cancel
                </GlassButton>
              </div>
            </>
          )}

          {busy && (
            <div className="space-y-2">
              <p role="status">{message || 'Preparing the book profile…'}</p>
              <progress aria-label="Book profile progress" value={progress.done} max={progress.total || 1} />
            </div>
          )}
          {!busy && message && <p role="status">{message}</p>}
          {error && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-amber-100">{error}</p>
              {error.includes('could not be saved') && record ? (
                <GlassButton type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void retrySave()}>
                  Retry
                </GlassButton>
              ) : chapters.length > 0 && hasKey && consent ? (
                <GlassButton type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void run()}>
                  Retry
                </GlassButton>
              ) : null}
            </div>
          )}

          {record && (
            <article className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-white font-semibold">Book profile</h3>
                  <p className="text-xs text-slate-400 mt-1">
                    AI suggestions from {record.provider} · {new Date(record.generatedAt).toLocaleString()}
                  </p>
                </div>
                {updatedCount > 0 && <Badge variant="warning">{updatedCount} chapter{updatedCount === 1 ? '' : 's'} updated since last profile</Badge>}
              </div>
              <div>
                <h4 className="text-sm font-semibold text-white mb-1">Tone and pacing</h4>
                <p className="text-sm">{record.result.overallToneAndPacing}</p>
              </div>
              <ListBlock title="Core themes" items={record.result.coreThemes} />
              <ListBlock title="Key tropes" items={record.result.keyTropes} />
              <ListBlock title="Content notes" items={record.result.contentNotes} />
              <ListBlock title="Who this may appeal to" items={record.result.targetReaderSegments} />
              <CompTitleList
                comps={record.result.compTitleAngles}
                verifications={record.compVerifications}
                verifying={verifying}
                notice={verifyNotice}
                canVerify={verifyOptIn}
                onVerify={() => { if (!busy && !verifying && !control.current.running) void applyVerification(record); }}
              />
              <ListBlock title="Category ideas" items={record.result.categoryAndKeywordIdeas.categories} />
              <ListBlock title="Keyword ideas" items={record.result.categoryAndKeywordIdeas.keywords} />
              <div>
                <h4 className="text-sm font-semibold text-white mb-1">Back-cover blurb angles</h4>
                <ul className="space-y-3 text-sm">
                  {record.result.backCoverBlurbAngles.map((item, index) => (
                    <li key={`${index}-${item.angle}`}>
                      <p className="text-white">{item.angle}</p>
                      <p className="text-slate-400">{item.blurb}</p>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-wrap gap-3">
                <GlassButton type="button" variant="secondary" size="sm" onClick={() => void copyMarkdown()}>
                  {copied ? 'Copied' : 'Copy as Markdown'}
                </GlassButton>
                {chapters.length > 0 && hasKey && (
                  <GlassButton type="button" variant="secondary" size="sm" disabled={busy || !consent} onClick={() => void run()}>
                    Regenerate
                  </GlassButton>
                )}
                <GlassButton type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                  Dismiss
                </GlassButton>
              </div>
            </article>
          )}
        </div>
      )}
    </section>
  );
}
