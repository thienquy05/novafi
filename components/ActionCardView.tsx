'use client';
import type { ReactNode } from 'react';
import { AlertTriangle, Ban, Check, Loader2 } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/context';
import { cn } from '@/lib/utils';
import type { ActionCard, ActionStatus } from '@/lib/ai/shared';

/**
 * A planned change waiting for the user's OK, then how saving it went. Shared by Nova's
 * chat and Smart Fill; `children` (e.g. "please check" notes) sit above the buttons.
 */
export function ActionCardView({ card, locked, onConfirm, onCancel, onUndo, children }: { card: Pick<ActionCard, 'title' | 'lines' | 'status'>; locked: boolean; onConfirm: () => void; onCancel: () => void; /** Shown on a saved card. */ onUndo?: () => void; children?: ReactNode }) {
  const { t } = useTranslation();
  const tone: Record<ActionStatus, string> = {
    pending: 'ring-indigo-200 dark:ring-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30',
    queued: 'ring-slate-200 dark:ring-slate-700 bg-white dark:bg-slate-800',
    running: 'ring-slate-200 dark:ring-slate-700 bg-white dark:bg-slate-800',
    done: 'ring-emerald-200 dark:ring-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30',
    failed: 'ring-rose-200 dark:ring-rose-800 bg-rose-50/60 dark:bg-rose-950/30',
    unsaved: 'ring-amber-200 dark:ring-amber-800 bg-amber-50/60 dark:bg-amber-950/30',
    changed: 'ring-amber-200 dark:ring-amber-800 bg-amber-50/60 dark:bg-amber-950/30',
    cancelled: 'ring-slate-200 dark:ring-slate-700 bg-slate-50 dark:bg-slate-800/60 opacity-75',
    replaced: 'ring-slate-200 dark:ring-slate-700 bg-slate-50 dark:bg-slate-800/60 opacity-75',
    undone: 'ring-slate-200 dark:ring-slate-700 bg-slate-50 dark:bg-slate-800/60 opacity-75',
  };
  return (
    <div className={cn('rounded-2xl ring-1 px-4 py-3 text-[13px] leading-relaxed', tone[card.status])}>
      <p className="font-bold text-slate-900 dark:text-white wrap-anywhere">{card.title}</p>
      <ul className="mt-1.5 space-y-1 text-slate-600 dark:text-slate-300">
        {card.lines.map((line, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-[7px] w-1 h-1 rounded-full bg-slate-400 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{line}</span>
          </li>
        ))}
      </ul>
      {children}
      <div className="mt-2.5" aria-live="polite">
        {card.status === 'pending' ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onConfirm} disabled={locked} className="min-h-11 disabled:opacity-50 px-4 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
              {t('advisor.actionConfirm')}
            </button>
            <button type="button" onClick={onCancel} disabled={locked} className="min-h-11 disabled:opacity-50 px-4 rounded-xl bg-white dark:bg-slate-800 ring-1 ring-slate-200 dark:ring-slate-600 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-500">
              {t('advisor.actionCancel')}
            </button>
            <span className="text-xs text-slate-500 dark:text-slate-400 wrap-anywhere">{t('advisor.actionWaiting')}</span>
          </div>
        ) : (
          <p className={cn('flex items-center gap-1.5 text-xs font-bold wrap-anywhere', {
            'text-slate-500 dark:text-slate-400': card.status === 'running' || card.status === 'queued' || card.status === 'cancelled' || card.status === 'replaced' || card.status === 'undone',
            'text-emerald-700 dark:text-emerald-300': card.status === 'done',
            'text-rose-700 dark:text-rose-300': card.status === 'failed',
            'text-amber-700 dark:text-amber-300': card.status === 'changed' || card.status === 'unsaved',
          })}>
            {(card.status === 'running' || card.status === 'queued') && <Loader2 className="w-3.5 h-3.5 shrink-0 motion-safe:animate-spin" />}
            {card.status === 'done' && <Check className="w-3.5 h-3.5 shrink-0" />}
            {(card.status === 'failed' || card.status === 'changed' || card.status === 'unsaved') && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
            {(card.status === 'cancelled' || card.status === 'replaced' || card.status === 'undone') && <Ban className="w-3.5 h-3.5 shrink-0" />}
            {t(`advisor.action_${card.status}`)}
            {card.status === 'done' && onUndo && (
              <button type="button" onClick={onUndo} disabled={locked} className="-my-2 ml-auto min-h-11 px-3 rounded-xl text-sm font-bold text-indigo-600 dark:text-indigo-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-indigo-500">{t('common.undo')}</button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
