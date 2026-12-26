'use client';
import { useRef, useState } from 'react';
import { Lightbulb, Loader2, X } from 'lucide-react';
import { ActionCardView } from '@/components/ActionCardView';
import type { ActionStatus } from '@/lib/ai/shared';
import { runAction, undoAction } from '@/lib/client/runAction';
import { useTranslation } from '@/lib/i18n/context';
import type { FillCard } from '@/lib/smartFill';
import { MAX_SUGGESTIONS } from '@/lib/suggestions';
import { useToast } from '@/lib/toast';

export type Suggestion = {
  key: string;
  text: string;
  action: string;
} & ({ /** Opens a confirm card for this change. */ plan: { tool: string; input: unknown } } | { /** Opens a filled form. */ onOpen: () => void });

/** At most two one-tap suggestions. Nothing is saved without the card's Confirm or the form's Save. */
export function Suggestions({ items, dismissed, onDismiss, onSaved }: {
  items: Suggestion[];
  /** null = not known yet, so nothing is shown. */
  dismissed: string[] | null;
  onDismiss: (key: string) => void;
  onSaved?: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [open, setOpen] = useState<{ key: string; card: FillCard; status: ActionStatus } | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const busy = useRef(false);

  const shown = dismissed ? items.filter((s) => !dismissed.includes(s.key)).slice(0, MAX_SUGGESTIONS) : [];

  async function prepare(key: string, plan: { tool: string; input: unknown }) {
    if (busy.current) return;
    busy.current = true;
    setLoading(key);
    try {
      const res = await fetch('/api/advisor/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(plan) });
      const data = (await res.json().catch(() => null)) as { card?: FillCard } | null;
      if (!res.ok || !data?.card) throw new Error();
      setOpen({ key, card: data.card, status: 'pending' });
    } catch {
      toast(t('suggest.failed'), 'error');
    } finally {
      busy.current = false;
      setLoading(null);
    }
  }

  async function confirm() {
    if (!open || busy.current) return;
    busy.current = true;
    setOpen({ ...open, status: 'running' });
    const { status, undo } = await runAction(open.card);
    busy.current = false;
    if (status !== 'done') {
      setOpen({ ...open, status });
      onSaved?.(); // the data moved, or it isn't known what was saved: show what is really there
      return;
    }
    setOpen(null);
    toast(open.card.title, 'success', undo && {
      label: t('common.undo'),
      onClick: () => { void undoAction(undo).then((s) => { if (s === 'done') toast(t('advisor.action_undone'), 'success'); else toast(t('advisor.undoFailed'), 'error'); onSaved?.(); }); },
    });
    onSaved?.();
  }

  if (!shown.length && !open) return null;
  return (
    <section aria-label={t('suggest.title')} className="space-y-2">
      {open && !shown.some((s) => s.key === open.key) && <ActionCardView card={{ ...open.card, status: open.status }} locked={open.status !== 'pending'} onConfirm={() => void confirm()} onCancel={() => setOpen(null)} />}
      {shown.map((s) => (open?.key === s.key ? (
        <ActionCardView key={s.key} card={{ ...open.card, status: open.status }} locked={open.status !== 'pending'} onConfirm={() => void confirm()} onCancel={() => setOpen(null)} />
      ) : (
        <div key={s.key} className="flex items-center gap-2 rounded-2xl border border-indigo-100 dark:border-indigo-800/60 bg-indigo-50/60 dark:bg-indigo-950/30 pl-3.5 pr-1 py-1">
          <Lightbulb className="w-4 h-4 shrink-0 text-indigo-500 dark:text-indigo-400" aria-hidden />
          <p className="min-w-0 flex-1 py-1.5 text-[13px] font-medium leading-snug text-slate-700 dark:text-slate-200 wrap-anywhere">{s.text}</p>
          <button type="button" disabled={loading !== null || open?.status === 'running'} onClick={() => ('plan' in s ? void prepare(s.key, s.plan) : s.onOpen())} className="min-h-11 shrink-0 px-2 rounded-xl text-sm font-bold text-indigo-600 dark:text-indigo-300 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-indigo-500">
            {loading === s.key ? <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-label={s.action} /> : s.action}
          </button>
          <button type="button" aria-label={`${t('suggest.dismiss')}: ${s.text}`} onClick={() => onDismiss(s.key)} className="h-11 w-9 shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-indigo-500">
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>
      )))}
    </section>
  );
}
