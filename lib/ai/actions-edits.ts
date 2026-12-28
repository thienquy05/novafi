import type Anthropic from '@anthropic-ai/sdk';
import { billParticipants, myBillShare, roundCents } from '@/lib/calculations';
import {
  allocateCents, defaultMyShare, fillShares, hasCustomShares, participantOverpaid, participantOwed, participantRepaid,
  planSpendEdit, planSpendRemoval, spendOtherShares, spendPayments, spendReimbursements, totalContribution, type FundingSpend,
} from '@/lib/funding';
import { paymentGroupOf, samePayments } from '@/lib/paymentSplit';
import { PaidBackError, isOneOffSplit, myShareRows, planSplitGroupEdit, resolveSplit, splitPayments, type SplitGroupRequest } from '@/lib/splits';
import { formatCurrency, generateId } from '@/lib/utils';
import { t } from '@/lib/i18n';
import { fold, nameMatches } from '@/lib/ai/tools';
import { OWNED_CATEGORIES, buildLinks, myShareIdOf, splitGroupOf, type RowLink } from '@/lib/ai/links';
import { pickAction, planUndo, rowName, type Cell, type RowChange } from '@/lib/ai/history';
import {
  ACCOUNT, PAYMENTS, PlanError, accountOf, amountOf, categoriesOf, categoryOf, dayOf, has, isMeWord, needRead, numOf, paidText, paymentsIn, personIn, personOf, post, scalePayments,
  str, tabOf, ymd,
  type ActionRequest, type Ctx, type Draft,
} from '@/lib/ai/actionCore';
import { billOf } from '@/lib/ai/actions-records';
import type { CategoryUpdate } from '@/lib/sheets';
import type { Bill, Contact, Funding, FundingParticipant, Split, Transaction } from '@/types';

// Nova's edits of things that already exist: many categories at once, a group tab's
// spendings and settings, split expenses, who shares a bill, and undo. Same contract
// as lib/ai/actions.ts: a planner only validates and builds the request; the money
// logic is the pages' own (planSpendEdit, planSplitGroupEdit, …).

const SHARE_ITEMS = { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, amount: { type: 'number' } }, required: ['name', 'amount'] } } as const;
/** Per-person parts of ONE open-tab spending. */
export const SHARES = {
  ...SHARE_ITEMS,
  description: 'Open tabs only, when people pay different amounts of THIS spending: each named person\'s part ("me" = the user). Everyone not named splits the rest equally.',
} as const;

const ROW_ID = { type: 'string', description: 'Id of any row of it, from find_transactions.' } as const;

export const EDIT_TOOLS = [
  {
    name: 'bulk_edit_category',
    description: 'Set ONE expense category on many expenses at once: one card, saved all or nothing. Works on normal expenses, group tab spendings and split expenses. Pick them with transaction_ids, with filters (start_date, end_date, tab, current_category — all given filters must match), or both (ids are added to what the filters find). Only the category changes: balances, shares, paybacks and reimbursement status never do. Transfers and other people\'s shares are left out unless the user asked for them. ALWAYS use this for 2 or more items instead of several edit cards.',
    input_schema: {
      type: 'object',
      properties: {
        new_category: { type: 'string', description: 'Exact expense category name from accounts_and_tabs. It must already exist (save_category adds one).' },
        transaction_ids: { type: 'array', items: { type: 'string' }, description: 'Transaction ids from find_transactions and/or split ids from people_owed.' },
        start_date: { type: 'string', description: 'YYYY-MM-DD, included.' },
        end_date: { type: 'string', description: 'YYYY-MM-DD, included.' },
        tab: { type: 'string', description: 'Only spendings of this group tab (name or id).' },
        current_category: { type: 'string', description: 'Only expenses that have this category now (exact name).' },
        include_transfers: { type: 'boolean', description: 'true only when the user asked to include plain transfers between accounts.' },
        include_others_shares: { type: 'boolean', description: 'true only when the user asked to also relabel splits where they have no share themselves.' },
      },
      required: ['new_category'],
    },
  },
  {
    name: 'edit_group_spending',
    description: 'Change one group tab spending (category, description, date, amount, account, or who pays what). The tab, what each person owes, the ledger rows and any reimbursement are updated together. When only the amount changes, everyone keeps the same proportion. For the category of several spendings use bulk_edit_category.',
    input_schema: {
      type: 'object',
      properties: {
        spending_id: ROW_ID,
        category: { type: 'string' },
        description: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        amount: { type: 'number', description: 'The whole bill.' },
        account: ACCOUNT('The one account or card it was paid with'),
        payments: PAYMENTS,
        my_share: { type: 'number', description: 'The user\'s own part.' },
        shares: SHARES,
      },
      required: ['spending_id'],
    },
  },
  {
    name: 'delete_group_spending',
    description: 'Delete one group tab spending and reverse everything it did: its ledger rows, the account balance, what each person owes for it, and its reimbursement.',
    input_schema: { type: 'object', properties: { spending_id: ROW_ID }, required: ['spending_id'] },
  },
  {
    name: 'edit_split',
    description: 'Change a split expense (category, description, date, or shares) for everyone on it at once. Paybacks already recorded stay. Shares not named keep their amount, so the total becomes the sum of all shares.',
    input_schema: {
      type: 'object',
      properties: {
        split_id: { type: 'string', description: 'A split id (people_owed / splitId in find_transactions), or the id of one of its rows.' },
        category: { type: 'string' },
        description: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        shares: { ...SHARE_ITEMS, description: 'New amounts for people already on the split ("me" = the user). 0 takes someone off it.' },
      },
      required: ['split_id'],
    },
  },
  {
    name: 'save_group_tab',
    description: 'Create an open group tab (every spending is split as it is logged), or rename an existing tab / set the category its new spendings start with. Changing people or shares is group_tab_people; group vaults and fixed-pledge tabs are created on the Funding page.',
    input_schema: {
      type: 'object',
      properties: {
        tab: { type: 'string', description: 'The EXISTING tab to change (name or id). Omit to create a new one.' },
        name: { type: 'string', description: 'New tab\'s name, or the new name.' },
        default_category: { type: 'string', description: 'Exact expense category; "" to clear. Past spendings keep theirs.' },
        people: { type: 'array', items: { type: 'string' }, description: 'New tab only: the other people\'s names.' },
        include_me: { type: 'boolean', description: 'New tab only: the user takes a share too. Default true.' },
        account: ACCOUNT('New tab only: account usually paid with'),
      },
    },
  },
  {
    name: 'edit_bill_people',
    description: 'Set who shares a recurring bill and how much each person owes per payment. Give the FULL list of other people: anyone left out is removed, an empty list makes the bill the user\'s alone. People without an amount split the rest equally with the user. Payments already recorded keep their shares.',
    input_schema: {
      type: 'object',
      properties: {
        bill: { type: 'string', description: 'Bill name or id (list_records bills).' },
        people: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, amount: { type: 'number' } }, required: ['name'] } },
        new_people: { type: 'boolean', description: 'true to add unknown names to the people list (only after the user said they are new).' },
      },
      required: ['bill', 'people'],
    },
  },
  {
    name: 'undo_action',
    description: 'Reverse one change saved through Nova: every row it added, changed or deleted goes back, balances included, all or nothing. Refused if those records were changed since. Default: the latest saved change; otherwise pass the id from an "[action <id> done]" note or recent_actions.',
    input_schema: { type: 'object', properties: { action_id: { type: 'string' } } },
  },
] satisfies Anthropic.Beta.BetaTool[];

// ── Helpers ───────────────────────────────────────────────────────────────────

const MAX_BULK = 500;
const MAX_LINES = 30;

const field = (c: Ctx, name: string) => c.tr(`nova.field.${name}`);
const change = (c: Ctx, name: string, from: string, to: string) => c.tr('nova.lineChange', { field: field(c, name), from: from || '—', to: to || '—' });
const sum = (xs: number[]) => roundCents(xs.reduce((s, x) => s + x, 0));

/** The first MAX_LINES lines, then "…and n more". */
const capped = (c: Ctx, lines: string[]) => (lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), c.tr('nova.lineMore', { n: lines.length - MAX_LINES })] : lines);

/** A category the user named; never falls back to a default. */
function requiredCategory(c: Ctx, query: unknown): string {
  if (!str(query, 60)) throw new PlanError('which category?', categoriesOf(c.env, 'expense'));
  return categoryOf(c.env, 'expense', query);
}

/** Who pays what of one spending when the input says so; null = nothing was specified. */
export function sharesOf(c: Ctx, f: Funding, amount: number, i: Record<string, unknown>): { mine: number; otherShares?: number[] } | null {
  const given = Array.isArray(i.shares) ? (i.shares as Record<string, unknown>[]) : [];
  const me = f.participants.find((p) => p.isMe);
  const myShare = i.my_share == null ? null : roundCents(Number(i.my_share));
  if (myShare != null && (!Number.isFinite(myShare) || myShare < 0 || myShare > amount)) throw new PlanError('my_share must be between 0 and the amount');
  if (!given.length) return myShare == null ? null : { mine: myShare };
  if (!f.autoSplit) throw new PlanError('only an open tab splits each spending per person; in this tab use my_share for the user\'s part, or change the pledges with group_tab_people', undefined, { code: 'fixedTab' });

  const fixed = new Map<FundingParticipant, number>();
  if (myShare != null && me) fixed.set(me, myShare);
  for (const x of given) {
    const name = str(x?.name, 60);
    const who = isMeWord(name) ? me : personIn(c, f, name);
    if (!who) throw new PlanError('the user is not part of this tab', undefined, { code: 'notInTab' });
    if (fixed.has(who)) throw new PlanError(`${name} is listed twice`, undefined, { code: 'sharesTwice', params: { name } });
    fixed.set(who, numOf(x?.amount, `amount for ${name}`));
  }
  const { shares, sum: total, left } = fillShares(amount, f.participants.map((p) => fixed.get(p) ?? null));
  if (left < 0) throw new PlanError(`the shares add up to ${formatCurrency(total)}, more than the ${formatCurrency(amount)} bill`, undefined, { code: 'sharesOver', params: { sum: formatCurrency(total), amount: formatCurrency(amount) } });
  if (left > 0) throw new PlanError(`the shares add up to ${formatCurrency(total)} but the bill is ${formatCurrency(amount)}`, undefined, { code: 'sharesShort', params: { sum: formatCurrency(total), amount: formatCurrency(amount) } });
  const shareOf = (p: FundingParticipant) => shares[f.participants.indexOf(p)];
  return { mine: me ? shareOf(me) : 0, otherShares: f.participants.filter((p) => !p.isMe).map(shareOf) };
}

/** Category-only change, through the one route that writes nothing but category cells. */
const recategorize = (transactions: CategoryUpdate[], splits: CategoryUpdate[]): ActionRequest => post('/api/recategorize', { transactions, splits });

// ── Bulk category ─────────────────────────────────────────────────────────────

type BulkItem = { key: string; date: string; desc: string; from: string; amount: number; /** The user's own row; several when several accounts paid. */ txs: Transaction[]; splits: Split[] };

function bulkEditCategory(c: Ctx, i: Record<string, unknown>): Draft {
  // A shared expense must be recognised as one; without these reads it could be missed.
  needRead(c, 'group tabs', 'loans', 'splits');
  const { transactions } = c.env.data;
  const to = requiredCategory(c, i.new_category);
  const withTransfers = i.include_transfers === true;
  const withOthers = i.include_others_shares === true;
  const ids = [...new Set((Array.isArray(i.transaction_ids) ? i.transaction_ids : []).map((x) => str(x, 60)).filter(Boolean))];
  const start = has(i.start_date) ? dayOf(i.start_date, 'start_date') : '';
  const end = has(i.end_date) ? dayOf(i.end_date, 'end_date') : '';
  if (start && end && start > end) throw new PlanError('start_date is after end_date');
  const tab = has(i.tab) ? tabOf(c, i.tab) : null;
  const wanted = str(i.current_category, 60);
  // Any category in use counts (also an archived one), so old labels can be cleaned up.
  const inUse = [...new Set([...transactions.filter((x) => x.type !== 'income').map((x) => x.category), ...c.env.splits.map((x) => x.category)])].filter((x) => x && !OWNED_CATEGORIES.has(x));
  const from = wanted ? inUse.find((x) => x === wanted) ?? inUse.find((x) => fold(x) === fold(wanted)) : undefined;
  if (wanted && !from) throw new PlanError(`no expense has the category "${wanted}"`, inUse);
  const filtered = !!(start || end || tab || from);
  if (!ids.length && !filtered) throw new PlanError('which expenses? pass transaction_ids or at least one filter (start_date, end_date, tab, current_category)');

  const links = buildLinks(c.env);
  const txs = new Map(transactions.map((x) => [x.id, x]));
  const items = new Map<string, BulkItem>();
  let already = 0;
  let others = 0;
  let transfers = 0;
  const seen = new Set<string>();
  const add = (item: BulkItem) => {
    if (seen.has(item.key)) return;
    seen.add(item.key);
    if (item.from === to && item.splits.every((s) => s.category === to)) already += 1;
    else {
      if (item.from === to) item.from = item.splits.find((s) => s.category !== to)!.category; // only the split's label is behind
      items.set(item.key, item);
    }
  };
  const addTx = (tx: Transaction, splits: Split[] = []) => {
    const link = links.get(tx.id);
    const rows = link?.kind === 'tab_spend' ? transactions.filter((x) => x.type === 'expense' && link.spend.txIds.includes(x.id)) : paymentGroupOf(tx, transactions) ?? [tx];
    add({ key: rows[0].id, date: tx.date, desc: tx.description, from: rows.find((x) => x.category !== to)?.category ?? to, amount: sum(rows.map((x) => x.amount)), txs: rows, splits });
  };
  /** A split group: the user's own row plus the label every member carries. Returns false when the user has no share in it. */
  const addSplit = (s: Split): boolean => {
    const group = splitGroupOf(c.env.splits, s);
    const mine = txs.get(myShareIdOf(group) ?? '');
    if (mine) addTx(mine, group);
    else if (withOthers) add({ key: `split:${group[0].id}`, date: s.date, desc: s.billName, from: group.find((x) => x.category !== to)?.category ?? to, amount: 0, txs: [], splits: group });
    else return false;
    return true;
  };

  for (const id of ids) {
    const tx = txs.get(id);
    const link = links.get(id);
    const split = tx ? undefined : c.env.splits.find((x) => x.id === id);
    if (!tx && !split) throw new PlanError(`no transaction or split with id ${id}; look it up with find_transactions. Nothing was planned`);
    const refuse = (why: string): never => { throw new PlanError(`"${tx?.description ?? split?.billName}" (${id}) ${why}. Leave it out and plan again`); };
    if (split || (link?.kind === 'split' && link.role !== 'payback')) {
      if (!addSplit(split ?? (link as Extract<RowLink, { kind: 'split' }>).split)) refuse('has no share of the user\'s own to categorize; set include_others_shares only if the user wants its label changed anyway');
    } else if (link?.kind === 'tab_spend') {
      const own = link.spend.txIds.map((x) => txs.get(x)).find((x) => x?.type === 'expense');
      if (own) addTx(own);
      else refuse('is paid entirely by the others in the group tab, so it has no category');
    } else if (link || OWNED_CATEGORIES.has(tx!.category)) refuse('is a payback, loan or group transfer; its category is fixed');
    else if (tx!.type === 'income') refuse('is income, not an expense');
    else if (tx!.type === 'transfer' && !withTransfers) refuse('is a transfer; set include_transfers only if the user asked for transfers too');
    else addTx(tx!);
  }

  if (filtered) {
    const inRange = (date: string) => (!start || date >= start) && (!end || date <= end);
    for (const tx of transactions) {
      if (tx.type === 'income' || !inRange(tx.date)) continue;
      const link = links.get(tx.id);
      if (tab && !(link?.kind === 'tab_spend' && link.tab.id === tab.id)) continue;
      if (tx.type === 'transfer') {
        if (link?.kind === 'tab_spend' && link.spend.myShare <= 0 && !from) others += 1;
        const plain = !link && !OWNED_CATEGORIES.has(tx.category);
        if (!plain || (from && tx.category !== from)) continue;
        if (withTransfers) addTx(tx);
        else transfers += 1;
        continue;
      }
      if (from && tx.category !== from) continue;
      if (link?.kind === 'split') addSplit(link.split);
      else if (!link || link.kind === 'tab_spend') addTx(tx);
    }
    if (!tab) {
      const done = new Set<string>();
      for (const s of c.env.splits) {
        const group = splitGroupOf(c.env.splits, s);
        // A shared bill's own part is a separate transaction the loop above already looked at.
        if (done.has(group[0].id) || !inRange(s.date) || (from && s.category !== from) || txs.has(myShareIdOf(group) ?? '')) continue;
        done.add(group[0].id);
        if (s.category !== to && !addSplit(s)) others += 1;
      }
    }
  }

  const list = [...items.values()].sort((a, b) => b.date.localeCompare(a.date));
  if (!list.length) throw new PlanError(already ? `nothing to change: all ${already} already have the category "${to}"` : 'no expense matches; check the filters with find_transactions');
  if (list.length > MAX_BULK) throw new PlanError(`that is ${list.length} items; change at most ${MAX_BULK} at a time (narrow the dates)`);

  const updates = list.flatMap((x) => x.txs.filter((r) => r.category !== to).map((r) => ({ id: r.id, from: r.category, to })));
  const labels = list.flatMap((x) => x.splits.filter((s) => s.category !== to).map((s) => ({ id: s.id, from: s.category, to })));
  const groups = new Map<string, number[]>();
  for (const x of list) groups.set(x.from, [...(groups.get(x.from) ?? []), x.amount]);
  const lines = [
    c.tr('nova.lineBulkTotal', { n: list.length, amount: c.money(sum(list.map((x) => x.amount))) }),
    ...[...groups].sort((a, b) => b[1].length - a[1].length).map(([old, amounts]) => c.tr('nova.lineBulkGroup', { from: old || '—', to, n: amounts.length, amount: c.money(sum(amounts)) })),
    ...capped(c, list.map((x) => c.tr('nova.lineBulkItem', { date: x.date, desc: x.desc, amount: c.money(x.amount), from: x.from || '—' }))),
  ];
  if (already) lines.push(c.tr('nova.lineSkippedSame', { n: already, category: to }));
  if (others) lines.push(c.tr('nova.lineSkippedOthers', { n: others }));
  if (transfers) lines.push(c.tr('nova.lineSkippedTransfers', { n: transfers }));
  lines.push(c.tr('nova.lineCategoryOnly'));
  return {
    title: c.tr('nova.titleBulkCategory', { n: list.length, category: to }),
    lines,
    risky: true,
    request: recategorize(updates, labels),
    guard: list.map((x) => [x.key, x.date, x.desc, x.amount]), // the card's rows and total
  };
}

// ── Group tab spendings ───────────────────────────────────────────────────────

function spendOf(c: Ctx, id: unknown): { f: Funding; s: FundingSpend; rows: Transaction[] } {
  needRead(c, 'group tabs');
  const link = buildLinks(c.env).get(str(id, 60));
  if (link?.kind !== 'tab_spend') throw new PlanError('no group tab spending with that id; look it up with find_transactions (tab filter)');
  return { f: link.tab, s: link.spend, rows: c.env.data.transactions.filter((x) => link.spend.txIds.includes(x.id)) };
}

const spendLine = (c: Ctx, s: FundingSpend) => c.tr('nova.lineSpend', { amount: c.money(s.amount), desc: s.description, account: paidText(c, spendPayments(s)), date: s.date, mine: c.money(s.myShare) });
const othersOf = (f: Funding) => f.participants.filter((p) => !p.isMe);

/**
 * Shares can't go below $0, so when a re-split left someone with less than this one
 * spending added to them, taking it back exactly is impossible. Refuse rather than
 * save shares that no longer add up to what was spent.
 */
function checkShares(before: Funding, after: Funding, expected: number) {
  if (before.autoSplit && Math.abs(totalContribution(after.participants) - totalContribution(before.participants) - expected) > 0.005) {
    throw new PlanError('this tab was re-split by hand, so one person\'s share is smaller than their part of this spending and the shares would no longer add up. Re-split the tab equally with group_tab_people first, then try again');
  }
}

/** What the change means for paybacks: who is now owed a refund, and whether an archived tab reopens. */
function settle(c: Ctx, before: Funding, after: Funding): { funding: Funding; lines: string[] } {
  const lines = after.participants.flatMap((p, n) => {
    const over = participantOverpaid(p, after.repayments);
    return over > participantOverpaid(before.participants[n], before.repayments)
      ? [c.tr('nova.lineToRefund', { name: p.name, paid: c.money(participantRepaid(after.repayments, p)), share: c.money(p.contributed), amount: c.money(over) })] : [];
  });
  const owesMore = after.participants.some((p, n) => participantOwed(p, after.repayments) > participantOwed(before.participants[n], before.repayments));
  if (!before.closed || !owesMore) return { funding: after, lines };
  return { funding: { ...after, closed: false }, lines: [...lines, c.tr('nova.lineReopen')] };
}

function editGroupSpending(c: Ctx, i: Record<string, unknown>): Draft {
  const { f, s, rows } = spendOf(c, i.spending_id);
  const amount = has(i.amount) ? amountOf(i.amount) : s.amount;
  const date = has(i.date) ? dayOf(i.date, 'date') : s.date;
  const description = str(i.description, 100) || s.description;
  const oldPaid = spendPayments(s);
  const paid = paymentsIn(c, i.payments, amount) ?? (has(i.account) ? [{ account: accountOf(c, i.account).id, amount }] : scalePayments(oldPaid, amount));
  const several = paid.length > 1;
  const custom = hasCustomShares(f, s.key);
  const oldOthers = f.autoSplit ? spendOtherShares(f, s.key, roundCents(s.amount - s.myShare)) : [];

  let { mine, otherShares } = sharesOf(c, f, amount, i) ?? { mine: s.myShare, otherShares: undefined as number[] | undefined };
  if (!has(i.my_share) && !otherShares && amount !== s.amount) {
    if (f.autoSplit && custom) [mine, ...otherShares] = allocateCents(amount, [s.myShare, ...oldOthers]);
    else if (f.autoSplit && s.myShare === defaultMyShare(f, s.amount)) mine = defaultMyShare(f, amount); // split equally: stays equal
    else [mine] = allocateCents(amount, [s.myShare, roundCents(s.amount - s.myShare)]);
  }
  if (has(i.category) && mine <= 0) throw new PlanError('the user has no share of this spending, so there is no expense to categorize');
  const category = has(i.category) ? requiredCategory(c, i.category) : s.myShare > 0 ? s.category : f.defaultCategory || 'Other';

  const lines = [spendLine(c, s)];
  if (description !== s.description) lines.push(change(c, 'description', s.description, description));
  if (date !== s.date) lines.push(change(c, 'date', s.date, date));
  if (amount !== s.amount) lines.push(change(c, 'amount', c.money(s.amount), c.money(amount)));
  if (several || oldPaid.length > 1 ? !samePayments(paid, oldPaid) : paid[0].account !== oldPaid[0].account) lines.push(change(c, 'account', paidText(c, oldPaid), paidText(c, paid)));
  if (mine > 0 && (category !== s.category || s.myShare <= 0)) lines.push(change(c, 'category', s.myShare > 0 ? s.category : '', category));
  const title = c.tr('nova.titleEditSpend', { tab: f.description });
  const own = rows.filter((x) => x.type === 'expense');
  const input = { amount, mine, account: paid[0].account, payments: several ? paid : undefined, description, date, category, otherShares };
  const sameShares = mine === s.myShare && (!otherShares || otherShares.every((x, n) => x === oldOthers[n]));

  if (sameShares && lines.length === 1) throw new PlanError('nothing to change');
  if (own.length && sameShares && lines.length === 2 && category !== s.category) {
    return { title, lines: [...lines, c.tr('nova.lineCategoryOnly')], risky: true, request: recategorize(own.map((x) => ({ id: x.id, from: x.category, to: category })), []), guard: rows };
  }

  const plan = planSpendEdit(f, s, input, c.env.data.transactions, c.tr('funding.reimburseDefault', { desc: description }));
  const me = f.participants.some((p) => p.isMe);
  checkShares(f, plan.funding, roundCents(amount - s.amount - (me ? 0 : mine - s.myShare)));
  if (mine !== s.myShare) lines.push(c.tr('nova.lineShare', { name: c.tr('funding.me'), from: c.money(s.myShare), to: c.money(mine) }));
  const key = plan.addTxs[0].createdAt ?? s.key;
  if (f.autoSplit) {
    const next = spendOtherShares(plan.funding, key, roundCents(amount - mine));
    lines.push(...capped(c, othersOf(f).flatMap((p, n) => (next[n] === oldOthers[n] ? [] : [c.tr('nova.lineShare', { name: p.name, from: c.money(oldOthers[n]), to: c.money(next[n]) })]))));
  }
  const paidBack = spendReimbursements(f, s.key);
  const paidBackNow = spendReimbursements(plan.funding, key);
  if (paidBack.length && !paidBackNow.length) lines.push(c.tr('nova.lineReimburseDropped'));
  for (const r of paidBackNow) {
    if (paidBack.some((x) => x.amount === r.amount && x.account === r.account)) continue;
    lines.push(c.tr(r.noTransfer ? 'nova.lineReimburseMarkUpdated' : 'nova.lineReimburseUpdated', { amount: c.money(r.amount), account: c.acct(r.account) }));
  }
  const after = settle(c, f, plan.funding);
  return { title, lines: [...lines, ...after.lines], risky: true, request: post('/api/funding', { ...plan, funding: after.funding }), base: { funding: f }, guard: { rows, effects: after.lines } };
}

function deleteGroupSpending(c: Ctx, i: Record<string, unknown>): Draft {
  const { f, s, rows } = spendOf(c, i.spending_id);
  const plan = planSpendRemoval(f, s);
  checkShares(f, plan.funding, -roundCents(s.amount - (f.participants.some((p) => p.isMe) ? 0 : s.myShare)));
  const lines = [spendLine(c, s), ...spendPayments(s).map((p) => c.tr('nova.lineBackTo', { amount: c.money(p.amount), account: c.acct(p.account) }))];
  if (f.autoSplit) {
    lines.push(...capped(c, plan.funding.participants.flatMap((p, n) => {
      const was = f.participants[n].contributed;
      return was === p.contributed ? [] : [c.tr('nova.lineTabShare', { name: p.isMe ? c.tr('funding.me') : p.name, from: c.money(was), to: c.money(p.contributed) })];
    })));
  }
  for (const r of spendReimbursements(f, s.key)) lines.push(c.tr(r.noTransfer ? 'nova.lineReimburseUnmarked' : 'nova.lineReimburseReversed', { amount: c.money(r.amount), account: c.acct(r.account) }));
  const after = settle(c, f, plan.funding);
  return { title: c.tr('nova.titleDeleteSpend', { tab: f.description }), lines: [...lines, ...after.lines], risky: true, request: post('/api/funding', { ...plan, funding: after.funding }), base: { funding: f }, guard: { rows, effects: after.lines } };
}

// ── Split expenses ────────────────────────────────────────────────────────────

function editSplit(c: Ctx, i: Record<string, unknown>): Draft {
  needRead(c, 'splits', 'contacts');
  const id = str(i.split_id, 60);
  const link = buildLinks(c.env).get(id);
  const picked = c.env.splits.find((x) => x.id === id) ?? (link?.kind === 'split' && link.role !== 'payback' ? link.split : undefined);
  if (!picked) throw new PlanError('no split with that id; look it up with people_owed or find_transactions');
  const group = splitGroupOf(c.env.splits, picked);
  const first = group[0];
  const oneOff = isOneOffSplit(first);
  const myRows = oneOff ? myShareRows(group, c.env.data.transactions) : [];
  const [myTx] = myRows;
  const oldMine = sum(myRows.map((x) => x.amount));
  const oldCategory = myTx?.category ?? first.category;

  const nowName = new Map(c.env.contacts.map((x) => [x.id, x.name]));
  const who = (s: Split) => nowName.get(s.contactId) || s.contactName;
  // Someone whose share came from two accounts has two records: here they are one person.
  const people = [...new Set(group.map((s) => s.contactId || s.id))].map((key) => {
    const records = group.filter((s) => (s.contactId || s.id) === key);
    return { ...records[0], amount: sum(records.map((s) => s.amount)), repaidAmount: sum(records.map((s) => s.repaidAmount || 0)), settled: records.some((s) => s.settled), settleTxId: records.find((s) => s.settleTxId)?.settleTxId };
  });
  const oldPaid = splitPayments(group, myRows);
  const several = oldPaid.length > 1 && oldPaid.every((x) => x.account);
  const amounts = new Map(people.map((s) => [s.id, s.amount]));
  let mine = oldMine;
  const named = new Set<string>();
  for (const x of Array.isArray(i.shares) ? (i.shares as Record<string, unknown>[]) : []) {
    const name = str(x?.name, 60);
    const value = numOf(x?.amount, `amount for ${name}`);
    if (isMeWord(name)) {
      if (!oneOff) throw new PlanError('the user\'s own part of a shared bill is a separate transaction; change it with edit_transaction');
      mine = value;
      continue;
    }
    const exact = people.filter((s) => fold(who(s)) === fold(name) || fold(s.contactName) === fold(name));
    const hits = exact.length ? exact : people.filter((s) => nameMatches(who(s), name));
    if (hits.length !== 1) throw new PlanError(`${hits.length ? 'several people match' : 'nobody on this split matches'} "${name}" (new people: add another split with split_expense)`, people.map(who));
    if (!exact.length) c.flags.loose = true;
    const [s] = hits;
    if (named.has(s.id)) throw new PlanError(`${who(s)} is listed twice`);
    named.add(s.id);
    if (value !== s.amount && s.settleTxId) throw new PlanError(`${who(s)}'s share was already settled in full; change it on the Transactions page`);
    if (value === 0 && ((s.repaidAmount || 0) > 0 || s.settled)) throw new PlanError(`${who(s)} already paid something back for this, so they can't be taken off it`);
    amounts.set(s.id, value);
  }
  const members = people.filter((s) => (amounts.get(s.id) ?? 0) > 0);
  if (!members.length) throw new PlanError('at least one other person must keep a share; to drop the whole split use delete_record owed_item');

  const category = has(i.category) ? requiredCategory(c, i.category) : oldCategory;
  const description = str(i.description, 100) || first.billName;
  const date = has(i.date) ? dayOf(i.date, 'date') : first.date;
  const total = (m: number, xs: Iterable<number>) => sum([m, ...xs]);
  const oldTotal = total(oldMine, people.map((s) => s.amount));
  const newTotal = total(mine, amounts.values());

  const lines = [c.tr('nova.lineSplitNow', { desc: first.billName, amount: c.money(oldTotal), n: people.length + (oldMine > 0 ? 1 : 0), date: first.date, category: oldCategory || '—' })];
  const relabel = has(i.category) && (oldCategory !== category || group.some((s) => s.category !== category));
  if (relabel) lines.push(change(c, 'category', oldCategory, category));
  const onlyLabel = relabel && lines.length === 2;
  if (description !== first.billName) lines.push(change(c, 'description', first.billName, description));
  if (date !== first.date) lines.push(change(c, 'date', first.date, date));
  // An own row someone moved to another account comes back to the split's, unless several really paid.
  const accountLines = !several && myTx && myTx.account !== first.account ? 1 : 0;
  if (accountLines) lines.push(change(c, 'account', c.acct(myTx.account), c.acct(first.account)));
  if (mine !== oldMine) lines.push(c.tr('nova.lineShare', { name: c.tr('funding.me'), from: c.money(oldMine), to: c.money(mine) }));
  for (const s of people) {
    const next = amounts.get(s.id) ?? 0;
    if (next === s.amount) continue;
    lines.push(next > 0 ? c.tr('nova.lineShare', { name: who(s), from: c.money(s.amount), to: c.money(next) }) : c.tr('nova.lineOffSplit', { name: who(s), amount: c.money(s.amount) }));
    if (next > 0 && (s.repaidAmount || 0) > next) lines.push(c.tr('nova.linePaidMore', { name: who(s), paid: c.money(s.repaidAmount), share: c.money(next) }));
  }
  if (newTotal !== oldTotal) lines.push(change(c, 'amount', c.money(oldTotal), c.money(newTotal)));
  const paid = several ? scalePayments(oldPaid, newTotal) : null;
  if (paid && newTotal !== oldTotal) lines.push(change(c, 'account', paidText(c, oldPaid), paidText(c, paid)));
  if (lines.length === 1 + accountLines) throw new PlanError('nothing to change');

  const title = c.tr('nova.titleEditSplit', { desc: first.billName });
  const guard = { group, myRows };
  const billNote = oneOff ? [] : [c.tr('nova.lineBillPartSeparate')];
  if (onlyLabel && lines.length === 2 + accountLines) {
    const labels = group.filter((s) => s.category !== category).map((s) => ({ id: s.id, from: s.category, to: category }));
    const own = myRows.filter((x) => x.category !== category).map((x) => ({ id: x.id, from: x.category, to: category }));
    return { title, lines: [...lines.slice(0, 2), ...billNote, c.tr('nova.lineCategoryOnly')], risky: true, request: recategorize(own, labels), guard };
  }
  let requests: SplitGroupRequest[];
  try {
    requests = planSplitGroupEdit({
      originals: group,
      members: members.map((s) => ({ contactId: s.contactId, name: s.contactName, amount: amounts.get(s.id)! })),
      description, date, account: first.account, category, myShare: mine, myRows, payments: paid ?? undefined,
      frontedDescription: (name) => t('bills.txFronted', c.env.lang, { name, bill: description }),
    });
  } catch (e) {
    if (e instanceof PaidBackError) throw new PlanError(`${e.person} already paid part of this back, so it can't be moved between the accounts that paid; change it on the Transactions page`);
    throw e;
  }
  return { title, lines: [...lines, ...billNote], risky: true, requests, guard };
}

// ── Group tab settings ────────────────────────────────────────────────────────

function saveGroupTab(c: Ctx, i: Record<string, unknown>): Draft {
  needRead(c, 'group tabs');
  const existing = has(i.tab) ? tabOf(c, i.tab) : null;
  const name = str(i.name, 80);
  const people = (Array.isArray(i.people) ? i.people : []).map((x) => str(x, 60)).filter(Boolean);
  if (name && c.env.fundings.some((f) => f.id !== existing?.id && fold(f.description) === fold(name))) throw new PlanError(`a group tab named "${name}" already exists`);
  const defaultCategory = typeof i.default_category !== 'string' ? existing?.defaultCategory : i.default_category.trim() ? requiredCategory(c, i.default_category) : undefined;
  const categoryNote = c.tr('nova.lineDefaultCategory');

  if (existing) {
    if (people.length || has(i.account) || i.include_me != null) throw new PlanError('people and shares of an existing tab are changed with group_tab_people; its account on the Funding page');
    const funding: Funding = { ...existing, description: name || existing.description, defaultCategory };
    const lines: string[] = [];
    if (funding.description !== existing.description) lines.push(change(c, 'name', existing.description, funding.description));
    if (funding.defaultCategory !== existing.defaultCategory) lines.push(change(c, 'defaultCategory', existing.defaultCategory ?? '', defaultCategory ?? ''), categoryNote);
    if (!lines.length) throw new PlanError('nothing to change');
    return { title: c.tr('nova.titleTabEdit', { tab: existing.description }), lines, risky: false, request: post('/api/funding', { funding, addTxs: [], removeTxIds: [] }), base: { funding: existing } };
  }

  if (!name) throw new PlanError('name is required');
  if (!people.length) throw new PlanError('who is in it? give at least one other person');
  if (people.some(isMeWord)) throw new PlanError('the user joins with include_me, not by name');
  if (new Set(people.map(fold)).size !== people.length) throw new PlanError('the same person is listed twice');
  const account = has(i.account) ? accountOf(c, i.account) : undefined;
  const participants: FundingParticipant[] = [
    ...(i.include_me === false ? [] : [{ id: generateId(), name: c.tr('funding.me'), contributed: 0, isMe: true }]),
    ...people.map((p) => ({ id: generateId(), name: p, contributed: 0, isMe: false })),
  ];
  const funding: Funding = {
    id: generateId(), description: name, account: account?.id ?? '', date: ymd(c.env.now), kind: 'virtual', autoSplit: true, participants,
    totalContributed: 0, spent: 0, contributionTxId: '', spendTxIds: [], repayments: [], closed: false, ...(defaultCategory ? { defaultCategory } : {}),
  };
  const lines = [c.tr('nova.lineTabPeople', { names: participants.map((p) => p.name).join(', ') })];
  if (account) lines.push(c.tr('nova.lineKV', { field: field(c, 'account'), value: account.name }));
  if (defaultCategory) lines.push(c.tr('nova.lineKV', { field: field(c, 'defaultCategory'), value: defaultCategory }));
  lines.push(c.tr('nova.lineTabOpen'));
  return { title: c.tr('nova.titleTabCreate', { tab: name }), lines, risky: false, request: post('/api/funding', { funding, addTxs: [], removeTxIds: [] }) };
}

// ── Who shares a bill ─────────────────────────────────────────────────────────

function editBillPeople(c: Ctx, i: Record<string, unknown>): Draft {
  needRead(c, 'contacts');
  const bill = billOf(c, i.bill);
  if (!Array.isArray(i.people)) throw new PlanError('people is required (an empty list = nobody shares it)');
  const rows = (i.people as Record<string, unknown>[]).filter((p) => str(p?.name, 60));
  if (rows.some((p) => isMeWord(str(p.name, 60)))) throw new PlanError('list only the other people; the user pays whatever is left');
  const people = rows.map((p) => ({ ...personOf(c, p.name, i.new_people === true), amount: has(p.amount) ? numOf(p.amount, `amount for ${str(p.name, 60)}`) : null }));
  if (new Set(people.map((p) => p.contact.id)).size !== people.length) throw new PlanError('the same person is listed twice');
  const { shares, over } = resolveSplit(bill.amount, people.map((p) => p.amount), true);
  if (over) throw new PlanError(`the shares add up to more than the ${formatCurrency(bill.amount)} bill`);
  const parts = people.map((p, n) => ({ contactId: p.contact.id, amount: roundCents(shares[n]) })).filter((p) => p.amount > 0);
  if (rows.length && !parts.length) throw new PlanError('everyone\'s share is $0; pass an empty list to stop sharing the bill');
  const next: Bill = { ...bill, splitContactId: '', splitAmount: undefined, splitParticipants: parts.length ? parts : undefined };

  const contacts = new Map<string, Contact>([...c.env.contacts, ...people.map((p) => p.contact)].map((x) => [x.id, x]));
  const name = (id: string) => contacts.get(id)?.name ?? '?';
  const before = new Map(billParticipants(bill).map((p) => [p.contactId, p.amount]));
  const lines: string[] = [];
  for (const p of parts) {
    const old = before.get(p.contactId);
    if (old === undefined) lines.push(c.tr('nova.lineShareNew', { name: name(p.contactId), to: c.money(p.amount) }));
    else if (old !== p.amount) lines.push(c.tr('nova.lineShare', { name: name(p.contactId), from: c.money(old), to: c.money(p.amount) }));
  }
  for (const [id, amount] of before) if (!parts.some((p) => p.contactId === id)) lines.push(c.tr('nova.lineOffSplit', { name: name(id), amount: c.money(amount) }));
  if (!lines.length) throw new PlanError('nothing to change');
  lines.unshift(c.tr('nova.lineKV', { field: field(c, 'amount'), value: c.money(bill.amount) }));
  if (myBillShare(next) !== myBillShare(bill)) lines.push(c.tr('nova.lineShare', { name: c.tr('funding.me'), from: c.money(myBillShare(bill)), to: c.money(myBillShare(next)) }));
  lines.push(c.tr('nova.lineFuturePayments'));
  const used = new Set(parts.map((p) => p.contactId));
  return { title: c.tr('nova.titleBillPeople', { name: bill.name }), lines, risky: true, requests: [...people.flatMap((p) => (p.create && used.has(p.contact.id) ? [p.create] : [])), post('/api/bills', next)], guard: bill };
}

// ── Undo ──────────────────────────────────────────────────────────────────────

/** Readable columns per tab: [column, field label, is money]. */
const SHOWN: Record<string, [number, string, boolean?][]> = {
  Transactions: [[1, 'date'], [2, 'description'], [3, 'amount', true], [5, 'category'], [6, 'account']],
  Accounts: [[1, 'name'], [3, 'institution'], [5, 'last4'], [9, 'creditLimit', true], [11, 'apr'], [15, 'minBalance', true]],
  Splits: [[2, 'description'], [5, 'amount', true], [6, 'category'], [8, 'date'], [13, 'paidBack', true]],
  Loans: [[5, 'amount', true], [6, 'paidBack', true], [7, 'date'], [8, 'note']],
  Bills: [[1, 'name'], [2, 'amount', true], [4, 'nextDue'], [5, 'account'], [6, 'category']],
  Budgets: [[1, 'category'], [2, 'amount', true]],
  Goals: [[1, 'name'], [2, 'target', true], [3, 'saved', true], [4, 'deadline']],
  Contacts: [[1, 'name']],
  Subscriptions: [[1, 'merchant'], [2, 'amount', true], [4, 'startDate'], [5, 'category'], [6, 'account'], [8, 'note']],
  Funding: [[1, 'name'], [6, 'spent', true], [17, 'defaultCategory']],
};

/** Per-person changes between two saved participants_json cells of a group tab. */
function shareChanges(c: Ctx, now: Cell | undefined, then: Cell | undefined): string[] {
  const read = (v: Cell | undefined): FundingParticipant[] => { try { return JSON.parse(String(v ?? '[]')) as FundingParticipant[]; } catch { return []; } };
  const key = (p: FundingParticipant) => p.id || p.name;
  const old = new Map(read(then).map((p) => [key(p), p]));
  const cur = new Map(read(now).map((p) => [key(p), p]));
  return [...new Set([...cur.keys(), ...old.keys()])].flatMap((k) => {
    const [a, b] = [cur.get(k), old.get(k)];
    if (a && b && a.contributed === b.contributed) return [];
    return [c.tr('nova.lineShare', { name: (a ?? b)!.name, from: a ? c.money(a.contributed) : '—', to: b ? c.money(b.contributed) : '—' })];
  });
}

function undoAction(c: Ctx, i: Record<string, unknown>): Draft {
  if (!c.env.undo) throw new PlanError('the action history could not be read right now; try again');
  const { actions, raw } = c.env.undo;
  const action = pickAction(actions, str(i.action_id, 20));
  if ('error' in action) throw new PlanError(action.error);
  const plan = planUndo(action, raw);
  if ('conflict' in plan) throw new PlanError(plan.conflict);

  const show = (label: string, v: Cell | undefined, money?: boolean) => (money && v !== '' && v != null ? c.money(Number(v)) : label === 'account' && v ? c.acct(String(v)) : String(v ?? ''));
  const txLine = (r: Cell[]) => c.tr('nova.lineTx', { amount: c.money(Number(r[3]) || 0), desc: String(r[2] ?? ''), category: String(r[5] ?? ''), account: c.acct(String(r[6] || r[7] || '')), date: String(r[1] ?? '') });
  /** [column, now, after the undo] for a changed row. */
  const cellsOf = (x: RowChange): [number, Cell | undefined, Cell | undefined][] => (x.c ? x.c.map(([col, b, a]) => [col, a, b]) : (x.a ?? []).map((v, col) => [col, v, x.b?.[col]]));
  const kind = (tab: string) => c.tr(`nova.tab.${tab}`);

  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  const categories = new Map<string, { n: number; amount: number }>();
  const amountsNow = new Map((raw.Transactions ?? []).map((r) => [String(r[0]), Number(r[3]) || 0]));
  let total = 0;
  for (const x of action.changes) {
    const isTx = x.t === 'Transactions';
    if (isTx) total += amountsNow.get(x.id) ?? (Number(x.b?.[3]) || 0);
    if (x.a && !x.b) { removed.push(isTx ? txLine(x.a) : `${kind(x.t)} — ${rowName(x.t, x.a)}`); continue; }
    if (x.b && !x.a) { added.push(isTx ? txLine(x.b) : `${kind(x.t)} — ${rowName(x.t, x.b)}`); continue; }
    if (x.t === 'Splits' && x.c?.every(([col]) => col === 6)) continue; // a split's label follows its expense
    if (isTx && x.c?.length === 1 && x.c[0][0] === 5) {
      const key = JSON.stringify([x.c[0][2], x.c[0][1]]);
      const g = categories.get(key) ?? { n: 0, amount: 0 };
      categories.set(key, { n: g.n + 1, amount: roundCents(g.amount + (amountsNow.get(x.id) ?? 0)) });
      continue;
    }
    const row = raw[x.t]?.find((r) => String(r[0]) === x.id);
    const shown = cellsOf(x).flatMap(([col, now, then]) => {
      const f = SHOWN[x.t]?.find(([k]) => k === col);
      return f && String(now ?? '') !== String(then ?? '') ? [change(c, f[1], show(f[1], now, f[2]), show(f[1], then, f[2]))] : [];
    });
    if (x.t === 'Funding' && x.a && x.b) shown.push(...shareChanges(c, x.a[4], x.b[4]));
    const label = `${kind(x.t)} — ${rowName(x.t, row)}`;
    if (shown.length) changed.push(`${label}: ${shown.join(' · ')}`);
    else if (x.t !== 'Accounts') changed.push(`${label}: ${c.tr('nova.undoRestored')}`);
  }
  const splitLabels = action.changes.filter((x) => x.t === 'Splits' && x.c?.every(([col]) => col === 6));
  const touchesTx = action.changes.some((x) => x.t === 'Transactions');
  const lines = [
    c.tr('nova.lineUndoWhat', { title: action.title, date: action.at.slice(0, 10) }),
    touchesTx ? c.tr('nova.lineBulkTotal', { n: action.changes.filter((x) => x.t === 'Transactions').length, amount: c.money(roundCents(total)) }) : '',
    ...[...categories].map(([key, g]) => {
      const [from, to] = JSON.parse(key) as string[];
      return c.tr('nova.lineBulkGroup', { from: from || '—', to: to || '—', n: g.n, amount: c.money(g.amount) });
    }),
    ...capped(c, [
      ...removed.map((x) => c.tr('nova.lineUndoRemove', { what: x })),
      ...added.map((x) => c.tr('nova.lineUndoRestore', { what: x })),
      ...changed,
      ...(!touchesTx && splitLabels.length ? [change(c, 'category', String(splitLabels[0].c![0][2]), String(splitLabels[0].c![0][1]))] : []),
    ]),
    ...plan.accounts.filter((a) => a.from !== a.to).map((a) => c.tr('nova.lineUndoBalance', { account: a.name, from: c.money(a.from), to: c.money(a.to) })),
  ].filter(Boolean);
  return {
    title: c.tr('nova.titleUndo', { title: action.title }),
    lines,
    risky: true,
    request: post('/api/undo', { id: action.id, at: action.at }),
    guard: { run: `run ${action.at}`, plan },
  };
}

export const EDIT_PLANNERS: Record<string, (c: Ctx, i: Record<string, unknown>) => Draft> = {
  bulk_edit_category: bulkEditCategory,
  edit_group_spending: editGroupSpending,
  delete_group_spending: deleteGroupSpending,
  edit_split: editSplit,
  save_group_tab: saveGroupTab,
  edit_bill_people: editBillPeople,
  undo_action: undoAction,
};
