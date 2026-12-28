import { billParticipants, categorySpendInMonth, defaultBillPaymentAmount, denormalizeMonthlyBudget, monthKeysBefore, normalizeMonthlyBudget, sameMerchant } from '@/lib/calculations';
import { fold } from '@/lib/ai/tools';
import { OWNED_CATEGORIES } from '@/lib/ai/links';
import { mergePaymentSplits } from '@/lib/paymentSplit';
import type { Bill, Budget, Transaction } from '@/types';

// One-tap suggestions, worked out from the user's own records on their device (no AI).
// Each is shown only when it is quite sure, and each has a `key` that is stored in the
// settings once the user dismisses it (never with a "|": the sheet separates them by it). (Repeating charges that aren't tracked yet are
// suggested by the Subscriptions page itself: detectSubscriptions.)

export const MAX_SUGGESTIONS = 2;

const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export type CategoryFix = { key: string; description: string; category: string; ids: string[] };

/** Expenses left in "Other" whose merchant the user has given the same category at least 3 times, and almost never another. */
export function findCategoryFixes(transactions: Transaction[], categories: string[], skip: ReadonlySet<string> = new Set()): CategoryFix[] {
  const groups = new Map<string, Transaction[]>();
  for (const x of transactions) {
    const key = x.type === 'expense' && !OWNED_CATEGORIES.has(x.category) ? fold(x.description) : '';
    if (key) groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  const out: CategoryFix[] = [];
  for (const [key, rows] of groups) {
    const other = rows.filter((x) => x.category === 'Other' && !skip.has(x.id));
    if (!other.length) continue;
    const known = mergePaymentSplits(rows).filter((x) => x.category && x.category !== 'Other');
    const counts = new Map<string, number>();
    for (const x of known) counts.set(x.category, (counts.get(x.category) ?? 0) + 1);
    const [category, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (n < 3 || n < known.length * 0.8 || !categories.includes(category)) continue;
    out.push({ key: `cat:${key.replace(/\|/g, '')}`, description: other[0].description, category, ids: other.map((x) => x.id) });
  }
  return out.sort((a, b) => b.ids.length - a.ids.length);
}

export type PaidBill = { key: string; bill: Bill; tx: Transaction };

/**
 * Active bills with an expense of the same name, within 5% of the amount and 5 days of
 * the due date. Left out because they can't be told for sure: weekly bills (the next one
 * is as close), shared and loan bills (marking them paid records more than a date), and
 * two bills or two expenses that fit each other equally.
 */
export function findPaidBills(bills: Bill[], transactions: Transaction[], today: string): PaidBill[] {
  const fits = (b: Bill, x: Transaction) => {
    const due = defaultBillPaymentAmount(b);
    return x.type === 'expense' && !OWNED_CATEGORIES.has(x.category) && x.date <= today && sameMerchant(b.name, x.description)
      && Math.abs(x.amount - due) <= due * 0.05 + 0.001 && Math.abs(dayNumber(x.date) - dayNumber(b.nextDue)) <= 5;
  };
  const purchases = mergePaymentSplits(transactions);
  const open = bills.filter((b) => b.isActive && b.frequency !== 'weekly' && isDate(b.nextDue) && b.amount > 0 && !b.loanAccountId && !billParticipants(b).length);
  const out: PaidBill[] = [];
  for (const bill of open) {
    const hits = purchases.filter((x) => isDate(x.date) && fits(bill, x));
    if (hits.length !== 1 || open.some((b) => b !== bill && fits(b, hits[0]))) continue;
    out.push({ key: `bill:${bill.id}:${bill.nextDue}`, bill, tx: hits[0] });
  }
  return out.sort((a, b) => a.bill.nextDue.localeCompare(b.bill.nextDue));
}

export type BudgetRaise = { key: string; budget: Budget; monthsOver: number; /** In the budget's own period. */ amount: number };

/** Budgets that were too small in at least 2 of the last 3 full months, with one that fits the middle month. */
export function findTightBudgets(budgets: Budget[], transactions: Transaction[], now: Date): BudgetRaise[] {
  const months = monthKeysBefore(now, 3);
  const out: BudgetRaise[] = [];
  for (const budget of budgets) {
    const limit = normalizeMonthlyBudget(budget.amount, budget.period);
    if (!(limit > 0)) continue;
    const spent = months.map((k) => categorySpendInMonth(transactions, budget.category, k)).sort((a, b) => a - b);
    const monthsOver = spent.filter((x) => x > limit + 0.005).length;
    if (monthsOver < 2) continue;
    const amount = Math.ceil(denormalizeMonthlyBudget(spent[1], budget.period) / 5) * 5;
    if (amount > budget.amount) out.push({ key: `budget:${budget.id}:${budget.amount}`, budget, monthsOver, amount });
  }
  return out.sort((a, b) => b.monthsOver - a.monthsOver || b.amount - b.budget.amount - (a.amount - a.budget.amount));
}
