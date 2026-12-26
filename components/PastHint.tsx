'use client';
import { useMemo } from 'react';
import { History } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/context';
import { pastChoiceFor, type PastChoice } from '@/lib/pastChoices';
import { formatCurrency } from '@/lib/utils';
import type { Account, Transaction } from '@/types';

/**
 * "Your usual: Food · Chase · $4.50", under a description as it is typed. Worked out on
 * the device from the user's own past entries (no AI). It offers only fields still in
 * `free`, and changes nothing until it is tapped.
 */
export function PastHint({ description, type, transactions, categories, accounts, free, onUse }: {
  description: string;
  type: 'expense' | 'income';
  transactions: Transaction[];
  categories: string[];
  accounts: Account[];
  /** Fields the user hasn't typed or chosen. */
  free: readonly (keyof PastChoice)[];
  onUse: (choice: Partial<PastChoice>) => void;
}) {
  const { t } = useTranslation();
  const past = useMemo(
    () => pastChoiceFor(description, type, transactions, categories, accounts.filter((a) => a.type !== 'pool').map((a) => a.id)),
    [description, type, transactions, categories, accounts],
  );
  const use = Object.fromEntries(free.filter((k) => past[k]).map((k) => [k, past[k]])) as Partial<PastChoice>;
  const parts = [use.category, use.account && accounts.find((a) => a.id === use.account)?.name, use.amount && formatCurrency(Number(use.amount))].filter(Boolean);
  if (!parts.length) return null;
  return (
    <button type="button" onClick={() => onUse(use)} className="w-full min-h-11 flex items-center gap-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 px-3 py-1.5 text-left text-xs font-medium text-slate-600 dark:text-slate-300 focus-visible:outline-2 focus-visible:outline-indigo-500">
      <History className="w-3.5 h-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" aria-hidden />
      <span className="min-w-0 flex-1 wrap-anywhere">{t('suggest.usual')} <b className="text-slate-900 dark:text-white">{parts.join(' · ')}</b></span>
      <span className="shrink-0 font-bold text-indigo-600 dark:text-indigo-300">{t('suggest.use')}</span>
    </button>
  );
}
