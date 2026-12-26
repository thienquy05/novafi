'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Camera, Loader2, Sparkles, X } from 'lucide-react';
import { ActionCardView } from '@/components/ActionCardView';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { runAction } from '@/lib/client/runAction';
import { shrinkPhoto } from '@/lib/client/shrinkPhoto';
import { useTranslation } from '@/lib/i18n/context';
import { ADD_PERSON, MAX_FILL_ITEMS, MAX_FILL_TEXT, answerDraft, type FillAsk, type FillDraft, type FillForm, type FillItem, type FillNote, type FillResponse } from '@/lib/smartFill';
import { formatCurrency } from '@/lib/utils';
import type { ActionStatus } from '@/lib/ai/shared';

// Type a sentence or add a photo; /api/ai/fill reads it. A simple entry goes to the form
// around this box (onForm). Anything else shows Nova's confirm cards right here, each
// confirmed on its own and saved one at a time. The AI is called only by the button (or
// Enter) — never while typing — and a missing detail is asked in place without a new AI call.

type T = (key: string, params?: Record<string, string | number>) => string;
type Entry = { id: number; item: FillItem; status: ActionStatus; /** Why the card is shown again. */ message?: 'replanned' | 'retry' };

/** The question for a missing field, with the reason when there is one. */
export function askText(t: T, ask: FillAsk, isTransfer: boolean): string {
  const field = ask.field.startsWith('share.') ? 'person' : ask.field === 'account' && isTransfer ? 'from' : ask.field;
  const why = ask.reason === 'missing' ? '' : `${t(`smartFill.why_${ask.reason}`, { said: ask.said })} `;
  return why + t(`smartFill.need_${field}`);
}

function Notes({ notes }: { notes: FillNote[] }) {
  const { t } = useTranslation();
  if (!notes.length) return null;
  return (
    <div className="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-900/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden />
      <div className="min-w-0 wrap-anywhere">
        <p className="font-bold">{t('smartFill.check')}</p>
        {notes.map((n, i) => <p key={i} className="font-medium">{t(`smartFill.note_${n.code}`, n.params)}</p>)}
      </div>
    </div>
  );
}

/** One missing field: tap a choice, or type it. */
function AskField({ ask, draft, locked, onAnswer }: { ask: FillAsk; draft: FillDraft; locked: boolean; onAnswer: (value: string) => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  const label = askText(t, ask, draft.kind === 'transfer');
  const options = ask.options ?? [];
  const add = ask.canAdd ? (
    <Button type="button" variant="secondary" size="sm" disabled={locked} className="h-auto min-h-11 whitespace-normal wrap-anywhere py-2" onClick={() => onAnswer(ADD_PERSON + ask.said)}>
      {t('smartFill.addPerson', { name: ask.said })}
    </Button>
  ) : null;

  if (options.length > 0 && options.length <= 6) {
    return (
      <div role="group" aria-label={label}>
        <p className="font-bold text-slate-900 dark:text-white wrap-anywhere">{label}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {options.map((o) => (
            <Button key={o.value} type="button" variant="secondary" size="sm" disabled={locked} className="h-auto min-h-11 whitespace-normal wrap-anywhere py-2" onClick={() => onAnswer(o.value)}>
              {o.label}
            </Button>
          ))}
          {add}
        </div>
      </div>
    );
  }
  const typed = ask.field === 'amount' ? { type: 'number', inputMode: 'decimal' as const, min: '0', step: '0.01' } : ask.field === 'date' ? { type: 'date' } : { type: 'text', maxLength: 100 };
  const ready = ask.field === 'amount' ? parseFloat(value) > 0 : !!value.trim();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => { e.preventDefault(); if (ready && !locked) onAnswer(value.trim()); }}
    >
      {options.length > 0
        ? <Select label={label} value={value} options={[{ value: '', label: t('smartFill.choose') }, ...options]} onChange={(e) => setValue(e.target.value)} />
        : <Input label={label} value={value} onChange={(e) => setValue(e.target.value)} {...typed} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="create" className="min-h-11" disabled={locked || !ready}>{t('smartFill.ok')}</Button>
        {add}
      </div>
    </form>
  );
}

let entrySeq = 0;
const ERRORS: Record<string, string> = { not_configured: 'smartFill.err_not_configured', rate_limited: 'smartFill.err_rate_limited', bad_photo: 'smartFill.err_bad_photo', photo_size: 'smartFill.err_photo_size' };

export function SmartFill({ onForm, onCards, onSaved }: {
  /** A simple entry was read: put it in the form around this box. */
  onForm: (form: FillForm, asks: FillAsk[]) => void;
  /** The text turned into cards, so what an earlier reading put in the form no longer applies. */
  onCards?: () => void;
  /** A card was saved. */
  onSaved?: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ type: string; data: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [formNotes, setFormNotes] = useState<FillNote[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** One save or re-plan at a time, whatever the render state says (a double tap must not save twice). */
  const workingRef = useRef(false);
  const [working, setWorking] = useState(false);
  const privacyId = useId();

  useEffect(() => () => abortRef.current?.abort(), []);

  const update = (id: number, change: Partial<Entry>) => setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...change } : e)));

  async function ask(body: unknown, signal?: AbortSignal): Promise<FillResponse> {
    const res = await fetch('/api/ai/fill', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    const data = (await res.json().catch(() => null)) as (Partial<FillResponse> & { error?: string }) | null;
    if (!res.ok || !Array.isArray(data?.items)) throw new Error(data?.error ?? 'failed');
    return data as FillResponse;
  }

  async function submit() {
    const note = text.trim();
    if (busy || workingRef.current || (!note && !photo)) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    setFormNotes([]);
    // What was read before is replaced; anything already saved (or with an unknown outcome) stays visible.
    setEntries((list) => list.filter((e) => e.status === 'done' || e.status === 'failed'));
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const { items, more } = await ask({ text: note, ...(photo ? { photo } : {}) }, ac.signal);
      const [only] = items;
      if (!items.length) setInfo(t('smartFill.nothing'));
      else if (only.status === 'form') {
        onForm(only.form, only.asks);
        setFormNotes(only.notes);
        setInfo(t(only.asks.length ? 'smartFill.filledPartly' : 'smartFill.filled'));
      } else {
        onCards?.();
        setEntries((list) => [...list, ...items.map((item) => ({ id: entrySeq++, item, status: 'pending' as const }))]);
        if (more) setInfo(t('smartFill.more', { n: MAX_FILL_ITEMS }));
      }
    } catch (e) {
      if (ac.signal.aborted) return;
      setError(ERRORS[e instanceof Error ? e.message : ''] ?? 'smartFill.err_failed');
    } finally {
      if (!ac.signal.aborted) setBusy(false);
    }
  }

  async function exclusive(work: () => Promise<void>) {
    if (workingRef.current) return;
    workingRef.current = true;
    setWorking(true);
    try { await work(); } finally {
      workingRef.current = false;
      setWorking(false);
    }
  }

  /** Match drafts again on today's data (no AI). Earlier notes stay; they were about the user's words. */
  async function replan(targets: { entry: Entry; draft: FillDraft }[], message?: Entry['message']) {
    if (!targets.length) return;
    try {
      const { items } = await ask({ drafts: targets.map((x) => x.draft) });
      targets.forEach(({ entry }, i) => {
        const item = items[i];
        const seen = new Set(entry.item.notes.map((n) => JSON.stringify(n)));
        const notes = [...entry.item.notes, ...item.notes.filter((n) => !seen.has(JSON.stringify(n)))];
        update(entry.id, { item: { ...item, notes }, status: 'pending', message });
      });
    } catch {
      setError('smartFill.err_failed');
      for (const { entry } of targets) update(entry.id, { status: 'pending' });
    }
  }

  const confirm = (entry: Entry) => exclusive(async () => {
    if (entry.item.status !== 'card' || entry.status !== 'pending') return;
    setError(null);
    update(entry.id, { status: 'running', message: undefined });
    const status = await runAction(entry.item.card);
    if (status === 'changed' || status === 'unsaved') {
      await replan([{ entry, draft: entry.item.draft }], status === 'changed' ? 'replanned' : 'retry');
      return;
    }
    update(entry.id, { status });
    if (status !== 'done') return;
    // The sentence is used up: reading it again would offer what was just saved a second time.
    setText('');
    setPhoto(null);
    onSaved?.();
    // The other cards were planned before this one changed the data.
    await replan(entries.filter((e) => e.id !== entry.id && e.status === 'pending' && e.item.status === 'card').map((e) => ({ entry: e, draft: e.item.draft })));
  });

  const answer = (entry: Entry, asked: FillAsk, value: string) => exclusive(async () => {
    setError(null);
    await replan([{ entry, draft: answerDraft(entry.item.draft, asked.field, value) }]);
  });

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      setPhoto(await shrinkPhoto(file));
    } catch (e) {
      setError(ERRORS[e instanceof Error ? e.message : ''] ?? 'smartFill.err_bad_photo');
    }
  }

  return (
    <div className="space-y-3 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 ring-1 ring-indigo-100 dark:ring-indigo-900 p-3">
      <Input
        label={t('smartFill.label')}
        placeholder={t('smartFill.placeholder')}
        value={text}
        maxLength={MAX_FILL_TEXT}
        autoComplete="off"
        enterKeyHint="go"
        aria-describedby={privacyId}
        onChange={(e) => setText(e.target.value)}
        // Vietnamese keyboards use Enter to finish a word while composing.
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }}
      />
      {photo && (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local preview, never fetched */}
          <img src={`data:${photo.type};base64,${photo.data}`} alt={t('smartFill.photoAlt')} className="h-16 w-16 rounded-xl object-cover ring-1 ring-slate-200 dark:ring-slate-700" />
          <Button type="button" variant="ghost" size="sm" className="min-h-11" disabled={busy} onClick={() => setPhoto(null)}>
            <X className="w-4 h-4" aria-hidden />{t('smartFill.removePhoto')}
          </Button>
        </div>
      )}
      <div className="flex gap-2">
        <input ref={fileRef} type="file" accept="image/*" className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
        <Button type="button" variant="secondary" size="sm" className="min-h-11 flex-1" disabled={busy || working} onClick={() => fileRef.current?.click()}>
          <Camera className="w-4 h-4" aria-hidden />{t('smartFill.addPhoto')}
        </Button>
        <Button type="button" variant="create" size="sm" className="min-h-11 flex-1" disabled={busy || working || (!text.trim() && !photo)} onClick={() => void submit()}>
          {busy ? <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}
          {t(busy ? 'smartFill.reading' : 'smartFill.fill')}
        </Button>
      </div>
      <p id={privacyId} className="text-[11px] font-medium leading-snug text-slate-500 dark:text-slate-400">{t('smartFill.privacy')}</p>

      <div aria-live="polite" className="space-y-3 empty:hidden">
        {error && (
          <p className="flex items-start gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden />{t(error)}
          </p>
        )}
        {info && (
          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{info}</p>
            <Notes notes={formNotes} />
          </div>
        )}
        {entries.map((entry) => {
          const { item } = entry;
          if (item.status === 'card') {
            return (
              <ActionCardView key={entry.id} card={{ ...item.card, status: entry.status }} locked={working || busy} onConfirm={() => void confirm(entry)} onCancel={() => update(entry.id, { status: 'cancelled' })}>
                {entry.status === 'pending' && <Notes notes={item.notes} />}
                {entry.message && <p className="mt-2 text-xs font-bold text-amber-700 dark:text-amber-300">{t(`smartFill.${entry.message}`)}</p>}
              </ActionCardView>
            );
          }
          if (item.status === 'form') return null;
          const about = [item.draft.description, item.draft.amount && formatCurrency(Number(item.draft.amount))].filter(Boolean).join(' · ');
          return (
            <div key={entry.id} className="rounded-2xl ring-1 ring-slate-200 dark:ring-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 text-xs font-bold text-slate-500 dark:text-slate-400 wrap-anywhere">{about}</p>
                <button type="button" disabled={working} aria-label={t('smartFill.remove')} onClick={() => setEntries((list) => list.filter((e) => e.id !== entry.id))} className="-mt-2 -mr-3 h-11 w-11 shrink-0 flex items-center justify-center rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-indigo-500">
                  <X className="w-4 h-4" aria-hidden />
                </button>
              </div>
              {item.status === 'ask'
                // A new question starts with an empty box.
                ? <AskField key={`${item.ask.field}-${item.ask.reason}-${item.ask.said}`} ask={item.ask} draft={item.draft} locked={working || busy} onAnswer={(v) => void answer(entry, item.ask, v)} />
                : <p className="font-bold text-amber-700 dark:text-amber-300 wrap-anywhere">{t(`smartFill.problem_${item.code}`, { ...item.params, name: item.params?.name || t('smartFill.someone') })}</p>}
              <Notes notes={item.notes} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
