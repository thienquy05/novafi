import { fold } from '@/lib/ai/tools';
import { OWNED_CATEGORIES } from '@/lib/ai/links';
import { mergePaymentSplits } from '@/lib/paymentSplit';
import type { Transaction } from '@/types';

const LOOK_BACK = 10;

/**
 * The category the user normally gives this exact description (accents and case
 * ignored): the one on more than half of its latest rows. Null when there is no such
 * habit. "Shell" never borrows from "Shell Cafe" — only the same words count.
 */
export function pastCategoryFor(description: string, type: 'expense' | 'income', transactions: Transaction[], allowed: string[]): string | null {
  const key = fold(description);
  if (!key) return null;
  const rows = mergePaymentSplits(transactions)
    .filter((x) => x.type === type && !OWNED_CATEGORIES.has(x.category) && fold(x.description) === key)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, LOOK_BACK);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
  for (const [category, n] of counts) {
    if (n * 2 > rows.length && allowed.includes(category) && category !== 'Other' && category !== 'Other Income') return category;
  }
  return null;
}

export type PastChoice = { category: string; account: string; amount: string };

/** The one value on more than half of the rows, and on at least two of them. '' when there is no such habit. */
function usual(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  for (const [v, n] of counts) if (v && n >= 2 && n * 2 > values.length) return v;
  return '';
}

/** What the user normally picks for this exact description: category, account and amount, each '' unless it is a clear habit. */
export function pastChoiceFor(description: string, type: 'expense' | 'income', transactions: Transaction[], categories: string[], accountIds: string[]): PastChoice {
  const key = fold(description);
  if (!key) return { category: '', account: '', amount: '' };
  const rows = mergePaymentSplits(transactions)
    .filter((x) => x.type === type && !OWNED_CATEGORIES.has(x.category) && fold(x.description) === key)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, LOOK_BACK);
  const account = usual(rows.map((r) => r.account));
  return {
    category: pastCategoryFor(description, type, transactions, categories) ?? '',
    account: accountIds.includes(account) ? account : '',
    amount: usual(rows.map((r) => (r.amount > 0 ? String(r.amount) : ''))),
  };
}
