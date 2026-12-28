import type { Funding, FundingContribution, FundingParticipant, FundingReimbursement, FundingRepayment, Transaction } from '@/types';
import { generateId } from './utils';
import { roundCents } from './calculations';
import { TAB_GROUP_PREFIX, paymentsOf, samePayments, spreadPayments, type PaymentPart } from './paymentSplit';

// Pure helpers for the Funding (virtual group money pool) feature.
//   • The pool is virtual: a budget number, not cash parked in an account.
//   • A spend is charged to a real account you pick. Only the user's share is an
//     `expense`; the rest leaves that account as a `transfer` to an empty
//     destination (fronting the group's money) so it isn't counted as spending.
//   • A repayment is a participant paying you back: a `transfer` INTO one of your
//     accounts tagged 'FundingRepay', so it lands as neither income nor debt.
//   • The user's own pledge is existing money, so it creates no cash row.
//   • A REAL pool's spend can be paid with another account/card; the pool pays
//     that account back later (a `transfer` pool account → that account, tagged
//     'FundingReimburse'), so until then it shows as owed back. If the user had
//     already moved the money, it is only marked (`noTransfer`): no row at all.

// Repayment rows carry their own category so they're excluded from the
// "funding held for others" net-worth adjustment (which only looks at 'Funding').
export const FUNDING_REPAY_CATEGORY = 'FundingRepay';
// A real pool paying back the account/card a spend was charged to. Moves money
// between two of your own accounts, so it's neither spending nor income.
export const FUNDING_REIMBURSE_CATEGORY = 'FundingReimburse';

// Single shared round-to-cents (lib/calculations.ts) so funding math can never
// round a cent differently from bills/loans/splits.
const round = roundCents;

export function othersContribution(participants: FundingParticipant[]): number {
  return round(participants.filter((p) => !p.isMe).reduce((s, p) => s + (p.contributed || 0), 0));
}

export function myContribution(participants: FundingParticipant[]): number {
  return round(participants.filter((p) => p.isMe).reduce((s, p) => s + (p.contributed || 0), 0));
}

export function totalContribution(participants: FundingParticipant[]): number {
  return round(participants.reduce((s, p) => s + (p.contributed || 0), 0));
}

export function poolRemaining(f: Pick<Funding, 'totalContributed' | 'spent'>): number {
  return round(f.totalContributed - f.spent);
}

// ── Open tab (auto-split) ─────────────────────────────────────────────────────
// For an `autoSplit` virtual tab nobody pledges upfront. Every spend is split across
// the group: the host's own slice is the spend's `myShare`, and the rest is divided
// equally among the other people and ADDED to their `contributed` — which is exactly
// what `participantOwed` already subtracts paybacks from. So the owed math, paybacks,
// receivables and the dashboard widget all keep working unchanged.

/** Split `total` into `n` cent-exact shares (any remainder cents go to the first people). Negative totals split too. */
export function splitCents(total: number, n: number): number[] {
  if (n <= 0) return [];
  const cents = Math.round(Math.abs(total) * 100);
  const sign = total < 0 ? -1 : 1;
  const base = Math.floor(cents / n);
  const extra = cents - base * n;
  return Array.from({ length: n }, (_, i) => (sign * (base + (i < extra ? 1 : 0))) / 100);
}

/** The host's equal slice of a bill: amount ÷ everyone in the tab (0 when the host isn't in it). */
export function defaultMyShare(f: Pick<Funding, 'participants'>, amount: number): number {
  if (!f.participants.some((p) => p.isMe)) return 0;
  return round(splitCents(amount, f.participants.length)[0] ?? 0);
}

/**
 * Move an auto-split tab's running shares by a change in the others' portion
 * (`dOthers`, split equally among the non-me people) and in the host's portion
 * (`dMine`). Shares never go below 0; `totalContributed` is re-summed.
 */
export function shiftAutoSplit(f: Funding, dOthers: number, dMine: number): Funding {
  const others = f.participants.filter((p) => !p.isMe);
  const shares = splitCents(dOthers, others.length);
  let i = 0;
  const participants = f.participants.map((p) => ({
    ...p,
    contributed: Math.max(0, round(p.contributed + (p.isMe ? dMine : (shares[i++] ?? 0)))),
  }));
  return { ...f, participants, totalContributed: totalContribution(participants) };
}

/**
 * Who pays what of one bill when some parts are given: a number is that person's part
 * (0 = not part of this bill), null = an equal part of what the others leave. `left` is
 * what nobody pays yet (negative = the parts are more than the bill); only 0 can be saved.
 */
export function fillShares(amount: number, given: (number | null)[]): { shares: number[]; sum: number; left: number } {
  const sum = round(given.reduce<number>((s, x) => s + (x ?? 0), 0));
  const rest = round(amount - sum);
  const blanks = given.filter((x) => x == null).length;
  const parts = splitCents(Math.max(0, rest), blanks);
  return { shares: given.map((x) => x ?? parts.shift() ?? 0), sum, left: blanks && rest > 0 ? 0 : rest };
}

// ── Custom shares of one open-tab spend ───────────────────────────────────────
// A spend is split equally unless it carries its own `spendShares` entry. Keeping
// who-pays-what per spend lets a later edit or delete take back exactly what that
// spend added to each person.

export const shareKey = (p: FundingParticipant) => p.id || p.name;
const nonMe = (f: Pick<Funding, 'participants'>) => f.participants.filter((p) => !p.isMe);

/** What each other person (roster order) pays of a spend whose others' portion is `othersTotal`. */
export function spendOtherShares(f: Pick<Funding, 'participants' | 'spendShares'>, spendKey: string, othersTotal: number): number[] {
  const others = nonMe(f);
  const stored = f.spendShares?.[spendKey];
  const weights = others.map((p) => stored?.[shareKey(p)] ?? 0);
  // Scales with the bill when its amount changed; otherwise returns the stored amounts as they are.
  return stored && weights.some((w) => w > 0) ? allocateCents(othersTotal, weights) : splitCents(othersTotal, others.length);
}

export const hasCustomShares = (f: Pick<Funding, 'spendShares'>, spendKey: string) => !!f.spendShares?.[spendKey];

/** Move an open tab's running shares from one version of a spend to the next (null = no spend). `custom` = the next version's own per-person amounts. */
function moveSpendShares(
  f: Funding,
  prev: { key: string; others: number; mine: number } | null,
  next: { key: string; others: number; mine: number; custom?: number[] } | null,
): Funding {
  const wasCustom = !!prev && hasCustomShares(f, prev.key);
  const custom = next?.custom ?? (wasCustom && next ? spendOtherShares(f, prev!.key, next.others) : undefined);
  const spendShares = { ...f.spendShares };
  if (prev) delete spendShares[prev.key];
  if (next && custom) spendShares[next.key] = Object.fromEntries(nonMe(f).map((p, i) => [shareKey(p), custom[i]]));
  const base: Funding = { ...f, spendShares: Object.keys(spendShares).length ? spendShares : undefined };
  const dMine = round((next?.mine ?? 0) - (prev?.mine ?? 0));
  if (!wasCustom && !custom) return shiftAutoSplit(base, (next?.others ?? 0) - (prev?.others ?? 0), dMine);
  const before = prev ? spendOtherShares(f, prev.key, prev.others) : [];
  const after = next ? custom ?? splitCents(next.others, nonMe(f).length) : [];
  let i = 0;
  const participants = base.participants.map((p) => {
    const d = p.isMe ? dMine : (after[i] ?? 0) - (before[i++] ?? 0);
    return { ...p, contributed: Math.max(0, round(p.contributed + d)) };
  });
  return { ...base, participants, totalContributed: totalContribution(participants) };
}

// ── Repayment / settle-up math ────────────────────────────────────────────────
// Each NON-me participant pledged `contributed`; what they still owe you is that
// pledge minus everything they've paid back. The "me" row is the user's own money
// and is never owed. Numbers can't go below 0 (an over-payment just settles them).

// A payback belongs to a participant by stable id when both carry one (so it stays
// attached through a rename), falling back to the display name for legacy rows
// written before ids existed.
export function repaymentBelongsTo(r: FundingRepayment, p: FundingParticipant): boolean {
  if (r.participantId && p.id) return r.participantId === p.id;
  return r.participant === p.name;
}

export function participantRepaid(repayments: FundingRepayment[], p: FundingParticipant): number {
  return round(repayments.filter((r) => repaymentBelongsTo(r, p)).reduce((s, r) => s + (r.amount || 0), 0));
}

export function participantOwed(p: FundingParticipant, repayments: FundingRepayment[]): number {
  if (p.isMe) return 0;
  return Math.max(0, round((p.contributed || 0) - participantRepaid(repayments, p)));
}

export function totalRepaid(repayments: FundingRepayment[]): number {
  return round(repayments.reduce((s, r) => s + (r.amount || 0), 0));
}

// What the group still owes you across everyone (0 once fully settled).
export function totalOwed(f: Pick<Funding, 'participants' | 'repayments'>): number {
  return round(f.participants.reduce((s, p) => s + participantOwed(p, f.repayments), 0));
}

// A pool is "fully settled" once at least one OTHER person actually pledged money
// and nobody owes you anything anymore. The first clause matters: a solo pool (only
// the "me" row) owes nothing from the start, and we don't want to auto-archive that.
// Used to auto-archive on the final payback.
export function isFullySettled(f: Pick<Funding, 'participants' | 'repayments'>): boolean {
  const someoneOwedYou = f.participants.some((p) => !p.isMe && (p.contributed || 0) > 0);
  return someoneOwedYou && totalOwed(f) === 0;
}

// The transfer that brings OTHERS' cash into the holding account (not income).
// Returns null when nobody else contributed (nothing to move).
export function buildContributionTx(
  account: string,
  othersTotal: number,
  description: string,
  date: string,
): Transaction | null {
  if (!(othersTotal > 0) || !account) return null;
  return {
    id: generateId(),
    date,
    description,
    amount: round(othersTotal),
    type: 'transfer',
    category: 'Funding',
    account: '',
    toAccount: account,
    createdAt: new Date().toISOString(),
  };
}

// ── Editing a virtual pool (people / pledges / description) ─────────────────────
// Virtual-pool pledges are just numbers — changing them moves no cash. The only
// cash rows tied to participants are:
//   • a REMOVED participant's paybacks → reversed (their cash leaves your account),
//     and dropped from the pool, so the edit is fully reversible and consistent.
//   • the legacy upfront others'-contribution row (`contributionTxId`, only on old
//     pools that fronted others' cash) → rebuilt to the new others' total so the
//     held cash stays in sync; reversed outright when nobody else is left.
// Spends are charged to real accounts independent of the roster, so they're untouched.
//
// `keptRename` maps each SURVIVING participant's old display name → its new name
// (unchanged names map to themselves); any old participant absent from it was removed.
// A kept participant's paybacks follow the rename — their stored name is updated and
// their `participantId` (re)linked to the surviving participant — so renaming never
// detaches a payback. Returns the corrected pool plus the rows to add / reverse.
export function planVirtualPoolEdit(
  f: Funding,
  newParticipants: FundingParticipant[],
  description: string,
  transactions: Transaction[],
  keptRename: Record<string, string>,
): { funding: Funding; addTxs: Transaction[]; removeTxIds: string[] } {
  const newByName = new Map(newParticipants.map((p) => [p.name, p]));
  const removeTxIds: string[] = [];
  const repayments: FundingRepayment[] = [];
  for (const r of f.repayments) {
    const newName = keptRename[r.participant];
    if (newName === undefined) {
      removeTxIds.push(r.id); // owner no longer in the pool → reverse the payback
      continue;
    }
    const newP = newByName.get(newName);
    repayments.push({ ...r, participant: newName, participantId: newP?.id ?? r.participantId });
  }
  const addTxs: Transaction[] = [];
  let contributionTxId = f.contributionTxId;
  if (f.contributionTxId) {
    const original = transactions.find((t) => t.id === f.contributionTxId);
    removeTxIds.push(f.contributionTxId);
    const tx = buildContributionTx(
      f.account,
      othersContribution(newParticipants),
      original?.description ?? description,
      original?.date ?? f.date,
    );
    contributionTxId = tx ? tx.id : '';
    if (tx) addTxs.push(tx);
  }
  return {
    funding: {
      ...f,
      description,
      participants: newParticipants,
      totalContributed: totalContribution(newParticipants),
      repayments,
      contributionTxId,
    },
    addTxs,
    removeTxIds,
  };
}
// A REAL pool holds actual cash in a REAL account you choose (`poolAccountId` points
// at one of your existing deposit accounts), so that account's balance reflects the
// pooled money flowing in and out. Others' contributions are `transfer`s INTO that
// account (held-for-others, netted out of net worth); your own money already sitting
// there is just earmarked (no cash row); spends are charged to it, drawing it down.
// The pool's live balance is its own running figure: totalContributed − spent (which
// need NOT equal the account balance, since the account can hold other money too).
// (Legacy pools created before this point reference an auto-created `pool`-type
// account — see `repointRealPoolAccount` for migrating them onto a real account.)

export function isRealPool(f: Pick<Funding, 'kind'>): boolean {
  return f.kind === 'real';
}

// The cash row + record for one contribution INTO the holding account.
//   • Your money already in the holding account (isMe, fromAccount === the holding
//     account): no cash row at all — it's already there, just earmarked (mirrors a
//     virtual pool's own pledge). `tx` is null.
//   • Your money moved from another account (isMe, fromAccount ≠ holding): a
//     `transfer` from that account → holding, category 'Transfer'. Still your money,
//     just relocated to the shared bucket (stays in net worth, NOT held-for-others).
//   • Someone else's money: a `transfer` from an empty source → holding, category
//     'Funding', so it's held-for-others and netted out of net worth.
export function buildPoolContributionTx(
  poolAccountId: string,
  amount: number,
  participant: string,
  isMe: boolean,
  fromAccount: string,
  description: string,
  date: string,
): { tx: Transaction | null; contribution: FundingContribution } {
  const amt = round(amount);
  const id = generateId();
  const now = new Date().toISOString();
  // No ledger row for $0 — used when creating members with no initial contribution.
  const tx: Transaction | null =
    amt <= 0
      ? null
      : isMe && fromAccount === poolAccountId
        ? null
        : isMe
          ? { id, date, description, amount: amt, type: 'transfer', category: 'Transfer', account: fromAccount, toAccount: poolAccountId, createdAt: now }
          : { id, date, description, amount: amt, type: 'transfer', category: 'Funding', account: '', toAccount: poolAccountId, createdAt: now };
  return { tx, contribution: { id, participant, amount: amt, isMe, account: isMe ? fromAccount : '', date } };
}

// Re-derive the participant roster (with each person's total cash in) from the
// itemized contributions. Keeping participants in sync this way lets the shared
// card UI and the contribution helpers above work for real pools unchanged.
export function participantsFromContributions(contributions: FundingContribution[]): FundingParticipant[] {
  const map = new Map<string, FundingParticipant>();
  for (const c of contributions) {
    const cur = map.get(c.participant);
    if (cur) cur.contributed = round(cur.contributed + c.amount);
    else map.set(c.participant, { name: c.participant, contributed: round(c.amount), isMe: c.isMe });
  }
  return [...map.values()];
}

export function contributionsTotal(contributions: FundingContribution[]): number {
  return round(contributions.reduce((s, c) => s + (c.amount || 0), 0));
}

// Funded fraction of a savings-goal target (0..1+, or null when no target is set).
export function poolProgress(totalContributed: number, target?: number): number | null {
  if (!target || target <= 0) return null;
  return totalContributed / target;
}

// ── Legacy real-pool migration ────────────────────────────────────────────────
// Early real pools parked their cash in a dedicated auto-created `pool`-type account.
// A real pool now holds its cash in a REAL account you choose, so its balance
// reflects the money flow. This re-points every cash row the pool created
// (contributions in / spends out) from `poolAccountId` onto `newAccountId`, returning
// the corrected pool plus the rows to swap (remove the old, add identical copies on
// the new account). Because every row that fed the old account is moved off it, the
// old account nets back to where it started (0 for a synthetic pool) so the caller
// can delete it. Returns null when there's nothing to do.
export function repointRealPoolAccount(
  f: Funding,
  newAccountId: string,
  transactions: Transaction[],
): { funding: Funding; addTxs: Transaction[]; removeTxIds: string[] } | null {
  const oldId = f.poolAccountId;
  if (!oldId || !newAccountId || oldId === newAccountId) return null;
  const linked = new Set<string>([
    ...(f.spendTxIds ?? []),
    ...(f.contributions ?? []).map((c) => c.id),
    ...(f.reimbursements ?? []).map((r) => r.id),
  ]);
  const idMap = new Map<string, string>();
  const addTxs: Transaction[] = [];
  const removeTxIds: string[] = [];
  for (const t of transactions) {
    if (!linked.has(t.id) || (t.account !== oldId && t.toAccount !== oldId)) continue;
    const newId = generateId();
    idMap.set(t.id, newId);
    removeTxIds.push(t.id);
    addTxs.push({
      ...t,
      id: newId,
      account: t.account === oldId ? newAccountId : t.account,
      toAccount: t.toAccount === oldId ? newAccountId : t.toAccount,
    });
  }
  // Map the pool's own references onto the new row ids (rows not touched keep theirs).
  const spendTxIds = (f.spendTxIds ?? []).map((id) => idMap.get(id) ?? id);
  const contributions = (f.contributions ?? []).map((c) => (idMap.has(c.id) ? { ...c, id: idMap.get(c.id)! } : c));
  // A payback whose card was the old pool account now pays back the new one.
  const reimbursements = (f.reimbursements ?? []).map((r) => ({
    ...r,
    id: idMap.get(r.id) ?? r.id,
    account: r.account === oldId ? newAccountId : r.account,
  }));
  return {
    funding: { ...f, poolAccountId: newAccountId, account: newAccountId, spendTxIds, contributions, reimbursements },
    addTxs,
    removeTxIds,
  };
}

// ── Ledger → pool reconciliation ──────────────────────────────────────────────
// A pool caches totals (`totalContributed`, `spent`) derived from the cash rows
// it created. Those rows can also be edited/deleted from the generic ledger
// (/api/transactions), which doesn't go through /api/funding — so that route
// reconciles the pool with these helpers. Each returns the corrected Funding,
// or null when the transaction isn't linked to this pool / nothing changed.

// A linked row's amount changed: mirror the delta into the pool.
export function syncFundingTxAmount(f: Funding, original: Transaction, updated: Transaction): Funding | null {
  const delta = round(updated.amount - original.amount);
  if (delta === 0) return null;
  if (f.contributionTxId && f.contributionTxId === updated.id) {
    // The contribution row IS the others' total — rescale each non-me share so
    // the per-person figures keep summing to the cash that actually arrived.
    const base = othersContribution(f.participants);
    const ratio = base > 0 ? updated.amount / base : 0;
    const participants = f.participants.map((p) =>
      p.isMe ? p : { ...p, contributed: round(p.contributed * ratio) },
    );
    return { ...f, participants, totalContributed: round(myContribution(f.participants) + updated.amount) };
  }
  if (f.spendTxIds.includes(updated.id)) {
    const next = { ...f, spent: Math.max(0, round(f.spent + delta)) };
    // Open tab: the transfer row is the others' portion, the expense row is the host's.
    if (!f.autoSplit) return next;
    if (updated.type !== 'transfer') return shiftAutoSplit(next, 0, delta);
    const key = original.createdAt || original.id;
    return moveSpendShares(next, { key, others: original.amount, mine: 0 }, { key, others: updated.amount, mine: 0 });
  }
  if ((f.reimbursements ?? []).some((r) => r.id === updated.id)) {
    return { ...f, reimbursements: f.reimbursements!.map((r) => (r.id === updated.id ? { ...r, amount: round(updated.amount) } : r)) };
  }
  return null;
}

// A linked row was deleted: back its amount out of the pool and unlink it.
export function syncFundingTxRemoval(f: Funding, tx: Transaction): Funding | null {
  if (f.contributionTxId && f.contributionTxId === tx.id) {
    // The others' cash never entered the account — zero their shares; the pool
    // keeps only the treasurer's own earmark.
    const participants = f.participants.map((p) => (p.isMe ? p : { ...p, contributed: 0 }));
    return { ...f, participants, contributionTxId: '', totalContributed: myContribution(f.participants) };
  }
  if (f.spendTxIds.includes(tx.id)) {
    const next = {
      ...f,
      spendTxIds: f.spendTxIds.filter((id) => id !== tx.id),
      spent: Math.max(0, round(f.spent - tx.amount)),
    };
    if (!f.autoSplit) return next;
    return tx.type === 'transfer'
      ? moveSpendShares(next, { key: tx.createdAt || tx.id, others: tx.amount, mine: 0 }, null)
      : shiftAutoSplit(next, 0, -tx.amount);
  }
  if ((f.reimbursements ?? []).some((r) => r.id === tx.id)) {
    // The payback row is gone, so the spend is owed back again.
    return { ...f, reimbursements: f.reimbursements!.filter((r) => r.id !== tx.id) };
  }
  return null;
}

// The cash rows for a spend from the pool, charged to `chargedAccount` — the real
// account (cash/card) you actually paid with, which need NOT be where any money is
// held. `myShare` (≤ amount) becomes the user's own expense; the remainder leaves
// that account as a transfer (fronting the group's money). Both rows share one
// `createdAt` so they can be regrouped back into a single spend for edit/delete.
// Either row is omitted when its portion is 0.
// `payments` (two accounts or more, adding up to `amount`) replaces `chargedAccount`: each
// portion then gets one row per account that paid for it, tied together by a `splitGroupId`.
export function buildSpendTxs(
  chargedAccount: string,
  amount: number,
  myShare: number,
  description: string,
  date: string,
  spendCategory = 'Other',
  payments?: PaymentPart[],
): Transaction[] {
  const total = round(amount);
  const mine = round(Math.min(Math.max(0, myShare), total));
  const others = round(total - mine);
  const txs: Transaction[] = [];
  const now = new Date().toISOString();
  const several = !!payments && payments.length > 1;
  const [minePaid, othersPaid] = spreadPayments([mine, others], several ? payments : [{ account: chargedAccount, amount: total }]);
  const group = several ? { splitGroupId: TAB_GROUP_PREFIX + generateId() } : {};
  for (const p of minePaid) {
    txs.push({
      id: generateId(), date, description, amount: p.amount,
      type: 'expense', category: spendCategory, account: p.account, createdAt: now, ...group,
    });
  }
  for (const p of othersPaid) {
    txs.push({
      id: generateId(), date, description, amount: p.amount,
      type: 'transfer', category: 'Funding', account: p.account, toAccount: '', createdAt: now, ...group,
    });
  }
  return txs;
}

// The cash row for a participant paying you back: money INTO one of your accounts
// from an empty source, so it's not income. Tagged 'FundingRepay' so it never
// counts as your spending and is excluded from the "held for others" net-worth
// adjustment. Returns the row plus the FundingRepayment record to store on the pool.
export function buildRepayTx(
  account: string,
  amount: number,
  participant: string,
  description: string,
  date: string,
): { tx: Transaction; repayment: FundingRepayment } {
  const amt = round(amount);
  const id = generateId();
  return {
    tx: {
      id, date, description, amount: amt,
      type: 'transfer', category: FUNDING_REPAY_CATEGORY, account: '', toAccount: account,
      createdAt: new Date().toISOString(),
    },
    repayment: { id, participant, amount: amt, account, date },
  };
}

// ── Regrouping spend rows ─────────────────────────────────────────────────────
// A spend can be 1–2 ledger rows (my-share expense + others transfer), or a few more
// when several accounts paid for it, that share a
// `createdAt`, description and date. Regroup them so the pool UI
// can list, edit and delete a spend as one unit. Rows without a createdAt (legacy
// or hand-entered) each stand alone, keyed by their own id.
export interface FundingSpend {
  key: string;          // grouping key (shared createdAt, or the row id as a fallback)
  txIds: string[];      // the rows that make up this spend
  amount: number;       // total spent (mine + others)
  myShare: number;      // the user's own portion (the expense row)
  chargedAccount: string; // the first one when several paid
  payments?: PaymentPart[]; // what each account paid; only when it was more than one
  description: string;
  date: string;
  category: string;     // expense category chosen by the user (falls back to 'Other')
}

// Every ledger row a set of pools OWNS — the same set poolTxCount counts: each
// pool's spend rows, the legacy upfront others-contribution row, each payback
// (FundingRepay) row, and a real pool's itemized cash-ins. The Funding page
// resolves just these by id (see loadTransactionsByIds) rather than loading the
// whole Transactions sheet: spends/contributions feed the spend & activity lists,
// while repayment rows are needed to optimistically reverse a balance when a
// payback is edited/deleted or a paid participant is dropped. Deduped.
export function referencedTxIds(fundings: Funding[]): string[] {
  const ids = new Set<string>();
  for (const f of fundings) {
    if (f.contributionTxId) ids.add(f.contributionTxId);
    for (const id of f.spendTxIds ?? []) if (id) ids.add(id);
    for (const r of f.repayments ?? []) if (r.id) ids.add(r.id);
    for (const c of f.contributions ?? []) if (c.id) ids.add(c.id);
    for (const r of f.reimbursements ?? []) if (r.id && !r.noTransfer) ids.add(r.id);
  }
  return [...ids];
}

export function groupFundingSpends(spendTxIds: string[], transactions: Transaction[]): FundingSpend[] {
  const linked = new Set(spendTxIds);
  const rows = transactions.filter((t) => linked.has(t.id));
  const groups = new Map<string, Transaction[]>();
  for (const t of rows) {
    const key = t.createdAt || t.id;
    const arr = groups.get(key);
    if (arr) arr.push(t);
    else groups.set(key, [t]);
  }
  const spends: FundingSpend[] = [];
  for (const [key, arr] of groups) {
    const expense = arr.find((t) => t.type === 'expense');
    const transfer = arr.find((t) => t.type === 'transfer');
    const sum = (type: Transaction['type']) => round(arr.reduce((s, t) => s + (t.type === type ? t.amount : 0), 0));
    const myShare = sum('expense');
    const others = sum('transfer');
    const payments = paymentsOf(arr);
    const sample = expense ?? transfer ?? arr[0];
    spends.push({
      key,
      txIds: arr.map((t) => t.id),
      amount: round(myShare + others),
      myShare,
      chargedAccount: sample.account,
      ...(payments.length > 1 ? { payments } : {}),
      description: sample.description,
      date: sample.date,
      category: expense?.category ?? 'Other',
    });
  }
  // Newest first (by date, then key which embeds the createdAt timestamp).
  return spends.sort((a, b) => (b.date.localeCompare(a.date)) || b.key.localeCompare(a.key));
}

// ── Pool activity log ─────────────────────────────────────────────────────────
// A unified chronological timeline of all events in a pool: creation, spends,
// contributions (real pools), and repayments (virtual pools). Sorted newest first.
export interface FundingActivity {
  date: string;
  type: 'created' | 'spend' | 'contribution' | 'repayment' | 'refund' | 'reimbursement';
  label: string;
  amount: number;
  noTransfer?: true; // a reimbursement that was only marked — this entry moved no money
}

export function buildPoolActivity(f: Funding, transactions: Transaction[]): FundingActivity[] {
  const entries: FundingActivity[] = [];
  entries.push({ date: f.date, type: 'created', label: f.description, amount: f.totalContributed });
  for (const s of groupFundingSpends(f.spendTxIds, transactions)) {
    entries.push({ date: s.date, type: 'spend', label: s.description, amount: s.amount });
  }
  for (const r of f.repayments) {
    // A refund is stored as a negative repayment; list it as its own (positive) entry.
    entries.push({ date: r.date, type: r.amount < 0 ? 'refund' : 'repayment', label: r.participant, amount: Math.abs(r.amount) });
  }
  for (const c of f.contributions ?? []) {
    entries.push({ date: c.date, type: 'contribution', label: c.participant, amount: c.amount });
  }
  for (const r of f.reimbursements ?? []) {
    entries.push({ date: r.date, type: 'reimbursement', label: r.account, amount: r.amount, ...(r.noTransfer ? { noTransfer: true as const } : {}) });
  }
  // Sort newest first; 'created' is always last when dates tie.
  return entries.sort((a, b) =>
    b.date.localeCompare(a.date) || (a.type === 'created' ? 1 : b.type === 'created' ? -1 : 0),
  );
}

// ── Real pool: spend paid with another account, reimbursed later ──────────────
// A real pool's spend may be charged to a card/account other than the one that
// holds the pool's cash. The spend itself is booked on that account as usual
// (buildSpendTxs) and counts toward the pool's `spent`; the pool then owes that
// account the full spend until the user marks it reimbursed, in one of two ways:
//   • move the money now: a transfer from the pool's account to that account;
//   • already done: they moved it themselves, so only the status changes.
// Net worth doesn't move either way (both are your accounts).

// A spend paid with several accounts is owed back per account: one record for each
// that isn't the pool's own.

export function spendReimbursements(f: Pick<Funding, 'reimbursements'>, spendKey: string): FundingReimbursement[] {
  return (f.reimbursements ?? []).filter((r) => r.spendKey === spendKey);
}

/** The first of them: the only one when a single account paid. */
export const spendReimbursement = (f: Pick<Funding, 'reimbursements'>, spendKey: string): FundingReimbursement | undefined => spendReimbursements(f, spendKey)[0];

/** What each account paid for a spend. */
export const spendPayments = (s: Pick<FundingSpend, 'chargedAccount' | 'amount' | 'payments'>): PaymentPart[] =>
  s.payments ?? [{ account: s.chargedAccount, amount: s.amount }];

/** The accounts the pool still has to pay back for a spend, and how much. */
export function owedBackParts(f: Funding, s: Pick<FundingSpend, 'key' | 'chargedAccount' | 'amount' | 'payments'>): PaymentPart[] {
  if (!isRealPool(f) || !f.poolAccountId) return [];
  const done = spendReimbursements(f, s.key);
  return spendPayments(s).filter((p) => p.account && p.account !== f.poolAccountId
    && !(s.payments ? done.some((r) => r.account === p.account) : done.length));
}

/** Paid (partly) with an account other than the pool's own, and not paid back yet. */
export function needsReimbursement(f: Funding, s: Pick<FundingSpend, 'key' | 'chargedAccount' | 'payments'>): boolean {
  return owedBackParts(f, { amount: 0, ...s }).length > 0;
}

/** What the pool still has to pay back for one spend. */
export const owedBack = (f: Funding, s: FundingSpend): number => round(owedBackParts(f, s).reduce((sum, p) => sum + p.amount, 0));

/** Total the pool still has to pay back across its spends. */
export function owedBackTotal(f: Funding, spends: FundingSpend[]): number {
  return round(spends.reduce((sum, s) => sum + owedBack(f, s), 0));
}

/** The transfer (pool account → the charged account) and its record. */
export function buildReimburseTx(
  f: Funding,
  s: Pick<FundingSpend, 'key' | 'chargedAccount' | 'amount'>,
  description: string,
  date: string,
): { tx: Transaction; reimbursement: FundingReimbursement } | null {
  if (!f.poolAccountId || !s.chargedAccount || s.chargedAccount === f.poolAccountId) return null;
  const amount = round(s.amount);
  if (!(amount > 0)) return null;
  const tx: Transaction = {
    id: generateId(), date, description, amount,
    type: 'transfer', category: FUNDING_REIMBURSE_CATEGORY,
    account: f.poolAccountId, toAccount: s.chargedAccount,
    createdAt: new Date().toISOString(),
  };
  return { tx, reimbursement: { id: tx.id, spendKey: s.key, amount, account: s.chargedAccount, date } };
}

/**
 * Mark spends reimbursed. `moveMoney` adds one linked transfer per spend;
 * otherwise only the status is recorded. Spends that aren't owed back (already
 * reimbursed, or paid from the pool itself) are skipped, so repeating it changes
 * nothing. Returns the spends that were actually marked: a spend paid with several
 * accounts once per account, each with that account and its part of the amount.
 */
export function markReimbursed(
  f: Funding,
  spends: FundingSpend[],
  opts: { moveMoney: boolean; date: string; describe: (s: FundingSpend) => string },
): { funding: Funding; addTxs: Transaction[]; marked: FundingSpend[] } {
  const addTxs: Transaction[] = [];
  const added: FundingReimbursement[] = [];
  const marked: FundingSpend[] = [];
  for (const s of spends) {
    for (const part of owedBackParts(f, s)) {
      const paid: FundingSpend = s.payments ? { ...s, chargedAccount: part.account, amount: part.amount, payments: undefined } : s;
      const built = buildReimburseTx(f, paid, opts.describe(s), opts.date);
      if (!built) continue;
      marked.push(paid);
      if (opts.moveMoney) addTxs.push(built.tx);
      added.push(opts.moveMoney ? built.reimbursement : { ...built.reimbursement, noTransfer: true });
    }
  }
  if (!marked.length) return { funding: f, addTxs, marked };
  return { funding: { ...f, reimbursements: [...(f.reimbursements ?? []), ...added] }, addTxs, marked };
}

/** Undo reimbursements: the spend is owed back again; a transfer is reversed only if marking it created one. */
export function undoReimbursement(f: Funding, ...undone: FundingReimbursement[]): { funding: Funding; removeTxIds: string[] } {
  return {
    funding: { ...f, reimbursements: (f.reimbursements ?? []).filter((x) => !undone.some((r) => r.id === x.id)) },
    removeTxIds: undone.filter((r) => !r.noTransfer).map((r) => r.id),
  };
}

/**
 * Editing a spend replaces its rows (new grouping key). If the old spend had been
 * paid back, keep it paid back: drop the old payback row and, when the edited
 * spend is still charged to another account, re-create it for the new amount and
 * account on the original payback date. One that was only marked stays only
 * marked: no transfer appears. With several accounts, each gets its own payback, except
 * the ones in `stillOwed`, which hadn't been paid back.
 */
export function rebuildReimbursement(
  f: Funding,
  oldKey: string,
  next: Pick<FundingSpend, 'key' | 'chargedAccount' | 'amount' | 'payments'>,
  description: string,
  stillOwed: string[] = [],
): { reimbursements: FundingReimbursement[]; addTxs: Transaction[]; removeTxIds: string[] } {
  const before = spendReimbursements(f, oldKey);
  const reimbursements = (f.reimbursements ?? []).filter((r) => r.spendKey !== oldKey);
  const addTxs: Transaction[] = [];
  if (before.length) {
    for (const part of spendPayments(next)) {
      if (stillOwed.includes(part.account)) continue;
      const prev = before.find((r) => r.account === part.account) ?? before[0];
      const rebuilt = buildReimburseTx(f, { key: next.key, chargedAccount: part.account, amount: part.amount }, description, prev.date);
      if (!rebuilt) continue;
      reimbursements.push(prev.noTransfer ? { ...rebuilt.reimbursement, noTransfer: true } : rebuilt.reimbursement);
      if (!prev.noTransfer) addTxs.push(rebuilt.tx);
    }
  }
  return { reimbursements, addTxs, removeTxIds: before.filter((r) => !r.noTransfer).map((r) => r.id) };
}

// ── Refunds after a re-split ──────────────────────────────────────────────────
// Re-splitting a tab (e.g. more people joined) can leave someone who already paid
// back MORE than their new share. That surplus is shown as "to refund" — derived,
// never stored — until the user records the refund: a FundingRepay transfer OUT of
// one of their accounts, stored on the pool as a NEGATIVE repayment so the
// person's net paid-back drops to their share and the surplus disappears.

/** What a participant paid back beyond their current share — the user owes it back (0 when not overpaid). */
export function participantOverpaid(p: FundingParticipant, repayments: FundingRepayment[]): number {
  if (p.isMe) return 0;
  return Math.max(0, round(participantRepaid(repayments, p) - (p.contributed || 0)));
}

/** True for a refund record (money you sent back), as opposed to a payback you received. */
export function isRefund(r: FundingRepayment): boolean {
  return r.amount < 0;
}

/** The cash row for refunding a participant: money OUT of `account`, plus the negative repayment record. */
export function buildRefundTx(
  account: string,
  amount: number,
  participant: string,
  description: string,
  date: string,
): { tx: Transaction; repayment: FundingRepayment } {
  const amt = round(amount);
  const id = generateId();
  return {
    tx: {
      id, date, description, amount: amt,
      type: 'transfer', category: FUNDING_REPAY_CATEGORY, account, toAccount: '',
      createdAt: new Date().toISOString(),
    },
    repayment: { id, participant, amount: -amt, account, date },
  };
}

// ── Re-splitting an open tab ──────────────────────────────────────────────────

/** Split `total` cents across `weights` proportionally, cent-exact (largest remainder), each part ≤ its weight's share. */
export function allocateCents(total: number, weights: number[]): number[] {
  const cents = Math.round(total * 100);
  const sum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (!(sum > 0) || cents <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (cents * Math.max(0, w)) / sum);
  const out = raw.map(Math.floor);
  let left = cents - out.reduce((s, x) => s + x, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out.map((c) => c / 100);
}

/**
 * Re-split an open tab's PAST spends over a new roster. `participants` is the final
 * roster and `shares` each person's new total (index-aligned; must sum to the spends'
 * total). Each non-me share becomes that person's `contributed` (what they owe before
 * paybacks); the host's share is spread over the spends in proportion to their amounts
 * and each spend's ledger rows (my-share expense + fronted transfer) are rebuilt to
 * match — same account, date, description, category, tags and createdAt, so account
 * balances don't move and the spend still groups as one. Untouched spends keep their rows.
 */
export function resplitOpenTab(
  f: Funding,
  participants: FundingParticipant[],
  shares: number[],
  transactions: Transaction[],
): { funding: Funding; addTxs: Transaction[]; removeTxIds: string[]; rebuiltSpends: number } {
  const spends = groupFundingSpends(f.spendTxIds, transactions);
  const myIdx = participants.findIndex((p) => p.isMe);
  const myTotal = myIdx >= 0 ? round(shares[myIdx] ?? 0) : 0;
  const mine = allocateCents(myTotal, spends.map((s) => s.amount));
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const addTxs: Transaction[] = [];
  const removeTxIds: string[] = [];
  let spendTxIds = [...f.spendTxIds];
  let rebuiltSpends = 0;
  spends.forEach((s, i) => {
    if (round(mine[i]) === round(s.myShare)) return;
    rebuiltSpends += 1;
    const rows = s.txIds.map((id) => byId.get(id)).filter(Boolean) as Transaction[];
    const createdAt = rows.find((r) => r.createdAt)?.createdAt || new Date().toISOString();
    const tags = rows.find((r) => r.tags?.length)?.tags;
    const fresh = buildSpendTxs(s.chargedAccount, s.amount, mine[i], s.description, s.date, s.category, s.payments)
      .map((tx) => ({ ...tx, createdAt, ...(tags ? { tags } : {}) }));
    removeTxIds.push(...s.txIds);
    addTxs.push(...fresh);
    spendTxIds = [...spendTxIds.filter((id) => !s.txIds.includes(id)), ...fresh.map((tx) => tx.id)];
  });
  const next = participants.map((p, i) => ({ ...p, contributed: round(shares[i] ?? 0) }));
  return {
    // The new totals replace whatever single spends were split into.
    funding: { ...f, participants: next, totalContributed: totalContribution(next), spendTxIds, spendShares: undefined },
    addTxs,
    removeTxIds,
    rebuiltSpends,
  };
}

// ── Recording, editing and deleting a spend ───────────────────────────────────
// Shared by the Funding page and Nova: each returns the updated pool plus the ledger
// rows to add / reverse, ready for POST /api/funding.

export type SpendInput = {
  amount: number;
  mine: number;
  account: string;
  /** Paid with several accounts: what each paid, adding up to `amount`. `account` is then the first. */
  payments?: PaymentPart[];
  description: string;
  date: string;
  category: string;
  /** Open tab only: each other person's part (roster order). Omit = equal, or an edited spend's own split scaled to the new amount. */
  otherShares?: number[];
};
export type SpendPlan = { funding: Funding; addTxs: Transaction[]; removeTxIds: string[] };

export function planSpendAdd(f: Funding, s: SpendInput): SpendPlan {
  const addTxs = buildSpendTxs(s.account, s.amount, s.mine, s.description, s.date, s.category, s.payments);
  let funding: Funding = { ...f, spent: round(f.spent + s.amount), spendTxIds: [...f.spendTxIds, ...addTxs.map((x) => x.id)] };
  if (f.autoSplit) funding = moveSpendShares(funding, null, { key: addTxs[0]?.createdAt ?? '', others: round(s.amount - s.mine), mine: s.mine, custom: s.otherShares });
  return { funding, addTxs, removeTxIds: [] };
}

/**
 * Edit a spend. Its rows are rebuilt but keep their ids, createdAt (so the spend keeps
 * its grouping key and place in the ledger) and tags. A spend that was already
 * reimbursed stays reimbursed, for its new amount and account.
 */
export function planSpendEdit(f: Funding, old: FundingSpend, s: SpendInput, transactions: Transaction[], reimburseDescription: string): SpendPlan {
  const rows = transactions.filter((t) => old.txIds.includes(t.id));
  const createdAt = rows.find((r) => r.createdAt)?.createdAt;
  const group = rows.find((r) => r.splitGroupId)?.splitGroupId;
  const used = new Set<string>();
  const addTxs = buildSpendTxs(s.account, s.amount, s.mine, s.description, s.date, s.category, s.payments).map((tx) => {
    const free = rows.filter((r) => r.type === tx.type && !used.has(r.id));
    const same = free.find((r) => r.account === tx.account) ?? free[0];
    if (same) used.add(same.id);
    const tags = (same ?? rows.find((r) => r.tags?.length))?.tags;
    return {
      ...tx, id: same?.id ?? tx.id, createdAt: createdAt || tx.createdAt,
      ...(tx.splitGroupId && group ? { splitGroupId: group } : {}), ...(tags ? { tags } : {}),
    };
  });
  const key = addTxs[0]?.createdAt ?? old.key;
  const moneyMoved = round(old.amount) !== round(s.amount) || !samePayments(spendPayments(old), s.payments ?? [{ account: s.account, amount: s.amount }]);
  const payback = key !== old.key || moneyMoved || old.description !== s.description
    ? rebuildReimbursement(f, old.key, { key, chargedAccount: s.account, amount: s.amount, payments: s.payments }, reimburseDescription, owedBackParts(f, old).map((p) => p.account))
    : null;
  let funding: Funding = {
    ...f,
    spent: Math.max(0, round(f.spent - old.amount + s.amount)),
    spendTxIds: [...f.spendTxIds.filter((id) => !old.txIds.includes(id)), ...addTxs.map((x) => x.id)],
    ...(payback ? { reimbursements: payback.reimbursements } : {}),
  };
  if (f.autoSplit) {
    funding = moveSpendShares(funding,
      { key: old.key, others: round(old.amount - old.myShare), mine: old.myShare },
      { key, others: round(s.amount - s.mine), mine: s.mine, custom: s.otherShares });
  }
  return { funding, addTxs: [...addTxs, ...(payback?.addTxs ?? [])], removeTxIds: [...old.txIds, ...(payback?.removeTxIds ?? [])] };
}

/** Delete a spend; the payback the pool made for it (if any) is reversed with it. */
export function planSpendRemoval(f: Funding, s: FundingSpend): SpendPlan {
  const paybacks = spendReimbursements(f, s.key);
  let funding: Funding = {
    ...f,
    spent: Math.max(0, round(f.spent - s.amount)),
    spendTxIds: f.spendTxIds.filter((id) => !s.txIds.includes(id)),
    reimbursements: (f.reimbursements ?? []).filter((r) => !paybacks.includes(r)),
  };
  if (f.autoSplit) funding = moveSpendShares(funding, { key: s.key, others: round(s.amount - s.myShare), mine: s.myShare }, null);
  return { funding, addTxs: [], removeTxIds: [...s.txIds, ...paybacks.filter((r) => !r.noTransfer).map((r) => r.id)] };
}
