// Shared helpers for bill/expense splitting — used by both the Bills page
// (recurring shared bills) and the Transactions page (one-time expense splits).
// Both flows persist to the same `Split` sheet/API; they're told apart by the
// `oneoff:` prefix on a one-time split's `billId` (see isOneOffSplit).
import { generateId, today } from '@/lib/utils';
import { roundCents } from '@/lib/calculations';
import { buildPaymentTxs, payShares, paymentsOf, samePayments, type PaymentPart } from '@/lib/paymentSplit';
import type { Split, Transaction } from '@/types';

// A one-time expense split (e.g. "dinner for the group") has no backing Bill, so
// its `billId` is a synthetic group id tagged with this prefix. Recurring
// shared-bill splits use the actual Bill's id (no prefix). The tag lets each
// surface filter to only its own kind without loading bills or breaking when a
// bill is later deleted.
export const ONEOFF_PREFIX = 'oneoff:';

export function newOneOffGroupId(): string {
  return ONEOFF_PREFIX + generateId();
}

export function isOneOffSplit(s: Split): boolean {
  return s.billId.startsWith(ONEOFF_PREFIX);
}

// Builds the cash-movement transfer for a split's fronted share or its payback.
// It's a `transfer` with an external (empty) counterparty so it shifts the
// account balance WITHOUT counting as income or expense — the same model as
// loans. `cashOut` fronts the other person's share out of the account when you
// pay; `cashIn` returns it when they settle up.
export function buildSplitTx(
  kind: 'cashOut' | 'cashIn',
  amount: number,
  account: string,
  description: string,
  date: string,
): Transaction {
  const out = kind === 'cashOut';
  return {
    id: generateId(),
    date,
    description,
    amount,
    type: 'transfer',
    // Tagged 'Split' (not 'Transfer') so the ledger history shows a distinct
    // split icon/name. It stays a `transfer`, so income/expense math is unaffected.
    category: 'Split',
    account: out ? account : '',
    toAccount: out ? '' : account,
    createdAt: new Date().toISOString(),
  };
}

// ── Ledger → split reconciliation ─────────────────────────────────────────────
// A split caches numbers (`amount`, `repaidAmount`, `settled`) derived from the
// cash rows it created (frontedTxId / settleTxId / repaymentTxIds). Those rows
// can also be edited or deleted from the generic ledger (/api/transactions),
// which doesn't go through /api/splits — so that route reconciles the split
// with these helpers. Each returns the corrected Split, or null when the
// transaction isn't linked to this split / nothing changed.

// Re-derive the settled flag/date from the (possibly new) amount + repaid. A
// legacy row stays settled as long as its full-settle transfer still exists.
function recomputeSettlement(s: Split, amount: number, repaidAmount: number): Split {
  const settled = !!s.settleTxId || (amount > 0 && repaidAmount >= roundCents(amount) - 0.005);
  return {
    ...s,
    amount,
    repaidAmount,
    settled,
    settledDate: settled ? (s.settledDate || today()) : '',
  };
}

// A linked row's amount changed: mirror the change into the split.
export function syncSplitTxAmount(s: Split, original: Transaction, updated: Transaction): Split | null {
  const delta = roundCents(updated.amount - original.amount);
  if (delta === 0) return null;
  if ((s.repaymentTxIds ?? []).includes(updated.id)) {
    return recomputeSettlement(s, s.amount, Math.max(0, roundCents((s.repaidAmount || 0) + delta)));
  }
  // The fronted (or legacy settle) transfer IS the other person's share.
  if ((s.frontedTxId && s.frontedTxId === updated.id) || (s.settleTxId && s.settleTxId === updated.id)) {
    return recomputeSettlement(s, roundCents(updated.amount), s.repaidAmount || 0);
  }
  return null;
}

// A linked row was deleted: back its amount out of the split and unlink it.
export function syncSplitTxRemoval(s: Split, tx: Transaction): Split | null {
  if ((s.repaymentTxIds ?? []).includes(tx.id)) {
    const next = recomputeSettlement(s, s.amount, Math.max(0, roundCents((s.repaidAmount || 0) - tx.amount)));
    return { ...next, repaymentTxIds: (s.repaymentTxIds ?? []).filter((id) => id !== tx.id) };
  }
  if (s.frontedTxId && s.frontedTxId === tx.id) {
    // The fronted cash row is gone but the IOU stands — note-only split.
    return { ...s, frontedTxId: '' };
  }
  if (s.settleTxId && s.settleTxId === tx.id) {
    // The legacy full-settle transfer is gone: their payback never happened.
    return recomputeSettlement({ ...s, settleTxId: '' }, s.amount, s.repaidAmount || 0);
  }
  if (s.myShareTxId && s.myShareTxId === tx.id) {
    // Your own share expense was deleted — unlink it so group-edit doesn't
    // chase a dead row. (No cached number depends on its amount.)
    return { ...s, myShareTxId: '' };
  }
  return null;
}

// ── Editing a whole split group ───────────────────────────────────────────────

export type SplitGroupEdit = {
  /** Current members of the group (same billId + date). */
  originals: Split[];
  /** Everyone who shares it after the edit (amount > 0). Members left out are deleted. */
  members: { contactId: string; name: string; amount: number }[];
  description: string;
  date: string;
  /** The one account it was paid with. Ignored when `payments` is given. */
  account: string;
  /**
   * What each account paid of the whole, everyone's shares together. Needed when several
   * accounts pay after the edit, or did before it (then a single entry = back to one).
   */
  payments?: PaymentPart[];
  category: string;
  /** The user's own share, and its current expense rows (one per account that paid it). */
  myShare: number;
  myRows?: Transaction[];
  frontedDescription: (name: string) => string;
};
export type SplitGroupRequest = { method: 'POST' | 'PUT' | 'DELETE'; path: '/api/transactions' | '/api/splits'; body: unknown };

/** The edit would leave money someone already paid back on a record that no longer fits it. */
export class PaidBackError extends Error {
  constructor(public person: string) { super(`${person} already paid part of this back`); }
}

const paidBack = (s: Split) => (s.settleTxId ? s.amount : s.repaidAmount || 0);

/** The user's own expense rows of a split group: several when several accounts paid that share. */
export function myShareRows(group: Pick<Split, 'myShareTxId'>[], transactions: Transaction[]): Transaction[] {
  const id = group.find((s) => s.myShareTxId)?.myShareTxId;
  const row = id ? transactions.find((x) => x.id === id) : undefined;
  if (!row) return [];
  return row.splitGroupId ? transactions.filter((x) => x.splitGroupId === row.splitGroupId) : [row];
}

/** What each account paid of a whole split group: the user's own rows and everyone's shares. */
export const splitPayments = (group: Split[], myRows: Transaction[]): PaymentPart[] => paymentsOf([...myRows, ...group]);

type Target = { contactId: string; name: string; amount: number; account: string; orig?: Split };

/** Which record each part becomes when `payments` say who paid what. */
function targetsFor(e: SplitGroupEdit, payments: PaymentPart[]): { mine: PaymentPart[]; targets: Target[] } {
  const people = new Map<string, { contactId: string; name: string; amount: number }>();
  for (const m of e.members) people.set(m.contactId, { ...m, amount: roundCents(m.amount + (people.get(m.contactId)?.amount ?? 0)) });
  const list = [...people.values()];
  const recordsOf = (contactId: string) => e.originals.filter((o) => o.contactId === contactId);
  const shares = payShares(roundCents(e.myShare), list.map((p) => p.amount), payments, list.map((p) => {
    const now = recordsOf(p.contactId);
    return now.length && roundCents(now.reduce((s, o) => s + o.amount, 0)) === p.amount ? now : null;
  }));
  const targets = list.flatMap((p, i) => {
    const parts = shares.others[i];
    // The record with paybacks goes first: when one part is left, that is the one to keep.
    const free = recordsOf(p.contactId).sort((a, b) => paidBack(b) - paidBack(a));
    const take = (fits: (o: Split) => boolean) => { const at = free.findIndex(fits); return at < 0 ? undefined : free.splice(at, 1)[0]; };
    const same = parts.map((x) => (parts.length > 1 || free.length < 2 || !paidBack(free[0]) ? take((o) => o.account === x.account) : undefined));
    const out = parts.map((x, k) => ({ contactId: p.contactId, name: p.name, amount: x.amount, account: x.account, orig: same[k] ?? take(() => true) }));
    if (free.some((o) => paidBack(o) > 0) || (parts.length > 1 && out.some((x) => x.orig && paidBack(x.orig) > x.amount + 0.005))) throw new PaidBackError(p.name);
    return out;
  });
  return { mine: shares.mine, targets };
}

/**
 * The write requests, in order, for editing a split group — used by the Transactions
 * page and Nova. The user's own expense is updated / created / deleted first; then
 * each member's record is updated, and the transfer that fronted their share is rebuilt
 * only when something it shows changed. Paybacks are never touched.
 * Throws PaidBackError when new accounts can't be matched with what was paid back.
 */
export function planSplitGroupEdit(e: SplitGroupEdit): SplitGroupRequest[] {
  const { originals, description, date, category } = e;
  const myRows = e.myRows ?? [];
  const mine = roundCents(e.myShare);
  let myParts: PaymentPart[];
  let targets: Target[];
  if (e.payments) ({ mine: myParts, targets } = targetsFor(e, e.payments));
  else {
    // The records of a shared bill can have different accounts. The form shows the first;
    // while the user keeps that one, every record keeps its own.
    const kept = e.account === originals[0]?.account;
    const used = new Set<string>();
    myParts = mine > 0 ? [{ account: kept && myRows[0] ? myRows[0].account : e.account, amount: mine }] : [];
    targets = e.members.map((m) => {
      const orig = originals.find((o) => o.contactId === m.contactId && !used.has(o.id));
      if (orig) used.add(orig.id);
      return { ...m, amount: roundCents(m.amount), account: kept && orig ? orig.account : e.account, orig };
    });
  }

  const requests: SplitGroupRequest[] = [];
  const [row] = myRows;
  const labelsSame = myRows.every((x) => x.description === description && x.category === category && x.date === date);
  let myShareTxId = row?.id ?? '';
  if (!myParts.length) {
    myShareTxId = '';
    if (row) requests.push({ method: 'DELETE', path: '/api/transactions', body: myRows.length > 1 ? { groupId: row.splitGroupId } : { id: row.id } });
  } else if (row && labelsSame && samePayments(paymentsOf(myRows), myParts)) {
    // Nothing about it changed.
  } else if (myRows.length === 1 && myParts.length === 1) {
    const updated: Transaction = { ...row, description, amount: myParts[0].amount, type: 'expense', category, account: myParts[0].account, date };
    requests.push({ method: 'PUT', path: '/api/transactions', body: { original: row, updated } });
  } else {
    const { rows, body } = shareExpense({ date, description, category, ...(row?.tags?.length ? { tags: row.tags } : {}) }, myParts);
    // The first row keeps its id: people who settled up already are linked to it too.
    if (row) rows[0].id = row.id;
    myShareTxId = rows[0].id;
    const replaces = myRows.length > 1 ? { replaceGroupId: row.splitGroupId } : row ? { replaceId: row.id } : null;
    requests.push({ method: 'POST', path: '/api/transactions', body: replaces ? { splits: rows, ...replaces } : body });
  }

  for (const { orig, account, amount, contactId, name } of targets) {
    const front = () => (account ? buildSplitTx('cashOut', amount, account, e.frontedDescription(name), date) : null);
    if (!orig) {
      const tx = front();
      const split = newSplit({ billId: originals[0]?.billId ?? newOneOffGroupId(), billName: description, contactId, contactName: name, amount, category, account, date, frontedTxId: tx?.id ?? '', myShareTxId });
      requests.push({ method: 'POST', path: '/api/splits', body: tx ? { split, tx } : split });
      continue;
    }
    const cashSame = roundCents(orig.amount) === amount && orig.account === account && orig.date === date && orig.billName === description && orig.contactName === name;
    if (cashSame) {
      if (orig.category === category && (orig.myShareTxId ?? '') === myShareTxId) continue;
      requests.push({ method: 'POST', path: '/api/splits', body: { ...orig, category, myShareTxId } });
      continue;
    }
    // A record with an account but no fronted row is note-only on purpose (its cash is booked
    // elsewhere, e.g. a loan payment), so it only gets one when the account itself changes.
    const tx = orig.frontedTxId || orig.account !== account ? front() : null;
    const updated: Split = {
      ...recomputeSettlement(orig, amount, orig.repaidAmount || 0),
      contactName: name, billName: description, account, date, category, frontedTxId: tx?.id ?? '', myShareTxId,
    };
    requests.push({ method: 'PUT', path: '/api/splits', body: { updated, newTx: tx ?? undefined, removeTxId: orig.frontedTxId || undefined } });
  }
  const stays = new Set(targets.map((x) => x.orig?.id));
  for (const o of originals) if (!stays.has(o.id)) requests.push({ method: 'DELETE', path: '/api/splits', body: { id: o.id } });
  return requests;
}

const newSplit = (s: Pick<Split, 'billId' | 'billName' | 'contactId' | 'contactName' | 'amount' | 'category' | 'account' | 'date' | 'frontedTxId' | 'myShareTxId'>): Split =>
  ({ id: generateId(), settled: false, settledDate: '', repaidAmount: 0, repaymentTxIds: [], settleTxId: '', ...s });

/** The user's own share as an expense: one row, or one per account tied together. `body` is what /api/transactions takes. */
function shareExpense(base: Pick<Transaction, 'date' | 'description' | 'category' | 'tags'>, parts: PaymentPart[]): { rows: Transaction[]; body: unknown } {
  const whole = { ...base, type: 'expense' as const, createdAt: new Date().toISOString() };
  if (parts.length > 1) {
    const rows = buildPaymentTxs(whole, parts, generateId(), generateId);
    return { rows, body: { splits: rows } };
  }
  const tx: Transaction = { ...whole, id: generateId(), amount: parts[0].amount, account: parts[0].account };
  return { rows: [tx], body: tx };
}

/**
 * The write requests, in order, for a new one-time split: the user's own share is the only
 * real expense, every other share is fronted (see buildSplitTx) and owed back. An account
 * of '' = note only, no money moves.
 */
export function planSplitExpense(e: {
  description: string;
  date: string;
  category: string;
  myShare: number;
  people: { contactId: string; name: string; amount: number }[];
  /** What each account paid of the whole. */
  payments: PaymentPart[];
  frontedDescription: (name: string) => string;
}): { requests: SplitGroupRequest[]; splits: Split[] } {
  const { description, date, category } = e;
  const { mine, others } = payShares(e.myShare, e.people.map((p) => p.amount), e.payments);
  const own = mine.length ? shareExpense({ date, description, category }, mine) : null;
  const requests: SplitGroupRequest[] = own ? [{ method: 'POST', path: '/api/transactions', body: own.body }] : [];
  const billId = newOneOffGroupId();
  const splits = e.people.flatMap((p, i) => others[i].map(({ account, amount }) => {
    const tx = account ? buildSplitTx('cashOut', amount, account, e.frontedDescription(p.name), date) : null;
    const split = newSplit({ billId, billName: description, contactId: p.contactId, contactName: p.name, amount, category, account, date, frontedTxId: tx?.id ?? '', myShareTxId: own?.rows[0].id ?? '' });
    requests.push({ method: 'POST', path: '/api/splits', body: tx ? { split, tx } : split });
    return split;
  }));
  return { requests, splits };
}

// "Per-person" entry mode (the inverse of computeSplitShares' divide mode): each
// person's amount is typed explicitly and the group TOTAL is the sum, rather than
// a known total being divided. Blank entries count as 0 (no auto-divide). When
// `includeMe` is true your own typed share (`myAmount`) is added to the total and
// returned as `myShare`. `over` is always false — building up from parts can't
// exceed a total that doesn't exist yet.
export function sumPerPersonShares(
  amounts: (number | null)[],
  myAmount: number,
  includeMe: boolean,
): { shares: number[]; total: number; myShare: number; over: boolean } {
  const shares = amounts.map((a) => roundCents(a ?? 0));
  const myShare = includeMe ? roundCents(Math.max(0, myAmount || 0)) : 0;
  const total = roundCents(shares.reduce((s, v) => s + v, 0) + myShare);
  return { shares, total, myShare, over: false };
}

// How much of a split is still owed. Mirrors the loan model: a settled split
// owes nothing; otherwise it's the original share minus what's been paid back
// so far (partial paybacks accumulate in repaidAmount).
export function splitRemaining(s: Split): number {
  return s.settled ? 0 : roundCents(s.amount - (s.repaidAmount || 0));
}

// One bill/expense occurrence with everyone who shares it. Splits are grouped by
// billId + date so a single dinner (many people, same billId & date) collapses
// into one group with a per-person breakdown, while each month's recurring-bill
// payment stays its own group. First-seen order is preserved (callers pre-sort).
export type SplitGroup = { key: string; billName: string; date: string; settledDate: string; total: number; splits: Split[] };

export function groupSplits(list: Split[]): SplitGroup[] {
  const map = new Map<string, SplitGroup>();
  for (const s of list) {
    // Fall back to the split's own id when billId is blank (legacy rows) so
    // unrelated splits never merge into a phantom group.
    const key = `${s.billId || s.id}|${s.date}`;
    let g = map.get(key);
    if (!g) { g = { key, billName: s.billName, date: s.date, settledDate: s.settledDate, total: 0, splits: [] }; map.set(key, g); }
    g.splits.push(s);
    g.total += s.amount;
  }
  return [...map.values()];
}

// Resolves each person's share of a split. `amounts[i]` is that person's typed
// amount, or `null` when their box is left BLANK ("auto"). Blank entries evenly
// divide the remainder (total − the typed amounts) among themselves; when
// `includeMe` is true, you join that auto pool as one extra share. Typed amounts
// are always honored verbatim. Rounding leftovers land on the last auto party
// (you, when included; otherwise the last blank person) so shares sum to exactly
// the total. `myShare` is the part you actually pay (the real expense); `over` is
// true when the typed amounts already exceed the total.
//
// e.g. total 200, typed [50, 70, 35, null]          → shares [50,70,35,45]
//      total 200, typed [50, 70, null, null]         → shares [50,70,40,40]
export function computeSplitShares(
  total: number,
  amounts: (number | null)[],
  includeMe: boolean,
): { shares: number[]; myShare: number; over: boolean } {
  const explicitSum = roundCents(amounts.reduce<number>((s, a) => s + (a ?? 0), 0));
  const blankIdx: number[] = [];
  amounts.forEach((a, i) => { if (a == null) blankIdx.push(i); });
  const autoParties = blankIdx.length + (includeMe ? 1 : 0);
  const remainder = roundCents(total - explicitSum);
  const over = explicitSum > total + 0.005;
  const shares = amounts.map((a) => a ?? 0);
  let myShare: number;

  if (autoParties > 0 && remainder > 0) {
    const per = Math.floor((remainder / autoParties) * 100) / 100;
    // The last auto party absorbs the rounding leftover.
    const absorbed = roundCents(remainder - per * (autoParties - 1));
    if (includeMe) {
      blankIdx.forEach((i) => { shares[i] = per; });
      myShare = absorbed;
    } else {
      blankIdx.forEach((i, k) => { shares[i] = k === blankIdx.length - 1 ? absorbed : per; });
      myShare = 0;
    }
  } else {
    // Nothing left to auto-divide: blank people owe 0 and you cover any leftover.
    blankIdx.forEach((i) => { shares[i] = 0; });
    myShare = roundCents(Math.max(0, total - explicitSum));
  }

  return { shares, myShare, over };
}

// Single smart resolver shared by every split surface (Bills, Split-an-Expense,
// group Loans). The total is OPTIONAL and the intent is inferred from whether
// it's filled in — no mode switch:
//   • Total provided  → it's DIVIDED among people: typed amounts are honored and
//     blank boxes evenly split the remainder (you join that pool when includeMe).
//     This is computeSplitShares; e.g. typing 3 of 4 people's shares auto-fills
//     the 4th, and leaving everyone blank splits the total evenly.
//   • Total blank      → it's SUMMED UP from the parts: each typed amount stands,
//     blanks count as 0, and the total is their sum (plus your `myAmount` when
//     includeMe). This is sumPerPersonShares.
// `total` here is null/≤0 when the field is empty. `myAmount` is your own typed
// share, used only in the summed-up case. The returned `total` is the resolved
// group total either way, so callers don't re-derive it.
export function resolveSplit(
  total: number | null,
  amounts: (number | null)[],
  includeMe: boolean,
  myAmount = 0,
): { shares: number[]; total: number; myShare: number; over: boolean } {
  if (total != null && total > 0) {
    const { shares, myShare, over } = computeSplitShares(total, amounts, includeMe);
    return { shares, total: roundCents(total), myShare, over };
  }
  return sumPerPersonShares(amounts, myAmount, includeMe);
}
