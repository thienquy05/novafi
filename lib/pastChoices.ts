import { fold } from '@/lib/ai/tools';
import { OWNED_CATEGORIES } from '@/lib/ai/links';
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
  const rows = transactions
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
