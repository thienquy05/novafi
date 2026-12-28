import { createHash } from 'crypto';
import type Anthropic from '@anthropic-ai/sdk';
import { t } from '@/lib/i18n';
import { roundCents } from '@/lib/calculations';
import { formatCurrency, generateId } from '@/lib/utils';
import {
  repaymentBelongsTo, buildRefundTx, buildRepayTx, defaultMyShare, groupFundingSpends, isRealPool, markReimbursed, needsReimbursement,
  participantOverpaid, participantOwed, participantRepaid, planSpendAdd, planVirtualPoolEdit, resplitOpenTab, spendPayments, splitCents,
} from '@/lib/funding';
import { buildLoanTx } from '@/lib/loans';
import { buildPaymentTxs, paidWithSeveral, paymentGroupOf, samePayments, type PaymentPart } from '@/lib/paymentSplit';
import { buildSplitTx, splitRemaining } from '@/lib/splits';
import { fold, nameMatches } from '@/lib/ai/tools';
import {
  ACCOUNT, CONFIRM_FIRST, DATE, PAYMENTS, PlanError, TAB, accountOf, amountOf, categoryOf, dateOf, has, isMeWord, makeCtx, needRead, paidText, paymentsIn, personIn, pickByName,
  post, scalePayments, send, str, tabOf,
  type ActionEnv, type ActionRequest, type Ctx, type Draft, type PlanResult,
} from '@/lib/ai/actionCore';
import { RECORD_PLANNERS, RECORD_TOOLS } from '@/lib/ai/actions-records';
import { EDIT_PLANNERS, EDIT_TOOLS, SHARES, sharesOf } from '@/lib/ai/actions-edits';
import { OWNED_CATEGORIES, buildLinks, type RowLink } from '@/lib/ai/links';

export type { ActionEnv, ActionPath, ActionPlan, ActionRequest, PlanResult } from '@/lib/ai/actionCore';
import { NOTE_MARK } from '@/lib/ai/shared';
import type { Funding, FundingParticipant, Loan, Split, Transaction } from '@/types';

// Nova's WRITE actions: transactions, transfers, group tabs and loan/split
// paybacks here; bills, budgets, goals, accounts, paychecks, subscriptions,
// people and bulk paybacks in lib/ai/actions-records.ts; bulk category changes,
// group spendings, splits, tab settings and undo in lib/ai/actions-edits.ts. Nova never writes directly: a tool call only PLANS. planAction()
// validates the input against the user's data and returns a preview (title +
// lines) and the exact request one of the existing write routes would get from
// the manual UI — so balances, linked records and caches follow the same code
// path as a tap in the app. The chat shows the plan as a card; the client runs it
// through /api/advisor/execute, which re-plans against fresh data and refuses if
// the fingerprint changed ("what you saw is what runs"). EVERY plan waits for the
// user's OK — the Confirm button on its card, or a typed "yes" to the reply that
// proposed it — and cards run one after another, never in parallel.

export const ACTION_TOOLS = [
  {
    name: 'add_transaction',
    description: 'Record a new expense or income ("I spent $24 on lunch with Chase"). One purchase paid with several accounts ("$60 dinner, half cash half card") is one call with payments.',
    input_schema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['expense', 'income'] },
        amount: { type: 'number', description: 'Positive USD amount.' },
        description: { type: 'string' },
        category: { type: 'string', description: 'One of the categories from accounts_and_tabs; default Other / Other Income.' },
        account: ACCOUNT('Account paid with / received into; required unless payments is given'),
        payments: PAYMENTS,
        date: DATE,
        tags: { type: 'array', items: { type: 'string' } },
        confirm_first: CONFIRM_FIRST,
      },
      required: ['type', 'amount', 'description'],
    },
  },
  {
    name: 'transfer_money',
    description: 'Move money between two of the user\'s accounts (also paying a credit card from checking).',
    input_schema: {
      type: 'object',
      properties: {
        from: ACCOUNT('From'),
        to: ACCOUNT('To'),
        amount: { type: 'number' },
        description: { type: 'string' },
        date: DATE,
        confirm_first: CONFIRM_FIRST,
      },
      required: ['from', 'to', 'amount'],
    },
  },
  {
    name: 'edit_transaction',
    description: 'Change one existing transaction by its id (from find_transactions, rows whose editWith is edit_transaction). Only the given fields change. An expense paid with several accounts (paidWith) is changed as one: amount is its full amount, account makes one account pay all of it, payments sets who pays what. For the category of several rows use bulk_edit_category once.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        amount: { type: 'number' },
        description: { type: 'string' },
        category: { type: 'string' },
        date: DATE,
        account: ACCOUNT('New account (income/expense only)'),
        payments: PAYMENTS,
        confirm_first: CONFIRM_FIRST,
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_transaction',
    description: 'Delete one transaction by its id (from find_transactions); its balance effect is reversed. An expense paid with several accounts is deleted as a whole. Always waits for OK.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'group_tab_spend',
    description: 'Log a bill paid for a group tab. Open tabs split it: your share defaults to amount ÷ everyone, the rest is added to what each other person owes; give shares when people pay different amounts. Always waits for OK.',
    input_schema: {
      type: 'object',
      properties: {
        tab: TAB,
        amount: { type: 'number' },
        description: { type: 'string' },
        account: ACCOUNT('Account or card it was paid with (real pools default to the pool account)'),
        payments: PAYMENTS,
        my_share: { type: 'number', description: 'The user\'s own part; default equal share (open tab) or 0 (other tabs).' },
        shares: SHARES,
        category: { type: 'string', description: 'Default: the tab\'s default category, else Other.' },
        date: DATE,
      },
      required: ['tab', 'amount'],
    },
  },
  {
    name: 'group_tab_payback',
    description: 'Someone in a group tab paid the user back.',
    input_schema: {
      type: 'object',
      properties: { tab: TAB, person: { type: 'string' }, amount: { type: 'number' }, account: ACCOUNT('Account the money landed in'), date: DATE, confirm_first: CONFIRM_FIRST },
      required: ['tab', 'person', 'amount', 'account'],
    },
  },
  {
    name: 'group_tab_refund',
    description: 'Record that the user sent money back to someone who had paid more than their share (shown as "to refund" after a re-split). Always waits for OK.',
    input_schema: {
      type: 'object',
      properties: { tab: TAB, person: { type: 'string' }, amount: { type: 'number', description: 'Default: the full amount to refund.' }, account: ACCOUNT('Account the refund was sent from'), date: DATE },
      required: ['tab', 'person', 'account'],
    },
  },
  {
    name: 'group_tab_reimburse',
    description: 'Mark spendings of a group vault (real pool) as reimbursed: they were paid with the user\'s own account or card and the pool pays that account back. move_money false = the user ALREADY moved the money, only the status changes (no transaction, no balance change); true = record the transfer from the pool\'s account to the account that paid, now. If the user did not say which, ask. Give spending_ids (ids from accounts_and_tabs) or all=true for every spending owed back right now; later spendings stay open. Undo is on the Funding page. Always waits for OK.',
    input_schema: {
      type: 'object',
      properties: {
        tab: TAB,
        spending_ids: { type: 'array', items: { type: 'string' }, description: 'Spending ids from accounts_and_tabs. Omit when all is true.' },
        all: { type: 'boolean', description: 'true = every spending currently owed back.' },
        move_money: { type: 'boolean' },
        date: { type: 'string', description: 'When it was reimbursed, YYYY-MM-DD; default today.' },
      },
      required: ['tab', 'move_money'],
    },
  },
  {
    name: 'group_tab_people',
    description: 'Add/remove people in a virtual group tab and re-split. split "equal" = everything spent so far (open tab) or the pool total (fixed-pledge tab) divided equally over the new roster, the user included if they are in the tab; "custom" = given amounts per person, anyone not named splits the rest equally; "keep" = shares unchanged (new people start at 0). People who already paid back more than their new share are marked "to refund" (no money moves until group_tab_refund). Removing someone reverses their paybacks. Always waits for OK.',
    input_schema: {
      type: 'object',
      properties: {
        tab: TAB,
        add: { type: 'array', items: { type: 'string' }, description: 'New people\'s names.' },
        remove: { type: 'array', items: { type: 'string' } },
        split: { type: 'string', enum: ['equal', 'custom', 'keep'] },
        amounts: {
          type: 'array',
          description: 'For split "custom": each person\'s total share. Use "me" for the user.',
          items: { type: 'object', properties: { name: { type: 'string' }, amount: { type: 'number' } }, required: ['name', 'amount'] },
        },
      },
      required: ['tab', 'split'],
    },
  },
  {
    name: 'group_tab_archive',
    description: 'Archive (wrap up) or reopen a group tab. No money moves.',
    input_schema: { type: 'object', properties: { tab: TAB, archived: { type: 'boolean' } }, required: ['tab', 'archived'] },
  },
  {
    name: 'record_payback',
    description: 'A payback on a personal loan or a bill/expense split (from people_owed): a person paid the user back, or the user repaid a loan they borrowed. Amount is capped at what is left.',
    input_schema: {
      type: 'object',
      properties: {
        person: { type: 'string' },
        amount: { type: 'number' },
        item_id: { type: 'string', description: 'The loan/split id from people_owed when the person has several open items.' },
        account: ACCOUNT('Account the money moved into/out of; default the item\'s own account'),
        date: DATE,
        confirm_first: CONFIRM_FIRST,
      },
      required: ['person', 'amount'],
    },
  },
  ...EDIT_TOOLS,
  ...RECORD_TOOLS,
] satisfies Anthropic.Beta.BetaTool[];

const ACTION_NAMES = new Set<string>(ACTION_TOOLS.map((a) => a.name));
export const isActionTool = (name: unknown): name is string => typeof name === 'string' && ACTION_NAMES.has(name);

// ── Input helpers ─────────────────────────────────────────────────────────────


// ── Fingerprint ───────────────────────────────────────────────────────────────
// The plan's request with freshly generated ids / timestamps normalised away, so
// planning the same thing twice over the same data gives the same fingerprint and
// any change to the data in between gives a different one.

const GEN_ID = /^(oneoff:|tab:)?\d{13}_[a-z0-9]{1,9}$/; // "oneoff:" = a new split group, "tab:" = a tab spending paid with several accounts
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

function knownStrings(env: ActionEnv): Set<string> {
  const s = new Set<string>();
  for (const tx of env.data.transactions) { s.add(tx.id); if (tx.createdAt) s.add(tx.createdAt); if (tx.splitGroupId) s.add(tx.splitGroupId); }
  for (const a of env.data.accounts) s.add(a.id);
  for (const f of env.fundings) {
    s.add(f.id);
    for (const p of f.participants) if (p.id) s.add(p.id);
    for (const r of f.repayments) s.add(r.id);
    for (const r of f.reimbursements ?? []) s.add(r.id);
  }
  for (const l of env.loans) { s.add(l.id); if (l.groupId) s.add(l.groupId); }
  for (const x of env.splits) { s.add(x.id); s.add(x.billId); }
  const d = env.data;
  for (const x of [...d.bills, ...d.budgets, ...d.goals, ...d.paychecks, ...env.contacts, ...(env.subscriptions ?? [])]) s.add(x.id);
  for (const x of env.contacts) if (x.createdAt) s.add(x.createdAt);
  return s;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * What a write changes, leaving out everything that stays the same. Numbers become the
 * amount they move by, list items are matched by id, and a changed record keeps its id.
 * A missing list or record counts as an empty one. undefined = no change.
 */
export function changesOnly(before: unknown, after: unknown): unknown {
  if (JSON.stringify(before) === JSON.stringify(after)) return undefined;
  if (before === undefined && after && typeof after === 'object') return changesOnly(Array.isArray(after) ? [] : {}, after);
  if (after === undefined && before && typeof before === 'object') return changesOnly(before, Array.isArray(before) ? [] : {});
  if (typeof before === 'number' && typeof after === 'number') return { by: roundCents(after - before) };
  if (Array.isArray(before) && Array.isArray(after)) {
    const keyOf = (x: unknown) => (isRecord(x) ? String(x.id || x.name || JSON.stringify(x)) : JSON.stringify(x));
    const old = new Map(before.map((x) => [keyOf(x), x]));
    const next = new Map(after.map((x) => [keyOf(x), x]));
    if (old.size !== before.length || next.size !== after.length) return { from: before, to: after }; // can't be told apart
    return {
      added: after.filter((x) => !old.has(keyOf(x))),
      removed: before.filter((x) => !next.has(keyOf(x))),
      edited: [...next].flatMap(([k, x]) => {
        const diff = old.has(k) ? changesOnly(old.get(k), x) : undefined;
        return diff === undefined ? [] : [[k, diff]];
      }),
    };
  }
  if (isRecord(before) && isRecord(after)) {
    const diffs = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().flatMap((k) => {
      const diff = changesOnly(before[k], after[k]);
      return diff === undefined ? [] : [[k, diff] as const];
    });
    if (!diffs.length) return undefined;
    return { ...(before.id === after.id && after.id ? { id: after.id } : {}), changes: Object.fromEntries(diffs) };
  }
  return { from: before, to: after };
}

/** `guard` = extra current data the request doesn't carry (e.g. the row a delete removes), so a change to it also changes the fingerprint. */
export function fingerprint(tool: string, request: ActionRequest | ActionRequest[], known: Set<string>, guard?: unknown): string {
  const isNew = (x: string) => !known.has(x) && (GEN_ID.test(x) || ISO.test(x));
  // Keys too: a new spending's custom shares are stored under its createdAt.
  const norm = JSON.stringify({ request, guard: guard ?? null }, (_k, v) => {
    if (typeof v === 'string') return isNew(v) ? '#new' : v;
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).some(isNew)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [isNew(k) ? '#new' : k, x]));
    return v;
  });
  return createHash('sha256').update(`${tool}\n${norm}`).digest('hex').slice(0, 12);
}

// ── Planners ──────────────────────────────────────────────────────────────────


function addTransaction(c: Ctx, i: Record<string, unknown>): Draft {
  const type = i.type === 'income' ? 'income' : i.type === 'expense' ? 'expense' : null;
  if (!type) throw new PlanError('type must be expense or income');
  const amount = amountOf(i.amount);
  const description = str(i.description, 100);
  if (!description) throw new PlanError('description is required');
  const payments = paymentsIn(c, i.payments, amount);
  if (payments && type === 'income') throw new PlanError('payments is only for expenses; add income once per account');
  const account = payments ? '' : accountOf(c, i.account).id;
  const category = categoryOf(c.env, type, i.category);
  const date = dateOf(i.date, c.env);
  const tags = Array.isArray(i.tags) ? i.tags.map((x) => str(x, 30)).filter(Boolean).slice(0, 8) : [];
  const base = { date, description, type, category, createdAt: new Date().toISOString(), ...(tags.length ? { tags } : {}) } as const;
  return {
    title: c.tr(type === 'expense' ? 'nova.titleAddExpense' : 'nova.titleAddIncome'),
    lines: [c.tr('nova.lineTx', { amount: c.money(amount), desc: description, category, account: payments ? paidText(c, payments) : c.acct(account), date })],
    risky: !!payments,
    request: post('/api/transactions', payments ? { splits: buildPaymentTxs(base, payments, generateId(), generateId) } : ({ id: generateId(), ...base, amount, account } satisfies Transaction)),
  };
}

function transferMoney(c: Ctx, i: Record<string, unknown>): Draft {
  const from = accountOf(c, i.from, 'from account');
  const to = accountOf(c, i.to, 'to account');
  if (from.id === to.id) throw new PlanError('from and to must be different accounts');
  const amount = amountOf(i.amount);
  const date = dateOf(i.date, c.env);
  const description = str(i.description, 100) || c.tr('nova.transferDesc', { from: from.name, to: to.name });
  const tx: Transaction = { id: generateId(), date, description, amount, type: 'transfer', category: 'Transfer', account: from.id, toAccount: to.id, createdAt: new Date().toISOString() };
  return {
    title: c.tr('nova.titleTransfer'),
    lines: [c.tr('nova.lineTransfer', { amount: c.money(amount), from: from.name, to: to.name, date })],
    risky: true,
    request: { method: 'POST', path: '/api/transactions', body: tx },
  };
}

/** What owns a row, and the action that changes it instead. */
function ownerHint(link: RowLink): string {
  switch (link.kind) {
    case 'tab_spend': return `is a spending of the group tab "${link.tab.description}"; use edit_group_spending or delete_group_spending with this id`;
    case 'tab_cash': return `is a payback, contribution or reimbursement of the group tab "${link.tab.description}"; change it on the Funding page`;
    case 'loan': return `belongs to a loan with ${link.loan.contactName}; change it from that loan (record_payback, delete_record owed_item, or the Transactions page)`;
    case 'split': return link.role === 'payback'
      ? `is a payback of a split with ${link.split.contactName}; change it on the Transactions page`
      : `is part of a split with ${link.split.contactName}; use edit_split with this id`;
  }
}

/** A plain ledger row Nova may edit/delete. Rows owned by a group tab, loan or split are changed through that record instead, so it never drifts. */
function txById(c: Ctx, id: unknown): Transaction {
  // Without these the owner of a row can't be known.
  needRead(c, 'group tabs', 'loans', 'splits');
  const tx = c.env.data.transactions.find((x) => x.id === str(id, 60));
  if (!tx) throw new PlanError('no transaction with that id; look it up with find_transactions first');
  const link = buildLinks(c.env).get(tx.id);
  if (link) throw new PlanError(`this row ${ownerHint(link)}`);
  if (OWNED_CATEGORIES.has(tx.category)) throw new PlanError('this row belongs to a group tab, loan or split that no longer exists; change it on the Transactions page');
  return tx;
}

/** `tx` with the other parts of the same payment, when several accounts paid for it. */
function wholePayment(c: Ctx, tx: Transaction): Transaction[] {
  if (!tx.splitGroupId) return [tx];
  const rows = c.env.data.transactions.filter((x) => x.splitGroupId === tx.splitGroupId);
  return paidWithSeveral(rows) ? rows : [tx]; // one account = split into categories: each row stands alone
}

function editTransaction(c: Ctx, i: Record<string, unknown>): Draft {
  const original = txById(c, i.id);
  const rows = wholePayment(c, original);
  if (rows.length > 1 && !paymentGroupOf(original, rows)) throw new PlanError('this is one part of a loan payment made from several accounts, so it can\'t be changed on its own; delete_transaction removes the whole payment, then record it again with pay_bill');
  const total = roundCents(rows.reduce((s, x) => s + x.amount, 0));
  const before: PaymentPart[] = rows.map((x) => ({ account: x.account, amount: x.amount }));
  const updated: Transaction = { ...original, amount: total };
  const lines: string[] = [c.tr('nova.lineTx', { amount: c.money(total), desc: original.description, category: original.category, account: paidText(c, before), date: original.date })];
  const change = (field: string, from: string, to: string) => lines.push(c.tr('nova.lineChange', { field: c.tr(`nova.field.${field}`), from, to }));
  if (i.amount != null) { updated.amount = amountOf(i.amount); change('amount', c.money(total), c.money(updated.amount)); }
  if (str(i.description)) { updated.description = str(i.description, 100); change('description', original.description, updated.description); }
  if (str(i.category)) {
    if (original.type === 'transfer') throw new PlanError('a transfer has no category to change');
    updated.category = categoryOf(c.env, original.type, i.category);
    change('category', original.category, updated.category);
  }
  if (i.date != null && i.date !== '') { updated.date = dateOf(i.date, c.env); change('date', original.date, updated.date); }
  const several = paymentsIn(c, i.payments, updated.amount);
  if (several && original.type !== 'expense') throw new PlanError('only an expense can be paid with several accounts');
  if (several && rows.length === 1 && original.splitGroupId) throw new PlanError('this row is one part of an expense that is split into categories, so it can\'t be paid with several accounts');
  if (!several && str(i.account)) {
    if (original.type === 'transfer') throw new PlanError('change a transfer\'s accounts by deleting it and adding a new one');
    updated.account = accountOf(c, i.account).id;
  }
  const after = several ?? (str(i.account) || rows.length === 1 ? [{ account: updated.account, amount: updated.amount }] : scalePayments(before, updated.amount));
  if (several || str(i.account) || (rows.length > 1 && !samePayments(before, after))) change('account', paidText(c, before), paidText(c, after));
  if (lines.length === 1) throw new PlanError('nothing to change');
  const title = c.tr('nova.titleEdit');
  if (rows.length > 1 || after.length > 1) {
    // Several accounts before or after: the old rows are replaced as one.
    const { id, amount, splitGroupId, ...base } = updated;
    const splits = after.length > 1 ? buildPaymentTxs(base, after, generateId(), generateId) : [{ ...base, id: generateId(), amount, account: after[0].account }];
    return { title, lines, risky: true, request: post('/api/transactions', { splits, ...(rows.length > 1 ? { replaceGroupId: splitGroupId } : { replaceId: id }) }), guard: rows };
  }
  // Moving a row to another account touches two balances → wait for OK.
  return { title, lines, risky: updated.account !== original.account, request: { method: 'PUT', path: '/api/transactions', body: { original, updated } } };
}

function deleteTransaction(c: Ctx, i: Record<string, unknown>): Draft {
  const tx = txById(c, i.id);
  const rows = wholePayment(c, tx);
  const title = c.tr('nova.titleDelete');
  const parts = (xs: Transaction[]) => xs.map((x) => ({ account: x.account || x.toAccount || '', amount: x.amount }));
  if (rows.length > 1) {
    // One line per kind of row: a loan payment has interest and principal.
    const kinds = new Map<string, Transaction[]>();
    for (const x of rows) kinds.set(`${x.type}\n${x.category}`, [...(kinds.get(`${x.type}\n${x.category}`) ?? []), x]);
    const lines = [...kinds.values()].map((xs) => c.tr('nova.lineTx', { amount: c.money(roundCents(xs.reduce((s, x) => s + x.amount, 0))), desc: xs[0].description, category: xs[0].category, account: paidText(c, parts(xs)), date: xs[0].date }));
    return { title, lines, risky: true, request: send('DELETE', '/api/transactions', { groupId: tx.splitGroupId }), guard: rows };
  }
  const lines = [c.tr('nova.lineTx', { amount: c.money(tx.amount), desc: tx.description, category: tx.category, account: paidText(c, parts(rows)), date: tx.date })];
  return { title, lines, risky: true, request: { method: 'DELETE', path: '/api/transactions', body: { id: tx.id } }, guard: tx };
}

function tabSpend(c: Ctx, i: Record<string, unknown>): Draft {
  const f = tabOf(c, i.tab);
  const amount = amountOf(i.amount);
  const real = isRealPool(f);
  const several = paymentsIn(c, i.payments, amount);
  const account = several ? c.env.data.accounts.find((a) => a.id === several[0].account) : i.account == null || i.account === ''
    ? (real && f.poolAccountId ? c.env.data.accounts.find((a) => a.id === f.poolAccountId) : undefined)
    : accountOf(c, i.account);
  if (!account) throw new PlanError('which account or card was it paid with?', c.env.data.accounts.filter((a) => a.type !== 'pool').map((a) => a.name));
  const { mine, otherShares } = sharesOf(c, f, amount, i) ?? { mine: f.autoSplit ? defaultMyShare(f, amount) : 0, otherShares: undefined };
  const date = dateOf(i.date, c.env);
  const description = str(i.description, 100) || c.tr('funding.spendDefault', { desc: f.description });
  const category = has(i.category) || !f.defaultCategory ? categoryOf(c.env, 'expense', i.category) : f.defaultCategory;
  const { funding, addTxs, removeTxIds } = planSpendAdd(f, { amount, mine, account: account.id, payments: several ?? undefined, description, date, category, otherShares });
  const paid = several ?? [{ account: account.id, amount }];
  const lines = [c.tr('nova.lineSpend', { amount: c.money(amount), desc: description, account: paidText(c, paid), date, mine: c.money(mine) })];
  if (mine > 0) lines.push(c.tr('nova.lineKV', { field: c.tr('nova.field.category'), value: category }));
  if (f.autoSplit) {
    const others = f.participants.filter((p) => !p.isMe);
    if (otherShares) others.forEach((p, n) => lines.push(c.tr('nova.lineOwesMore', { name: p.name, amount: c.money(otherShares[n]) })));
    else if (others.length) lines.push(c.tr('nova.lineSpendEach', { n: others.length, each: c.money(splitCents(amount - mine, others.length)[0] ?? 0) }));
  }
  // The same spending already in the tab means this card was saved before: confirming it again is refused.
  const same = groupFundingSpends(f.spendTxIds, c.env.data.transactions)
    .filter((s) => s.amount === amount && s.description === description && s.date === date && samePayments(spendPayments(s), paid)).length;
  return {
    title: c.tr('nova.titleTabSpend', { tab: f.description }), lines, risky: true,
    request: { method: 'POST', path: '/api/funding', body: { funding, addTxs, removeTxIds } }, base: { funding: f }, guard: { same },
  };
}

function tabPayback(c: Ctx, i: Record<string, unknown>): Draft {
  const f = tabOf(c, i.tab);
  if (isRealPool(f)) throw new PlanError('a Group Vault has no paybacks — people put money in up front');
  const p = personIn(c, f, i.person);
  const amount = amountOf(i.amount);
  const account = accountOf(c, i.account);
  const date = dateOf(i.date, c.env);
  const owed = participantOwed(p, f.repayments);
  const { tx, repayment } = buildRepayTx(account.id, amount, p.name, c.tr('funding.paymentDesc', { name: p.name, desc: f.description }), date);
  const funding: Funding = { ...f, repayments: [...f.repayments, { ...repayment, participantId: p.id }] };
  const left = roundCents(owed - amount);
  const lines = [c.tr('nova.linePayback', { name: p.name, amount: c.money(amount), account: account.name, date })];
  if (left > 0) lines.push(c.tr('nova.lineStillOwes', { name: p.name, amount: c.money(left) }));
  else if (left < 0) lines.push(c.tr('nova.lineOverpay', { name: p.name, amount: c.money(-left) }));
  else lines.push(c.tr('nova.lineSettled', { name: p.name }));
  return {
    title: c.tr('nova.titleTabPayback', { tab: f.description }), lines, risky: left < 0, request: { method: 'POST', path: '/api/funding', body: { funding, addTxs: [tx], removeTxIds: [] } },
    // Other people's paybacks don't matter; anything that moves what THIS person owes does.
    base: { funding: f }, guard: { balance: roundCents((p.contributed || 0) - participantRepaid(f.repayments, p)) },
  };
}

function tabRefund(c: Ctx, i: Record<string, unknown>): Draft {
  const f = tabOf(c, i.tab);
  if (isRealPool(f)) throw new PlanError('refunds are only for group tabs with paybacks');
  const p = personIn(c, f, i.person);
  const over = participantOverpaid(p, f.repayments);
  if (!(over > 0)) throw new PlanError(`${p.name} has nothing to refund (they haven't paid more than their share)`);
  const amount = i.amount == null ? over : amountOf(i.amount);
  if (amount > over + 0.005) throw new PlanError(`only ${formatCurrency(over)} is owed back to ${p.name}`);
  const account = accountOf(c, i.account);
  const date = dateOf(i.date, c.env);
  const { tx, repayment } = buildRefundTx(account.id, amount, p.name, c.tr('nova.refundDesc', { name: p.name, desc: f.description }), date);
  const funding: Funding = { ...f, repayments: [...f.repayments, { ...repayment, participantId: p.id }] };
  const lines = [c.tr('nova.lineRefund', { amount: c.money(amount), name: p.name, account: account.name, date })];
  if (amount < over) lines.push(c.tr('nova.lineRefundLeft', { amount: c.money(roundCents(over - amount)) }));
  return { title: c.tr('nova.titleTabRefund', { tab: f.description }), lines, risky: true, request: { method: 'POST', path: '/api/funding', body: { funding, addTxs: [tx], removeTxIds: [] } }, base: { funding: f }, guard: { over } };
}

function tabPeople(c: Ctx, i: Record<string, unknown>): Draft {
  const f = tabOf(c, i.tab);
  if (isRealPool(f)) throw new PlanError('a Group Vault\'s people come from who put money in — add a contribution in the Funding page instead');
  const mode = i.split === 'equal' || i.split === 'custom' || i.split === 'keep' ? i.split : null;
  if (!mode) throw new PlanError('split must be equal, custom or keep');

  const removeNames = (Array.isArray(i.remove) ? i.remove : []).map((x) => str(x, 60)).filter(Boolean);
  const removed = removeNames.map((n) => personIn(c, f, n));
  // Someone who already paid back can't just vanish (that would reverse real cash): they stay
  // listed with a $0 share, so what they paid shows as "to refund" until the user refunds them.
  // (Paybacks already refunded into/out of the same account cancel out, so those people can go.)
  const movesCash = (p: FundingParticipant) => {
    const net = new Map<string, number>();
    for (const r of f.repayments) if (repaymentBelongsTo(r, p)) net.set(r.account, roundCents((net.get(r.account) ?? 0) + r.amount));
    return [...net.values()].some((v) => v !== 0);
  };
  const parked = new Set(removed.filter(movesCash));
  const removedSet = new Set(removed.filter((p) => !parked.has(p)));
  const kept = f.participants.filter((p) => !removedSet.has(p));
  const addNames = [...new Set((Array.isArray(i.add) ? i.add : []).map((x) => str(x, 60)).filter(Boolean))];
  for (const n of addNames) {
    if (isMeWord(n)) throw new PlanError('the user is added with the "me" row, not by name');
    if (kept.some((p) => fold(p.name) === fold(n))) throw new PlanError(`${n} is already in this tab`);
  }
  const added: FundingParticipant[] = addNames.map((name) => ({ id: generateId(), name, contributed: 0, isMe: false }));
  const roster = [...kept, ...added];
  const active = roster.filter((p) => !parked.has(p)); // the people the bill is split over
  if (!active.some((p) => !p.isMe)) throw new PlanError('a tab needs at least one other person');
  if (!removed.length && !added.length && mode === 'keep') throw new PlanError('nothing to change');

  // The amount being split: everything spent so far (open tab) or the pool size (fixed pledges).
  const spends = f.autoSplit ? groupFundingSpends(f.spendTxIds, c.env.data.transactions) : [];
  const total = f.autoSplit ? roundCents(spends.reduce((s, x) => s + x.amount, 0)) : roundCents(f.totalContributed);
  let shares: number[];
  if (mode === 'keep') {
    shares = roster.map((p) => (parked.has(p) ? 0 : p.contributed || 0));
    if (f.autoSplit && removed.some((p) => (p.contributed || 0) > 0)) throw new PlanError('removing someone who has a share needs split "equal" or "custom" so their part is re-assigned');
  } else if (mode === 'equal') {
    const equal = splitCents(total, active.length);
    shares = roster.map((p) => (parked.has(p) ? 0 : equal[active.indexOf(p)]));
  } else {
    const amounts = Array.isArray(i.amounts) ? i.amounts : [];
    if (!amounts.length) throw new PlanError('custom split needs amounts');
    const fixed = new Map<FundingParticipant, number>();
    for (const a of amounts as Record<string, unknown>[]) {
      const name = str(a?.name, 60);
      const value = roundCents(Number(a?.amount));
      if (!Number.isFinite(value) || value < 0) throw new PlanError(`invalid amount for ${name}`);
      const who = isMeWord(name)
        ? active.find((p) => p.isMe)
        : pickByName(active.filter((p) => !p.isMe), (p) => p.name, name, 'person in the new roster', c.flags);
      if (!who) throw new PlanError('the user is not part of this tab');
      fixed.set(who, value);
    }
    const fixedSum = roundCents([...fixed.values()].reduce((s, x) => s + x, 0));
    const rest = active.filter((p) => !fixed.has(p));
    if (fixedSum > total + 0.005) throw new PlanError(`the amounts add up to ${formatCurrency(fixedSum)}, more than the ${formatCurrency(total)} to split`);
    if (!rest.length && Math.abs(fixedSum - total) > 0.005) throw new PlanError(`the amounts add up to ${formatCurrency(fixedSum)} but ${formatCurrency(total)} has to be split`);
    const restShares = splitCents(roundCents(total - fixedSum), rest.length);
    shares = roster.map((p) => (parked.has(p) ? 0 : fixed.get(p) ?? restShares[rest.indexOf(p)] ?? 0));
  }

  // Roster with the new shares (removed people's paybacks reversed, a legacy
  // contribution row rebuilt), then — open tab, re-split — the spend rows to match.
  const keptRename = Object.fromEntries(kept.map((p) => [p.name, p.name]));
  const pledged = roster.map((p, idx) => ({ ...p, contributed: shares[idx] }));
  const edit = planVirtualPoolEdit(f, pledged, f.description, c.env.data.transactions, keptRename);
  let funding = edit.funding;
  let addTxs = edit.addTxs;
  let removeTxIds = edit.removeTxIds;
  let rebuilt = 0;
  if (f.autoSplit && mode !== 'keep') {
    const r = resplitOpenTab(edit.funding, roster, shares, c.env.data.transactions);
    funding = r.funding;
    addTxs = [...addTxs, ...r.addTxs];
    removeTxIds = [...removeTxIds, ...r.removeTxIds];
    rebuilt = r.rebuiltSpends;
  }

  const lines: string[] = [];
  if (added.length) lines.push(c.tr('nova.lineAdded', { names: added.map((p) => p.name).join(', ') }));
  if (removedSet.size) lines.push(c.tr('nova.lineRemoved', { names: [...removedSet].map((p) => p.name).join(', ') }));
  for (const p of parked) lines.push(c.tr('nova.lineParked', { name: p.name }));
  lines.push(c.tr('nova.lineSplitTotal', { amount: c.money(total), n: active.length }));
  const before = new Map(f.participants.map((p) => [p, p.contributed || 0]));
  funding.participants.forEach((p, idx) => {
    const name = p.isMe ? c.tr('funding.me') : p.name;
    const old = before.get(roster[idx]);
    const over = participantOverpaid(p, funding.repayments);
    if (over > 0) {
      lines.push(c.tr('nova.lineToRefund', { name, paid: c.money(participantRepaid(funding.repayments, p)), share: c.money(p.contributed), amount: c.money(over) }));
    } else if (old === undefined) {
      lines.push(c.tr('nova.lineShareNew', { name, to: c.money(p.contributed) }));
    } else if (roundCents(old) !== roundCents(p.contributed)) {
      lines.push(c.tr('nova.lineShare', { name, from: c.money(old), to: c.money(p.contributed) }));
    }
  });
  if (rebuilt > 0) lines.push(c.tr('nova.lineRowsRebuilt', { n: rebuilt }));
  if (!f.autoSplit && mode !== 'keep') lines.push(c.tr('nova.linePledgesOnly'));
  if (f.closed && funding.participants.some((p) => participantOwed(p, funding.repayments) > 0)) {
    funding = { ...funding, closed: false };
    lines.push(c.tr('nova.lineReopen'));
  }
  return { title: c.tr('nova.titleTabPeople', { tab: f.description }), lines, risky: true, request: { method: 'POST', path: '/api/funding', body: { funding, addTxs, removeTxIds } } };
}

const MAX_REIMBURSE_LINES = 12;

function tabReimburse(c: Ctx, i: Record<string, unknown>): Draft {
  const f = tabOf(c, i.tab);
  if (!isRealPool(f)) throw new PlanError('only a group vault (real pool) reimburses spendings; in other tabs people pay the user back with group_tab_payback');
  if (typeof i.move_money !== 'boolean') throw new PlanError('move_money is required: did the user already move the money (false), or should the transfer be recorded now (true)?');
  const spends = groupFundingSpends(f.spendTxIds, c.env.data.transactions);
  const ids = [...new Set((Array.isArray(i.spending_ids) ? i.spending_ids : []).map((x) => str(x, 60)).filter(Boolean))];
  if (i.all === true && ids.length) throw new PlanError('give spending_ids or all, not both');
  if (i.all !== true && !ids.length) throw new PlanError('which spendings? pass spending_ids (from accounts_and_tabs) or all=true');
  const chosen = i.all === true ? spends : [...new Set(ids.map((id) => {
    const s = spends.find((x) => x.txIds.includes(id));
    if (!s) throw new PlanError(`no spending with id ${id} in this tab; look it up with accounts_and_tabs`);
    if (spendPayments(s).every((p) => p.account === f.poolAccountId)) throw new PlanError(`"${s.description}" was paid from the pool's own account, so there is nothing to reimburse`);
    return s;
  }))];
  if (!chosen.some((s) => needsReimbursement(f, s))) throw new PlanError('nothing to do: none of these spendings is owed back (already reimbursed, or paid from the pool itself)');
  const date = dateOf(i.date, c.env);
  const { funding, addTxs, marked } = markReimbursed(f, chosen, {
    moveMoney: i.move_money, date, describe: (s) => c.tr('funding.reimburseDefault', { desc: s.description }),
  });
  const lines = marked.slice(0, MAX_REIMBURSE_LINES).map((s) => c.tr('nova.lineReimburse', { amount: c.money(s.amount), desc: s.description, date: s.date, account: c.acct(s.chargedAccount) }));
  if (marked.length > MAX_REIMBURSE_LINES) lines.push(c.tr('nova.lineMore', { n: marked.length - MAX_REIMBURSE_LINES }));
  if (i.move_money) {
    const perAccount = new Map<string, number>();
    for (const s of marked) perAccount.set(s.chargedAccount, roundCents((perAccount.get(s.chargedAccount) ?? 0) + s.amount));
    for (const [id, amount] of perAccount) lines.push(c.tr('nova.lineReimburseMove', { amount: c.money(amount), from: c.acct(f.poolAccountId ?? ''), to: c.acct(id) }));
  } else {
    lines.push(c.tr('nova.lineReimburseMark', { n: marked.length, amount: c.money(roundCents(marked.reduce((sum, s) => sum + s.amount, 0))) }));
  }
  lines.push(c.tr('nova.lineDate', { date }));
  return { title: c.tr('nova.titleTabReimburse', { tab: f.description }), lines, risky: true, request: { method: 'POST', path: '/api/funding', body: { funding, addTxs, removeTxIds: [] } }, base: { funding: f }, guard: marked };
}

function tabArchive(c: Ctx, i: Record<string, unknown>): Draft {
  const f = tabOf(c, i.tab);
  const closed = i.archived !== false;
  if (f.closed === closed) throw new PlanError(closed ? 'that tab is already archived' : 'that tab is already open');
  return {
    title: c.tr(closed ? 'nova.titleTabArchive' : 'nova.titleTabReopen', { tab: f.description }),
    lines: [c.tr('nova.lineNoMoney')],
    risky: false,
    request: { method: 'POST', path: '/api/funding', body: { funding: { ...f, closed }, addTxs: [], removeTxIds: [] } },
    base: { funding: f },
  };
}

type OpenItem = { kind: 'loan'; loan: Loan; left: number } | { kind: 'split'; split: Split; left: number };

function recordPayback(c: Ctx, i: Record<string, unknown>): Draft {
  if (c.env.unavailable?.some((u) => u === 'loans' || u === 'splits' || u === 'contacts')) throw new PlanError('loans/splits could not be read right now; try again');
  const query = str(i.person, 60);
  const contactName = new Map(c.env.contacts.map((x) => [x.id, x.name]));
  const who = (stored: string, id: string) => contactName.get(id) || stored;
  const matches = (stored: string, id: string) => nameMatches(who(stored, id), query) || nameMatches(stored, query);
  const items: OpenItem[] = [
    ...c.env.loans.filter((l) => !l.settled && matches(l.contactName, l.contactId))
      .map((loan) => ({ kind: 'loan' as const, loan, left: roundCents(loan.principal - (loan.repaidAmount || 0)) })),
    ...c.env.splits.filter((s) => splitRemaining(s) > 0 && matches(s.contactName, s.contactId))
      .map((split) => ({ kind: 'split' as const, split, left: splitRemaining(split) })),
  ].filter((x) => x.left > 0);
  const label = (x: OpenItem) => x.kind === 'loan'
    ? `${x.loan.id}: loan ${x.loan.direction === 'lent' ? 'to' : 'from'} ${who(x.loan.contactName, x.loan.contactId)} (${x.loan.note || 'loan'}), ${formatCurrency(x.left)} left`
    : `${x.split.id}: ${who(x.split.contactName, x.split.contactId)} — ${x.split.billName}, ${formatCurrency(x.left)} left`;
  const id = str(i.item_id, 60);
  const picked = id ? items.find((x) => (x.kind === 'loan' ? x.loan.id : x.split.id) === id) : items.length === 1 ? items[0] : undefined;
  if (!picked) throw new PlanError(items.length ? 'which item? pass item_id' : `no open loan or split for "${query}" (group tabs use group_tab_payback)`, items.map(label));
  const requested = amountOf(i.amount);
  const amount = Math.min(requested, picked.left);
  const [storedName, contactId] = picked.kind === 'loan' ? [picked.loan.contactName, picked.loan.contactId] : [picked.split.contactName, picked.split.contactId];
  if (fold(who(storedName, contactId)) !== fold(query) && fold(storedName) !== fold(query)) c.flags.loose = true;
  const capped = requested > amount; // what gets saved differs from what the user said → wait for OK
  const date = dateOf(i.date, c.env);
  const lines: string[] = [];
  if (picked.kind === 'loan') {
    const l = picked.loan;
    const name = who(l.contactName, l.contactId);
    const account = str(i.account) ? accountOf(c, i.account) : c.env.data.accounts.find((a) => a.id === l.account);
    const desc = l.direction === 'lent' ? t('loans.txRepaidToYou', c.env.lang, { name }) : t('loans.txYouRepaid', c.env.lang, { name });
    const tx = account ? buildLoanTx(l.direction, 'payback', amount, account.id, desc, date) : null;
    const repaid = roundCents((l.repaidAmount || 0) + amount);
    const settled = repaid >= roundCents(l.principal) - 0.005;
    const loan: Loan = { ...l, repaidAmount: repaid, settled, settledDate: settled ? date : '', repaymentTxIds: tx ? [...l.repaymentTxIds, tx.id] : l.repaymentTxIds };
    lines.push(c.tr(l.direction === 'lent' ? 'nova.linePayback' : 'nova.lineYouRepay', { name, amount: c.money(amount), account: account?.name ?? c.tr('nova.noAccount'), date }));
    if (capped) lines.push(c.tr('nova.lineCapped', { amount: c.money(amount) }));
    lines.push(settled ? c.tr('nova.lineSettled', { name }) : c.tr('nova.lineLeft', { amount: c.money(roundCents(l.principal - repaid)) }));
    return { title: c.tr('nova.titlePayback', { name }), lines, risky: capped, request: { method: 'POST', path: '/api/loans', body: tx ? { loan, tx } : { loan } } };
  }
  const s = picked.split;
  const name = who(s.contactName, s.contactId);
  const account = str(i.account) ? accountOf(c, i.account) : c.env.data.accounts.find((a) => a.id === s.account);
  const tx = account ? buildSplitTx('cashIn', amount, account.id, t('bills.txSettled', c.env.lang, { name, bill: s.billName }), date) : null;
  const repaid = roundCents((s.repaidAmount || 0) + amount);
  const settled = repaid >= roundCents(s.amount) - 0.005;
  const split: Split = { ...s, repaidAmount: repaid, settled, settledDate: settled ? date : '', repaymentTxIds: tx ? [...s.repaymentTxIds, tx.id] : s.repaymentTxIds };
  lines.push(c.tr('nova.linePayback', { name, amount: c.money(amount), account: account?.name ?? c.tr('nova.noAccount'), date }));
  if (capped) lines.push(c.tr('nova.lineCapped', { amount: c.money(amount) }));
  lines.push(settled ? c.tr('nova.lineSettled', { name }) : c.tr('nova.lineLeft', { amount: c.money(roundCents(s.amount - repaid)) }));
  return { title: c.tr('nova.titlePayback', { name }), lines, risky: capped, request: { method: 'POST', path: '/api/splits', body: tx ? { split, tx } : split } };
}

const PLANNERS: Record<string, (c: Ctx, i: Record<string, unknown>) => Draft> = {
  add_transaction: addTransaction,
  transfer_money: transferMoney,
  edit_transaction: editTransaction,
  delete_transaction: deleteTransaction,
  group_tab_spend: tabSpend,
  group_tab_payback: tabPayback,
  group_tab_refund: tabRefund,
  group_tab_reimburse: tabReimburse,
  group_tab_people: tabPeople,
  group_tab_archive: tabArchive,
  record_payback: recordPayback,
  ...EDIT_PLANNERS,
  ...RECORD_PLANNERS,
};

/** Most writes one plan may carry (each is one call to a write route, run in order). */
const MAX_REQUESTS = 40;

/** Validate an action against the user's data and build its preview + write request. Never throws. */
export function planAction(tool: string, input: unknown, env: ActionEnv): PlanResult {
  const planner = PLANNERS[tool];
  if (!planner) return { ok: false, error: 'unknown action' };
  const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const ctx = makeCtx(env);
  try {
    const d = planner(ctx, args);
    const requests = d.requests ?? [d.request];
    if (!requests.length || requests.length > MAX_REQUESTS) throw new PlanError('that is too much for one action; split it into smaller ones');
    // One request keeps its plain fingerprint; several are fingerprinted together, in order.
    const one = requests.length === 1 ? requests[0] : null;
    const subject = one && d.base !== undefined ? { ...one, body: changesOnly(d.base, one.body) } : one ?? requests;
    const fp = fingerprint(tool, subject, knownStrings(env), d.guard);
    return { ok: true, plan: { title: d.title, lines: d.lines, risky: d.risky || ctx.flags.loose, loose: ctx.flags.loose, request: requests[0], requests, tool, fp } };
  } catch (e) {
    if (e instanceof PlanError) return { ok: false, error: e.message, ...(e.options?.length ? { options: e.options } : {}), ...(e.problem ? { problem: e.problem } : {}) };
    console.error('[nova action]', tool, e);
    return { ok: false, error: 'could not plan this action' };
  }
}

/**
 * Action fingerprints the user was asked to OK in Nova's previous reply. Only the
 * note lines the CLIENT appends count — each starts with NOTE_MARK, which the chat
 * route strips from everything the model writes, so Nova can't fake an approval.
 */
export function pendingFingerprints(previousAssistant: string | undefined): Set<string> {
  const re = new RegExp(`^${NOTE_MARK}\\[action ([0-9a-f]{12}) pending\\]`, 'gm');
  return new Set([...(previousAssistant ?? '').matchAll(re)].map((m) => m[1]));
}

/** The user's latest message reads as a yes (English / Vietnamese). Only then does a re-planned pending action run without another tap. */
export function looksLikeApproval(text: string): boolean {
  const t = fold(text).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = t ? t.split(' ').length : 0;
  if (!words || words > 12) return false;
  if (/\b(yes|yeah|yep|confirm|confirmed|go ahead|do it|approve|approved|sounds good|dong y|xac nhan|lam di|chot)\b/.test(t)) return true;
  // Short replies only: "ok", "có", "ừ", "được", "đúng rồi".
  return words <= 4 && /^(ok|okay|sure|correct|co|u|uh|um|duoc|dung|dung roi|ok luon|oke|okie)( .*)?$/.test(t);
}
