import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MultiProviderAI } from '../../lib/ai-provider';
import {
  buildPremiseFitPrompt,
  estimatePremiseFitInputTokens,
  isPremiseFitStale,
  parsePremiseFitResult,
  premiseFitInputHash,
  premiseFitMarkdown,
  readPremiseFitRecord,
  type PremiseFitInput,
  type PremiseFitRecord,
} from '../../lib/premise-fit';
import { OPEN_LIBRARY_UNAVAILABLE, verifySuggestedComps } from '../../lib/open-library';
import { readCredential, useIntegrationStore, PROVIDERS } from '../../store/useIntegrationStore';
import { useBookStore, type Book } from '../../store/useBookStore';
import { Badge } from '../ui/Badge';
import { GlassButton } from '../ui/GlassButton';
import { CompTitleList, CompVerificationToggle } from './CompTitleVerification';

interface PremiseFitCardProps {
  book: Book;
  title: string;
  genre: string;
  synopsis: string;
}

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

export function PremiseFitCard({ book, title, genre, synopsis }: PremiseFitCardProps) {
  const settings = useIntegrationStore();
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [verifyOptIn, setVerifyOptIn] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState('');
  const [record, setRecord] = useState<PremiseFitRecord | null>(() => readPremiseFitRecord(book.metadata?.premiseFit));
  const [stale, setStale] = useState(false);
  const running = useRef(false);
  const input = useMemo<PremiseFitInput>(() => ({ title, genre, synopsis }), [title, genre, synopsis]);
  const prompt = useMemo(() => buildPremiseFitPrompt(input), [input]);
  const tokens = estimatePremiseFitInputTokens(prompt);
  const provider = settings.provider;
  const model = settings.providers[provider].model;
  const providerName = PROVIDERS.find(item => item.id === provider)?.name || provider;
  const hasKey = Boolean(readCredential(provider));
  const premiseReady = Boolean(synopsis.trim());

  useEffect(() => {
    setRecord(readPremiseFitRecord(book.metadata?.premiseFit));
  }, [book.id, book.metadata?.premiseFit]);

  useEffect(() => {
    let active = true;
    if (!record) { setStale(false); return; }
    void isPremiseFitStale(record, input).then(value => { if (active) setStale(value); });
    return () => { active = false; };
  }, [record, input]);

  const persist = async (next: PremiseFitRecord) => {
    const current = useBookStore.getState().books.find(item => item.id === book.id) || book;
    await useBookStore.getState().updateBook(book.id, {
      metadata: { ...current.metadata, premiseFit: next },
    });
  };

  const applyVerification = async (base: PremiseFitRecord) => {
    setVerifying(true);
    setVerifyNotice('');
    try {
      const checked = await verifySuggestedComps(base.result.compTitleAngles);
      const next: PremiseFitRecord = { ...base, compVerifications: checked.items, compsCheckedAt: checked.checkedAt };
      setRecord(next);
      if (checked.degraded) setVerifyNotice(OPEN_LIBRARY_UNAVAILABLE);
      try {
        await persist(next);
      } catch {
        setError('Reader-fit notes are ready, but they could not be saved to this book. Retry to save them.');
      }
    } catch {
      setVerifyNotice(OPEN_LIBRARY_UNAVAILABLE);
    } finally {
      setVerifying(false);
    }
  };

  const retrySave = async () => {
    if (!record || busy || running.current) return;
    setBusy(true);
    try {
      await persist(record);
      setError('');
    } catch {
      setError('Reader-fit notes are ready, but they could not be saved to this book. Retry to save them.');
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (running.current || busy || !consent || !premiseReady || !hasKey) return;
    running.current = true;
    const owner = settings.owner;
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      if (owner !== book.user_id || !readCredential(provider)) {
        throw new Error('Add your chosen AI provider key in AI Providers before running this optional check.');
      }
      const generated = await MultiProviderAI.generate(prompt, {
        provider,
        modelOverride: model,
        maxOutputTokens: 2200,
        allowFallback: false,
      });
      if (useIntegrationStore.getState().owner !== owner) throw new Error('Your account changed. Please try again.');
      const result = parsePremiseFitResult(generated.text);
      const next: PremiseFitRecord = {
        result,
        generatedAt: new Date().toISOString(),
        provider: generated.providerUsed,
        inputHash: await premiseFitInputHash(input),
      };
      setRecord(next);
      setVerifyNotice('');
      try {
        await persist(next);
      } catch {
        setError('Reader-fit notes are ready, but they could not be saved to this book. Retry to save them.');
      }
      if (verifyOptIn) await applyVerification(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Reader-fit notes could not be generated. Retry when you are ready.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const copyMarkdown = async () => {
    if (!record) return;
    try {
      await navigator.clipboard.writeText(premiseFitMarkdown(record, input));
      setCopied(true);
    } catch {
      setError('Could not copy the notes. You can still read them here.');
    }
  };

  return (
    <section className="rounded-xl border border-white/10 p-4 space-y-3 text-slate-300" aria-labelledby="premise-fit-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          id="premise-fit-heading"
          aria-expanded={open}
          onClick={() => setOpen(value => !value)}
          className="rounded p-2 text-left text-white"
        >
          Premise & Reader Fit
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {record && stale && <Badge variant="warning">Premise updated since last check</Badge>}
          {open && (
            <GlassButton type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Collapse
            </GlassButton>
          )}
        </div>
      </div>

      {!open && (
        <p className="text-sm text-slate-400">
          Optional notes on who this book may fit. Collapsed so you can keep writing.
          {record ? ' Saved notes stay with this book.' : ''}
        </p>
      )}

      {open && (
        <div className="space-y-4">
          <p className="text-sm">
            Optional, calm notes on reader fit. This is a sidecar for your own reflection, not a market verdict or a requirement to continue.
          </p>

          {settings.credentialsLoading && <p role="status" className="text-sm">Checking your saved AI provider…</p>}

          {!settings.credentialsLoading && !hasKey && (
            <p className="text-sm text-amber-100">
              Add a BYOK key in <Link className="underline text-purple-300" to="/ai-providers">AI Providers</Link> if you want to run this optional check. You can keep setting up the book without it.
            </p>
          )}

          {!premiseReady && (
            <p role="status" className="text-sm text-slate-400">
              Add a synopsis or core premise above to check reader fit. Nothing is sent until you choose to run it.
            </p>
          )}

          <CompVerificationToggle checked={verifyOptIn} disabled={busy || verifying} onChange={setVerifyOptIn} />

          {premiseReady && hasKey && !settings.credentialsLoading && (
            <>
              <p className="text-sm">
                If you run this check, the book title, genre, and premise/synopsis pass through PubléStudio&apos;s /api/ai relay to {providerName}{model ? ` / ${model}` : ''}. Approximate input size: {tokens.toLocaleString()} tokens. This is a token estimate only, not a price quote. Requests go only to the provider you selected.
              </p>
              <label className="block text-sm">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy}
                  onChange={event => setConsent(event.target.checked)}
                />{' '}
                Send the book title, genre, and premise/synopsis to {providerName} through PubléStudio&apos;s /api/ai relay for this optional check.
              </label>
              <div className="flex flex-wrap gap-3">
                <GlassButton type="button" disabled={busy || !consent} isLoading={busy} onClick={() => void run()}>
                  {record ? 'Regenerate notes' : 'Check reader fit'}
                </GlassButton>
              </div>
            </>
          )}

          {busy && <p role="status">Reading the premise and preparing reader-fit notes…</p>}
          {error && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-amber-100">{error}</p>
              {error.includes('could not be saved') && record ? (
                <GlassButton type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void retrySave()}>
                  Retry
                </GlassButton>
              ) : premiseReady && hasKey && consent ? (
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
                  <h3 className="text-white font-semibold">Reader-fit notes</h3>
                  <p className="text-xs text-slate-400 mt-1">
                    AI suggestions from {record.provider} · {new Date(record.generatedAt).toLocaleString()}
                  </p>
                </div>
                {stale && <Badge variant="warning">Premise updated since last check</Badge>}
              </div>
              <ListBlock title="Who this may appeal to" items={record.result.targetReaderSegments} />
              <div>
                <h4 className="text-sm font-semibold text-white mb-1">Genre</h4>
                <p className="text-sm">Primary: {record.result.primaryGenre}</p>
                {record.result.secondaryGenres.length > 0 && (
                  <p className="text-sm text-slate-400">Also: {record.result.secondaryGenres.join(', ')}</p>
                )}
              </div>
              <ListBlock title="Reader expectations" items={record.result.expectedTropes} />
              <ListBlock title="Tone and pacing" items={record.result.toneAndPacingCues} />
              <ListBlock title="Reader promises" items={record.result.readerPromises} />
              <ListBlock title="Positioning hooks" items={record.result.positioningHooks} />
              <CompTitleList
                comps={record.result.compTitleAngles}
                verifications={record.compVerifications}
                verifying={verifying}
                notice={verifyNotice}
                canVerify={verifyOptIn}
                onVerify={() => { if (!busy && !verifying && !running.current) void applyVerification(record); }}
              />
              <div className="flex flex-wrap gap-3">
                <GlassButton type="button" variant="secondary" size="sm" onClick={() => void copyMarkdown()}>
                  {copied ? 'Copied' : 'Copy as Markdown'}
                </GlassButton>
                {premiseReady && hasKey && (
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
