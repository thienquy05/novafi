'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowUp, Camera, Check, CircleHelp, Loader2, Sparkles, X } from 'lucide-react';
import { ActionCardView } from '@/components/ActionCardView';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { runAction, undoAction } from '@/lib/client/runAction';
import { shrinkPhoto } from '@/lib/client/shrinkPhoto';
import { useTranslation } from '@/lib/i18n/context';
import { FORMS, type FormFill, type FormFillResponse, type FormRequest } from '@/lib/formFill';
import { ADD_PERSON, MAX_FILL_ITEMS, MAX_FILL_TEXT, answerDraft, type BillFill, type BillFillResponse, type FillAsk, type FillDraft, type FillForm, type FillItem, type FillNote, type FillResponse } from '@/lib/smartFill';
import { cn, formatCurrency } from '@/lib/utils';
import type { ActionStatus, UndoRef } from '@/lib/ai/shared';

// One line on top of a form: type a sentence or add a photo and /api/ai/fill reads it.
// A simple entry goes to the form below (`children`, onForm); in a group tab's spending
// form the whole bill does (`tab`, onBill), and in a page's own form its fields do
// (`form`, onFields — see FormFill). Anything else shows Nova's confirm cards IN
// PLACE of the form, one at a time, so there is never more than one thing to decide on
// screen. Each is confirmed on its own. The AI is called only by the button (or
// Enter) — never while typing — and a missing detail is asked in place without a new AI call.

type T = (key: string, params?: Record<string, string | number>) => string;
type Entry = { id: number; item: FillItem; status: ActionStatus; /** Why the card is shown again. */ message?: 'replanned' | 'retry'; undo?: UndoRef };

/** The question for a missing field, with the reason when there is one. */
export function askText(t: T, ask: FillAsk, isTransfer: boolean): string {
  const field = ask.field.startsWith('share.') ? 'person' : ask.field.startsWith('payment.') ? 'payment' : ask.field === 'account' && isTransfer ? 'from' : ask.field;
  const why = ask.reason === 'missing' ? '' : `${t(`smartFill.why_${ask.reason}`, { said: ask.said })} `;
  return why + t(`smartFill.need_${field}`, field === 'payment' ? { n: Number(ask.field.slice(8)) + 1 } : undefined);
}

/** What to double-check, as one short line. `asks` adds why a field stayed empty. */
function Notes({ notes, asks = [], fields = [], lead }: { notes: FillNote[]; asks?: FillAsk[]; /** Names of form fields to look at. */ fields?: string[]; lead?: string }) {
  const { t } = useTranslation();
  const parts = [
    ...notes.map((n) => t(`smartFill.note_${n.code}`, n.params)),
    ...asks.filter((a) => a.reason !== 'missing').map((a) => t(`smartFill.why_${a.reason}`, { said: a.said })),
    ...fields,
  ];
  if (!parts.length) return lead ? <p className="ml-1 text-xs font-bold text-slate-700 dark:text-slate-200">{lead}</p> : null;
  return (
    <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-amber-50 dark:bg-amber-900/30 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
      <span className="min-w-0 wrap-anywhere"><b>{lead ? `${lead} ` : ''}{t('smartFill.check')}</b> {parts.join(' · ')}</span>
    </p>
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

export function SmartFill({ onForm, onBill, tab, form, onFields, placeholder, onCards, onSaved, autoSave, children }: {
  /** A simple entry was read: put it in the form below. */
  onForm?: (form: FillForm, asks: FillAsk[]) => void;
  /** Read one bill for this open group tab instead. */
  tab?: string;
  onBill?: (bill: BillFill) => void;
  /** Read into this page form instead. `onFields` puts it in and says what it replaced and what to check. */
  form?: FormRequest;
  onFields?: (fill: FormFill) => { changes: string[]; check: string[] };
  placeholder?: string;
  /** The text turned into cards, so what an earlier reading put in the form no longer applies. */
  onCards?: () => void;
  /** A card was saved, or taken back. */
  onSaved?: () => void;
  /** One clear everyday entry may be saved right away, with Undo (false while the form holds something typed by hand). Undefined = this form never does. */
  autoSave?: boolean;
  /** The form. Its state must live in the parent: it is hidden while cards wait for an answer. Page forms stand on their own below. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ type: string; data: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [formNotes, setFormNotes] = useState<FillNote[]>([]);
  const [formAsks, setFormAsks] = useState<FillAsk[]>([]);
  const [changes, setChanges] = useState<string[]>([]);
  const [fields, setFields] = useState<string[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** One save or re-plan at a time, whatever the render state says (a double tap must not save twice). */
  const workingRef = useRef(false);
  const [working, setWorking] = useState(false);
  const privacyId = useId();

  useEffect(() => () => abortRef.current?.abort(), []);

  const update = (id: number, change: Partial<Entry>) => setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...change } : e)));

  async function post<R>(body: unknown, signal?: AbortSignal): Promise<R> {
    const res = await fetch('/api/ai/fill', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    const data = (await res.json().catch(() => null)) as (R & { error?: string }) | null;
    if (!res.ok || !data) throw new Error(data?.error ?? 'failed');
    return data;
  }
  async function ask(body: unknown, signal?: AbortSignal): Promise<FillResponse> {
    const data = await post<FillResponse>(body, signal);
    if (!Array.isArray(data.items)) throw new Error('failed');
    return data;
  }

  async function submit() {
    const note = text.trim();
    if (busy || workingRef.current || (!note && !photo)) return;
    textRef.current?.blur(); // puts the phone keyboard away, so the result is in view
    setBusy(true);
    setError(null);
    setInfo(null);
    setFormNotes([]);
    setFormAsks([]);
    setChanges([]);
    setFields([]);
    setPicked(null);
    // What was read before is replaced; anything already saved (or with an unknown outcome) stays visible.
    setEntries((list) => list.filter((e) => e.status === 'done' || e.status === 'failed'));
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const body = { text: note, ...(photo ? { photo } : {}), ...(autoSave ? { auto: true } : {}) };
      if (tab) {
        const { bill, notes } = await post<BillFillResponse>({ ...body, tab }, ac.signal);
        if (bill) {
          onBill?.(bill);
          setFormNotes(notes);
        }
        setInfo(t(bill ? 'smartFill.filled' : 'smartFill.nothing'));
        return;
      }
      if (form) {
        const { fill } = await post<FormFillResponse>({ ...body, form }, ac.signal);
        const done = fill ? onFields?.(fill) : undefined;
        if (fill && done) {
          setChanges(done.changes);
          setFields(done.check);
          setFormNotes(fill.notes);
        }
        const nothing = !fill || !(Object.keys(fill.values).length || fill.people.length || fill.lines.length || fill.payments);
        setInfo(t(nothing ? 'formFill.nothing' : !form.editing ? 'smartFill.filled' : done?.changes.length ? 'formFill.changed' : 'formFill.same'));
        return;
      }
      const { items, more } = await ask(body, ac.signal);
      const [only] = items;
      if (!items.length) setInfo(t('smartFill.nothing'));
      else if (only.status === 'form') {
        onForm?.(only.form, only.asks);
        setFormNotes(only.notes);
        setFormAsks(only.asks);
        setInfo(t(only.asks.length ? 'smartFill.filledPartly' : 'smartFill.filled'));
      } else {
        onCards?.();
        const fresh: Entry[] = items.map((item) => ({ id: entrySeq++, item, status: 'pending' }));
        setEntries((list) => [...list, ...fresh]);
        if (only.status === 'card' && only.auto) await confirm(fresh[0]);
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
    const { status, undo } = await runAction(entry.item.card);
    if (status === 'changed' || status === 'unsaved') {
      await replan([{ entry, draft: entry.item.draft }], status === 'changed' ? 'replanned' : 'retry');
      return;
    }
    update(entry.id, { status, undo });
    if (status !== 'done') return;
    // The sentence is used up: reading it again would offer what was just saved a second time.
    setText('');
    setPhoto(null);
    onSaved?.();
    // The other cards were planned before this one changed the data.
    await replan(entries.filter((e) => e.id !== entry.id && e.status === 'pending' && e.item.status === 'card').map((e) => ({ entry: e, draft: e.item.draft })));
  });

  const takeBack = (entry: Entry) => exclusive(async () => {
    if (!entry.undo) return;
    setError(null);
    const status = await undoAction(entry.undo);
    if (status === 'done') {
      update(entry.id, { status: 'undone', undo: undefined });
      onSaved?.();
      return;
    }
    if (status !== 'unsaved') update(entry.id, { undo: undefined });
    setError('advisor.undoFailed');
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

  const open = entries.filter((e) => (e.status === 'pending' && e.item.status !== 'problem') || e.status === 'running');
  const current = open.find((e) => e.id === picked) ?? open.find((e) => e.status === 'running') ?? open[0];
  const card = current?.item.status === 'card' ? current.item.card : null;
  const question = current?.item.status === 'ask' ? current.item.ask : null;
  const settled = entries.filter((e) => !open.includes(e) && e.status !== 'cancelled');
  const drop = (id: number) => setEntries((list) => list.filter((e) => e.id !== id));
  const nameOf = ({ item }: Entry) => item.draft.description || item.draft.person || (item.status === 'card' ? item.card.title : t('smartFill.item'));

  return (
    <div className="space-y-2.5">
      <div>
        <div className="flex items-center rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 pl-3.5 pr-0.5 focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/10">
          {photo ? (
            <button type="button" disabled={busy} onClick={() => setPhoto(null)} aria-label={t('smartFill.removePhoto')} className="relative -ml-2 h-11 w-11 shrink-0 rounded-xl focus-visible:outline-2 focus-visible:outline-indigo-500">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview, never fetched */}
              <img src={`data:${photo.type};base64,${photo.data}`} alt={t('smartFill.photoAlt')} className="h-9 w-9 m-1 rounded-lg object-cover ring-1 ring-slate-300 dark:ring-slate-600" />
              <span className="absolute -top-0.5 -right-0.5 rounded-full bg-slate-900 text-white p-0.5"><X className="w-3 h-3" aria-hidden /></span>
            </button>
          ) : <Sparkles className="w-4 h-4 shrink-0 text-indigo-500 dark:text-indigo-400" aria-hidden />}
          <textarea
            ref={textRef}
            rows={1}
            value={text}
            maxLength={MAX_FILL_TEXT}
            autoComplete="off"
            enterKeyHint="go"
            aria-label={t(form ? (FORMS[form.kind].noPhoto ? 'formFill.labelText' : 'formFill.label') : 'smartFill.label')}
            aria-describedby={privacyId}
            placeholder={placeholder ?? t('smartFill.placeholder')}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
            // Vietnamese keyboards use Enter to finish a word while composing.
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }}
            className={cn(focused ? 'max-h-24 overflow-y-auto' : 'max-h-12 overflow-hidden whitespace-nowrap', "min-w-0 flex-1 field-sizing-content resize-none bg-transparent px-2.5 py-3 text-base leading-6 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none")}
          />
          <input ref={fileRef} type="file" accept="image/*" className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          {!(form && FORMS[form.kind].noPhoto) && <button type="button" disabled={busy || working} aria-label={t('smartFill.addPhoto')} onClick={() => fileRef.current?.click()} className="h-11 w-11 shrink-0 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-indigo-500">
            <Camera className="w-5 h-5" aria-hidden />
          </button>}
          <button type="button" disabled={busy || working || (!text.trim() && !photo)} aria-label={t(busy ? 'smartFill.reading' : 'smartFill.fill')} onClick={() => void submit()} className="group h-11 w-11 shrink-0 flex items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-indigo-500">
            <span className="h-9 w-9 flex items-center justify-center rounded-xl bg-indigo-600 text-white group-hover:bg-indigo-700 group-disabled:bg-slate-300 dark:group-disabled:bg-slate-600">
              {busy ? <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden /> : <ArrowUp className="w-4 h-4" aria-hidden />}
            </span>
          </button>
        </div>
        {/* Always said before anything is sent; it makes room once a reading is on screen. */}
        <p id={privacyId} className={cn(info && !showPrivacy && !focused && 'sr-only focus-within:not-sr-only', 'mt-1 ml-1 text-[11px] font-medium leading-4 text-slate-500 dark:text-slate-400')}>
          {t(showPrivacy ? (form ? 'formFill.privacy' : 'smartFill.privacy') : form ? 'formFill.short' : autoSave ? 'smartFill.autoShort' : 'smartFill.privacyShort')}{' '}
          {showPrivacy && !form && `${t(autoSave ? 'smartFill.autoLong' : 'smartFill.confirmLong')} `}
          <button type="button" aria-expanded={showPrivacy} onClick={() => setShowPrivacy(!showPrivacy)} className="hit-area whitespace-nowrap font-bold text-indigo-600 dark:text-indigo-400 underline underline-offset-2">{t(showPrivacy ? 'smartFill.less' : 'smartFill.what')}</button>
        </p>
      </div>

      <div aria-live="polite" className="space-y-2 empty:hidden">
        {error && (
          <p className="flex items-start gap-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />{t(error)}
          </p>
        )}
        {info && (
          <div className="[&>p]:mt-0 space-y-1.5">
            {changes.length > 0 && <p className="rounded-xl bg-indigo-50 dark:bg-indigo-950/40 px-3 py-1.5 text-xs font-medium text-indigo-900 dark:text-indigo-100 wrap-anywhere"><b>{info}</b> {changes.join(' · ')}</p>}
            <Notes lead={changes.length > 0 ? undefined : info} notes={formNotes} asks={formAsks} fields={fields} />
          </div>
        )}
        {settled.map((entry) => {
          const { item } = entry;
          const ok = entry.status === 'done' || entry.status === 'undone';
          return (
            <div key={entry.id} className={cn('flex items-center gap-1.5 rounded-xl pl-3 text-xs font-bold', ok ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300' : 'bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200')}>
              {ok ? <Check className="w-3.5 h-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden />}
              <span className="min-w-0 flex-1 py-1.5 wrap-anywhere">
                {/* Never shown before saving, so say exactly what was saved. */}
                {item.status === 'card' && item.auto ? [item.card.title, ...item.card.lines].join(' · ') : nameOf(entry)}: {item.status === 'problem' ? t(`smartFill.problem_${item.code}`, { ...item.params, name: item.params?.name || t('smartFill.someone') }) : t(`advisor.action_${entry.status}`)}
              </span>
              {entry.undo && <button type="button" disabled={working} onClick={() => void takeBack(entry)} className="min-h-11 shrink-0 px-2 rounded-xl text-sm text-indigo-600 dark:text-indigo-300 underline underline-offset-2 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-indigo-500">{t('common.undo')}</button>}
              <button type="button" aria-label={t('smartFill.remove')} onClick={() => drop(entry.id)} className="h-9 w-9 shrink-0 flex items-center justify-center rounded-full opacity-60 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-indigo-500"><X className="w-3.5 h-3.5" aria-hidden /></button>
            </div>
          );
        })}
        {open.length > 1 && (
          <div role="group" aria-label={t('smartFill.items')} className="flex flex-wrap gap-1.5">
            {open.map((e) => (
              <button key={e.id} type="button" aria-pressed={e === current} disabled={working} onClick={() => setPicked(e.id)} className={cn('max-w-full h-9 px-3 flex items-center gap-1.5 rounded-full text-xs font-bold focus-visible:outline-2 focus-visible:outline-indigo-500', e === current ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300')}>
                <span className="truncate">{nameOf(e)}</span>
                {e.item.status === 'ask' && <CircleHelp className="w-3.5 h-3.5 shrink-0" aria-label={t('smartFill.check')} />}
              </button>
            ))}
          </div>
        )}
        {current && card && (
          <ActionCardView key={current.id} card={{ ...card, status: current.status }} locked={working || busy} onConfirm={() => void confirm(current)} onCancel={() => update(current.id, { status: 'cancelled' })}>
            {current.status === 'pending' && <Notes notes={current.item.notes} />}
            {current.message && <p className="mt-2 text-xs font-bold text-amber-700 dark:text-amber-300">{t(`smartFill.${current.message}`)}</p>}
          </ActionCardView>
        )}
        {current && question && (
          <div key={current.id} className="rounded-2xl ring-1 ring-slate-200 dark:ring-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 text-xs font-bold text-slate-500 dark:text-slate-400 wrap-anywhere">{[current.item.draft.description, current.item.draft.amount && formatCurrency(Number(current.item.draft.amount))].filter(Boolean).join(' · ')}</p>
              <button type="button" disabled={working} aria-label={t('smartFill.remove')} onClick={() => drop(current.id)} className="-mt-2 -mr-3 h-11 w-11 shrink-0 flex items-center justify-center rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-indigo-500">
                <X className="w-4 h-4" aria-hidden />
              </button>
            </div>
            {/* A new question starts with an empty box. */}
            <AskField key={`${question.field}-${question.reason}-${question.said}`} ask={question} draft={current.item.draft} locked={working || busy} onAnswer={(v) => void answer(current, question, v)} />
            <Notes notes={current.item.notes} />
          </div>
        )}
      </div>
      {current ? <div className="h-4" /> : children}
    </div>
  );
}
