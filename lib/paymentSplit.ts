import type { Transaction } from '@/types';

// ── Split payment ─────────────────────────────────────────────────────────────
// One purchase paid with several accounts ("half cash, half card"). Each account gets
// its own ordinary row, and the rows share a `splitGroupId`, so every balance, budget
// and report stays right without knowing about it. The ledger shows them as one entry.
// This module only holds the pure logic. It imports no other lib module, so that
// lib/calculations.ts can use it too.
//
// Not the same as a category split (lib/tx-split.ts: one account, several categories)
// or a people split (lib/splits.ts: someone owes you).

/** What one account paid. */
export type PaymentPart = { account: string; amount: number };
/** The same in a form. A blank amount = an equal part of what the others leave. */
export type PaymentRow = { id: string; account: string; amount: string };

const cents = (n: number) => Math.round(n * 100);

export const newPaymentRow = (id: string, account = '', amount = ''): PaymentRow => ({ id, account, amount });

export type PaymentIssue =
  | 'total' // no total yet
  | 'account' // a row has no account
  | 'same' // the same account twice
  | 'zero' // a row pays nothing
  | 'sum'; // the rows don't add up to the total

/**
 * What each row pays of `total`: a typed amount as typed, blanks an equal part of the
 * rest (odd cents to the first ones). `left` is what nobody pays yet (negative = too much).
 * `parts` can only be saved when `issue` is null.
 */
export function resolvePayments(total: number, rows: Pick<PaymentRow, 'account' | 'amount'>[]): { parts: PaymentPart[]; left: number; issue: PaymentIssue | null } {
  const given = rows.map((r) => {
    if (r.amount.trim() === '') return null;
    const n = parseFloat(r.amount);
    return Number.isFinite(n) && n > 0 ? cents(n) : 0;
  });
  const whole = Number.isFinite(total) && total > 0 ? cents(total) : 0;
  let left = whole - given.reduce<number>((s, x) => s + (x ?? 0), 0);
  const blanks = given.filter((x) => x === null).length;
  const rest = Math.max(0, left);
  let k = 0;
  const paid = given.map((x) => x ?? Math.floor(rest / blanks) + (k++ < rest % blanks ? 1 : 0));
  if (blanks && left > 0) left = 0;
  const parts = rows.map((r, i) => ({ account: r.account, amount: paid[i] / 100 }));
  const issue: PaymentIssue | null = !whole ? 'total'
    : rows.length < 2 || rows.some((r) => !r.account) ? 'account'
    : new Set(rows.map((r) => r.account)).size < rows.length ? 'same'
    : left !== 0 ? 'sum'
    : paid.some((x) => x <= 0) ? 'zero'
    : null;
  return { parts, left: left / 100, issue };
}

/** Form rows for payments already saved. */
export const paymentRows = (parts: PaymentPart[], genId: () => string): PaymentRow[] => parts.map((p) => newPaymentRow(genId(), p.account, p.amount.toFixed(2)));

/** The rows of a purchase paid with several accounts: `base` once per account, tied together by `groupId`. */
export function buildPaymentTxs(base: Omit<Transaction, 'id' | 'amount' | 'account' | 'splitGroupId'>, parts: PaymentPart[], groupId: string, genId: () => string): Transaction[] {
  return parts.map((p) => ({ ...base, id: genId(), amount: p.amount, account: p.account, splitGroupId: groupId }));
}

/**
 * Share the payments out over the things they pay for (my share and the others', interest
 * and principal, …), in order: the first item takes from the first account until one of
 * them is used up. To the cent, and with as few rows as possible.
 */
export function spreadPayments(amounts: number[], payments: PaymentPart[]): PaymentPart[][] {
  const pots = payments.map((p) => ({ account: p.account, left: cents(p.amount) }));
  return amounts.map((amount) => {
    let need = cents(amount);
    const out: PaymentPart[] = [];
    for (const pot of pots) {
      const take = Math.min(need, pot.left);
      if (take <= 0) continue;
      pot.left -= take;
      need -= take;
      out.push({ account: pot.account, amount: take / 100 });
    }
    return out;
  });
}

/**
 * Who shares a bill, against the accounts that paid it (the totals must match): each other
 * person's part comes from ONE account whenever one still has enough, because a part from two
 * accounts means two things they owe. The user's own part takes whatever is left.
 * `kept[i]` = how that person's part is recorded now; it stays that way if it still fits.
 */
export function payShares(mine: number, others: number[], payments: PaymentPart[], kept: (PaymentPart[] | null)[] = []): { mine: PaymentPart[]; others: PaymentPart[][] } {
  const pots = payments.map((p) => ({ account: p.account, left: cents(p.amount) }));
  const potOf = (account: string) => pots.find((p) => p.account === account);
  const out: PaymentPart[][] = others.map(() => []);
  const open: number[] = [];
  others.forEach((_, i) => {
    const now = kept[i]?.length ? paymentsOf(kept[i]) : null;
    if (!now || !now.every((x) => (potOf(x.account)?.left ?? 0) >= cents(x.amount))) { open.push(i); return; }
    for (const x of now) potOf(x.account)!.left -= cents(x.amount);
    out[i] = now;
  });
  // The biggest parts first, each from the account it fits most tightly.
  for (const i of open.sort((a, b) => others[b] - others[a])) {
    let need = cents(others[i]);
    const bySize = [...pots].sort((a, b) => a.left - b.left);
    const fits = bySize.find((p) => p.left >= need);
    for (const pot of fits ? [fits] : bySize.reverse()) {
      const take = Math.min(need, pot.left);
      if (take <= 0) continue;
      pot.left -= take;
      need -= take;
      out[i].push({ account: pot.account, amount: take / 100 });
    }
  }
  return { mine: spreadPayments([mine], pots.map((p) => ({ account: p.account, amount: p.left / 100 })))[0], others: out };
}

/** What each account paid over some rows, in row order. */
export function paymentsOf(rows: Pick<Transaction, 'account' | 'amount'>[]): PaymentPart[] {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(r.account, (sums.get(r.account) ?? 0) + cents(r.amount));
  return [...sums].map(([account, c]) => ({ account, amount: c / 100 }));
}

export const samePayments = (a: PaymentPart[], b: PaymentPart[]) =>
  a.length === b.length && a.every((x) => b.some((y) => y.account === x.account && cents(y.amount) === cents(x.amount)));

export const paidWithSeveral = (rows: Pick<Transaction, 'account'>[]) => new Set(rows.map((r) => r.account)).size > 1;

/** A group tab's spending has its own prefix: its rows are changed on the Group tabs page only. */
export const TAB_GROUP_PREFIX = 'tab:';
export const isTabGroup = (splitGroupId?: string) => !!splitGroupId?.startsWith(TAB_GROUP_PREFIX);

/** An ordinary purchase paid with several accounts, which the expense form can open and save as one. */
export function isPaymentSplit(rows: Transaction[]): boolean {
  return rows.length > 1 && paidWithSeveral(rows) && !isTabGroup(rows[0].splitGroupId)
    && rows.every((r) => r.type === 'expense' && r.category === rows[0].category && r.description === rows[0].description);
}

/** Every row of the split payment `tx` belongs to, or null when it isn't part of one. */
export function paymentGroupOf(tx: Transaction, transactions: Transaction[]): Transaction[] | null {
  if (!tx.splitGroupId) return null;
  const rows = transactions.filter((x) => x.splitGroupId === tx.splitGroupId);
  return isPaymentSplit(rows) ? rows : null;
}

/**
 * The ledger with each split payment back as ONE purchase of the full amount, for whatever
 * counts purchases or looks at their usual size. The merged row keeps the first id and
 * has no `account`, because no single one paid. Never save these rows.
 */
export function mergePaymentSplits(transactions: Transaction[]): Transaction[] {
  const groups = new Map<string, Transaction[]>();
  for (const x of transactions) if (x.splitGroupId) groups.set(x.splitGroupId, [...(groups.get(x.splitGroupId) ?? []), x]);
  const several = new Set([...groups].filter(([, rows]) => rows.length > 1 && paidWithSeveral(rows)).map(([id]) => id));
  if (!several.size) return transactions;
  const at = new Map<string, number>();
  const out: Transaction[] = [];
  for (const x of transactions) {
    if (!x.splitGroupId || !several.has(x.splitGroupId)) { out.push(x); continue; }
    const key = [x.splitGroupId, x.type, x.category, x.toAccount ?? '', x.description].join('\n');
    const i = at.get(key);
    if (i === undefined) { at.set(key, out.length); out.push(x); continue; }
    out[i] = { ...out[i], amount: (cents(out[i].amount) + cents(x.amount)) / 100, account: out[i].account === x.account ? x.account : '' };
  }
  return out;
}

/** Rows made for one account, paid with several instead: each row once per account that pays part of it, all tied together. */
export function payRowsWith(rows: Transaction[], payments: PaymentPart[], groupId: string, genId: () => string): Transaction[] {
  const parts = spreadPayments(rows.map((r) => r.amount), payments);
  return rows.flatMap((r, i) => parts[i].map((p) => ({ ...r, id: genId(), amount: p.amount, account: p.account, splitGroupId: groupId })));
}
