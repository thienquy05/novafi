import type Anthropic from '@anthropic-ai/sdk';
import { t } from '@/lib/i18n';
import { billOthersShare, billParticipants, defaultBillPaymentAmount, roundCents } from '@/lib/calculations';
import { calcPaycheckTax } from '@/lib/tax';
import { buildLoanPaymentTxs } from '@/lib/loanPayments';
import { buildLoanTx } from '@/lib/loans';
import { buildPaymentTxs, payRowsWith, spreadPayments } from '@/lib/paymentSplit';
import { buildSplitTx, newOneOffGroupId, resolveSplit, splitRemaining } from '@/lib/splits';
import { formatCurrency, generateId } from '@/lib/utils';
import { fold, nameMatches } from '@/lib/ai/tools';
import { CONFIRM_FIRST,
  ACCOUNT, DATE, PAYMENTS, PlanError, accountOf, amountOf, categoryOf, dateOf, dayOf, has, needRead, numOf, paidText, paymentsIn, personOf, pickByName, post, send, str, ymd,
  type ActionPath, type ActionRequest, type Ctx, type Draft,
} from '@/lib/ai/actionCore';
import type { Account, Bill, Budget, Contact, Goal, Loan, PaycheckEntry, Split, TrackedSubscription, Transaction } from '@/types';

// Nova's record actions: everything the pages let the user do beyond a single
// money movement — bulk paybacks, new loans, split expenses, bills (save / pay),
// budgets, goals, accounts, paychecks, subscriptions, people, categories, deletes.
// Same contract as lib/ai/actions.ts: a planner only validates and builds the
// exact request(s) the page itself would send; nothing is written until the user
// OKs the card. A plan with several requests (pay a shared bill = expense + bill
// + one receivable per person) runs them in order inside one execute call.

const FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'] as const;
const BILL_FREQUENCIES = [...FREQUENCIES, 'once'] as const;
const ACCOUNT_TYPES = ['checking', 'savings', 'credit', 'investment', 'loan', 'cash'] as const;
const DELETE_KINDS = ['bill', 'budget', 'goal', 'account', 'subscription', 'person', 'paycheck', 'owed_item'] as const;

const EXISTING = (what: string) => ({ type: 'string', description: `Name (or id from list_records) of the EXISTING ${what} to change. Omit to create a new one.` }) as const;

export const RECORD_TOOLS = [
  {
    name: 'settle_paybacks',
    description: 'Mark MANY "owed to me" items fully paid in ONE action (one card, one save): every open loan the user lent and every bill/expense split, optionally only one person\'s, or exactly the ids given. Always use this instead of several record_payback calls. Each item is paid back into its own account unless account is given. Group tabs are not included (use group_tab_payback).',
    input_schema: {
      type: 'object',
      properties: {
        person: { type: 'string', description: 'Only this person\'s items. Omit for everyone.' },
        item_ids: { type: 'array', items: { type: 'string' }, description: 'Only these loan/split ids (from people_owed). A loan the user borrowed is settled only when its id is listed here.' },
        account: ACCOUNT('Put every payback into this one account instead of each item\'s own'),
        date: DATE,
      },
    },
  },
  {
    name: 'add_loan',
    description: 'Record a new personal loan: the user lent money to a person, or borrowed from them.',
    input_schema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['lent', 'borrowed'] },
        person: { type: 'string', description: 'Name from the user\'s people list (list_records people).' },
        new_person: { type: 'boolean', description: 'true to add this person to the people list (only after the user said they are new).' },
        amount: { type: 'number' },
        account: ACCOUNT('Account the money left / arrived in. Omit for a note-only loan (no balance changes)'),
        note: { type: 'string' },
        date: DATE,
      },
      required: ['direction', 'person', 'amount'],
    },
  },
  {
    name: 'split_expense',
    description: 'A one-off expense the user paid and shares with people ("dinner $90 with Lan and Quý"): the user\'s share becomes an expense, each other share an "owed to me" item. With total: people without an amount split the rest equally (the user included unless include_me is false). Without total: every amount must be given.',
    input_schema: {
      type: 'object',
      properties: {
        description: { type: 'string' },
        total: { type: 'number', description: 'The whole bill.' },
        people: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, amount: { type: 'number', description: 'This person\'s share; omit to split equally.' } }, required: ['name'] } },
        include_me: { type: 'boolean', description: 'Default true: the user takes a share too.' },
        my_share: { type: 'number', description: 'Only without total: the user\'s own part.' },
        new_people: { type: 'boolean', description: 'true to add unknown names to the people list.' },
        account: ACCOUNT('Account it was paid with. Omit for note-only (no balance changes)'),
        category: { type: 'string' },
        date: DATE,
      },
      required: ['description', 'people'],
    },
  },
  {
    name: 'save_bill',
    description: 'Create a recurring/one-time bill, or change an existing one (only the given fields change). Who shares it is changed with edit_bill_people.',
    input_schema: {
      type: 'object',
      properties: {
        bill: EXISTING('bill'),
        name: { type: 'string' },
        amount: { type: 'number' },
        frequency: { type: 'string', enum: [...BILL_FREQUENCIES] },
        next_due: { type: 'string', description: 'YYYY-MM-DD' },
        account: ACCOUNT('Account it is paid from'),
        category: { type: 'string' },
        active: { type: 'boolean' },
        variable: { type: 'boolean', description: 'true when the amount is only an estimate (energy, gas).' },
      },
    },
  },
  {
    name: 'pay_bill',
    description: 'Mark a bill paid: records the payment as a transaction, moves the bill to its next due date (a one-time bill is closed), and for a shared bill adds what each person owes. A loan-linked bill pays the loan down (interest + principal).',
    input_schema: {
      type: 'object',
      properties: {
        bill: { type: 'string', description: 'Bill name or id (list_records bills).' },
        amount: { type: 'number', description: 'What the user actually paid for THEIR part; default the bill\'s amount (their share on a shared bill).' },
        account: ACCOUNT('Paid from; default the bill\'s account'),
        payments: { ...PAYMENTS, description: `${PAYMENTS.description} On a shared bill they add up to the WHOLE bill: the user's part plus everyone else's.` },
        date: DATE,
        record_transaction: { type: 'boolean', description: 'false = only mark it paid (the payment is already in the ledger).' },
      },
      required: ['bill'],
    },
  },
  {
    name: 'set_budget',
    description: 'Set the budget for one expense category (creates it or changes the amount/period).',
    input_schema: {
      type: 'object',
      properties: { category: { type: 'string' }, amount: { type: 'number' }, period: { type: 'string', enum: ['weekly', 'monthly', 'yearly'] } },
      required: ['category', 'amount'],
    },
  },
  {
    name: 'save_goal',
    description: 'Create a savings goal or change one (only the given fields change).',
    input_schema: {
      type: 'object',
      properties: {
        goal: EXISTING('goal'),
        name: { type: 'string' },
        target: { type: 'number' },
        saved: { type: 'number', description: 'Amount saved so far (ignored while an account is linked).' },
        deadline: { type: 'string', description: 'YYYY-MM-DD, or "" for none.' },
        linked_account: ACCOUNT('Savings account whose balance is the progress; "" to unlink'),
      },
    },
  },
  {
    name: 'save_account',
    description: 'Add an account, or change one: rename, set its balance to the real one (also an investment account\'s current value), credit limit, APR/APY, bank name. Setting a balance does not add a transaction.',
    input_schema: {
      type: 'object',
      properties: {
        account: EXISTING('account'),
        name: { type: 'string' },
        type: { type: 'string', enum: [...ACCOUNT_TYPES], description: 'New accounts only.' },
        institution: { type: 'string' },
        balance: { type: 'number', description: 'Current balance (what is owed, for a credit card or loan).' },
        last4: { type: 'string' },
        credit_limit: { type: 'number' },
        apr: { type: 'number', description: 'Percent: APR for credit/loan, APY for savings.' },
        min_balance: { type: 'number', description: 'Low-balance buffer to keep (checking/savings/cash).' },
      },
    },
  },
  {
    name: 'add_paycheck',
    description: 'Log a paycheck: the full amount is deposited as income and the taxes to set aside are worked out from the user\'s tax settings.',
    input_schema: {
      type: 'object',
      properties: {
        total: { type: 'number', description: 'Everything received, tips included.' },
        tips: { type: 'number', description: 'Tips/gratuity inside total (not taxed). Default 0.' },
        account: ACCOUNT('Account it was deposited into. Omit to log it without a deposit'),
        date: DATE,
      },
      required: ['total'],
    },
  },
  {
    name: 'save_subscription',
    description: 'Track a subscription, or change a tracked one (only the given fields change).',
    input_schema: {
      type: 'object',
      properties: {
        subscription: EXISTING('subscription'),
        merchant: { type: 'string' },
        amount: { type: 'number' },
        frequency: { type: 'string', enum: [...FREQUENCIES] },
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        category: { type: 'string' },
        account: ACCOUNT('Account it is charged to'),
        notes: { type: 'string' },
        active: { type: 'boolean' },
        confirm_first: CONFIRM_FIRST,
      },
    },
  },
  {
    name: 'save_person',
    description: 'Add a person to the user\'s people list (used by loans and splits), or rename one.',
    input_schema: {
      type: 'object',
      properties: { person: EXISTING('person'), name: { type: 'string' } },
      required: ['name'],
    },
  },
  {
    name: 'save_category',
    description: 'Add a custom expense/income category, or remove a custom one that nothing uses.',
    input_schema: {
      type: 'object',
      properties: { type: { type: 'string', enum: ['expense', 'income'] }, name: { type: 'string' }, remove: { type: 'boolean' } },
      required: ['type', 'name'],
    },
  },
  {
    name: 'delete_record',
    description: 'Delete one bill, budget (by category), goal, account (only when no transaction uses it), subscription, person, paycheck (by id or date; its deposit is reversed) or owed_item (a loan or split by id from people_owed; its money rows are removed and balances restored). Transactions use delete_transaction.',
    input_schema: {
      type: 'object',
      properties: { kind: { type: 'string', enum: [...DELETE_KINDS] }, name: { type: 'string', description: 'Name or id of the record.' } },
      required: ['kind', 'name'],
    },
  },
] satisfies Anthropic.Beta.BetaTool[];

// ── Helpers ───────────────────────────────────────────────────────────────────

function oneOf<T extends string>(v: unknown, list: readonly T[], field: string): T {
  const hit = list.find((x) => x === v);
  if (!hit) throw new PlanError(`${field} must be one of: ${list.join(', ')}`);
  return hit;
}

/** An existing record by id, exact name, or a unique name start (which then waits for OK like any loose match). */
function findOne<T extends { id: string }>(c: Ctx, items: T[], name: (x: T) => string, query: unknown, what: string): T {
  const q = str(query);
  return items.find((x) => x.id === q) ?? pickByName(items, name, q, what, c.flags);
}

type View = [field: string, value: string][];
const yesNo = (c: Ctx, v: boolean | undefined) => c.tr(v ? 'nova.yes' : 'nova.no');
const fieldName = (c: Ctx, f: string) => c.tr(`nova.field.${f}`);

/** Card lines for a save: every filled field of a new record, or only what changes on an existing one. */
function saveLines(c: Ctx, before: View | null, after: View): string[] {
  if (!before) return after.filter(([, v]) => v !== '').map(([f, v]) => c.tr('nova.lineKV', { field: fieldName(c, f), value: v }));
  const lines = after.flatMap(([f, v], idx) => (before[idx][1] === v ? [] : [c.tr('nova.lineChange', { field: fieldName(c, f), from: before[idx][1] || '—', to: v || '—' })]));
  if (!lines.length) throw new PlanError('nothing to change');
  return lines;
}

const saveTitle = (c: Ctx, kind: string, isNew: boolean, name: string) =>
  c.tr(isNew ? 'nova.titleCreate' : 'nova.titleUpdate', { what: c.tr(`nova.kind.${kind}`), name });

function nextDueAfter(due: string, frequency: Bill['frequency']): string {
  const [y, m, d] = due.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  switch (frequency) {
    case 'weekly': date.setDate(date.getDate() + 7); break;
    case 'biweekly': date.setDate(date.getDate() + 14); break;
    case 'monthly': date.setMonth(date.getMonth() + 1); break;
    case 'quarterly': date.setMonth(date.getMonth() + 3); break;
    case 'yearly': date.setFullYear(date.getFullYear() + 1); break;
    case 'once': break;
  }
  return ymd(date);
}

// ── Bulk paybacks ─────────────────────────────────────────────────────────────

type OpenItem = { id: string; name: string; what: string; left: number } & ({ loan: Loan; split?: undefined } | { split: Split; loan?: undefined });
const MAX_SETTLE = 100; // the /api/settle limit
const MAX_LINES = 30;

function settlePaybacks(c: Ctx, i: Record<string, unknown>): Draft {
  needRead(c, 'loans', 'splits', 'contacts');
  const contactName = new Map(c.env.contacts.map((x) => [x.id, x.name]));
  const who = (stored: string, id: string) => contactName.get(id) || stored;
  const open: OpenItem[] = [
    ...c.env.loans.filter((l) => !l.settled).map((loan) => ({ id: loan.id, loan, name: who(loan.contactName, loan.contactId), what: loan.note || c.tr('nova.kind.loan'), left: roundCents(loan.principal - (loan.repaidAmount || 0)) })),
    ...c.env.splits.map((split) => ({ id: split.id, split, name: who(split.contactName, split.contactId), what: split.billName, left: splitRemaining(split) })),
  ].filter((x) => x.left > 0);
  const label = (x: OpenItem) => `${x.id}: ${x.name} — ${x.what}, ${formatCurrency(x.left)} left`;

  const ids = [...new Set((Array.isArray(i.item_ids) ? i.item_ids : []).map((x) => str(x, 60)).filter(Boolean))];
  const person = str(i.person, 60);
  let picked: OpenItem[];
  if (ids.length) {
    const missing = ids.filter((id) => !open.some((x) => x.id === id));
    if (missing.length) throw new PlanError(`not an open loan or split: ${missing.join(', ')}`, open.map(label).slice(0, 40));
    picked = open.filter((x) => ids.includes(x.id));
  } else {
    // "Owed to me" only: a loan the user borrowed is never repaid in bulk unless its id is given.
    picked = open.filter((x) => !x.loan || x.loan.direction === 'lent');
    if (person) {
      picked = picked.filter((x) => nameMatches(x.name, person) || nameMatches(x.loan ? x.loan.contactName : x.split.contactName, person));
      const people = new Set(picked.map((x) => fold(x.name)));
      if (people.size > 1) throw new PlanError(`"${person}" matches several people`, [...new Set(picked.map((x) => x.name))]);
      if (picked.length && !people.has(fold(person))) c.flags.loose = true;
    }
  }
  if (!picked.length) throw new PlanError(person ? `nothing open for "${person}"` : 'nothing is owed to the user right now', open.map(label).slice(0, 40));
  if (picked.length > MAX_SETTLE) throw new PlanError(`that is ${picked.length} items; settle at most ${MAX_SETTLE} at a time (one person at a time)`);

  const override = has(i.account) ? accountOf(c, i.account) : null;
  const date = dateOf(i.date, c.env);
  const loans: { loan: Loan; tx?: Transaction }[] = [];
  const splits: { split: Split; tx?: Transaction }[] = [];
  const lines: string[] = [];
  const net = new Map<string, number>(); // account name → net cash change
  for (const x of picked) {
    const account = override ?? c.env.data.accounts.find((a) => a.id === (x.loan ? x.loan.account : x.split.account));
    const borrowed = x.loan?.direction === 'borrowed';
    if (account) net.set(account.name, roundCents((net.get(account.name) ?? 0) + (borrowed ? -x.left : x.left)));
    if (x.loan) {
      const l = x.loan;
      const desc = t(borrowed ? 'loans.txYouRepaid' : 'loans.txRepaidToYou', c.env.lang, { name: x.name });
      const tx = account ? buildLoanTx(l.direction, 'payback', x.left, account.id, desc, date) : undefined;
      const loan: Loan = { ...l, repaidAmount: roundCents((l.repaidAmount || 0) + x.left), settled: true, settledDate: date, repaymentTxIds: tx ? [...l.repaymentTxIds, tx.id] : l.repaymentTxIds };
      loans.push(tx ? { loan, tx } : { loan });
    } else {
      const s = x.split;
      const tx = account ? buildSplitTx('cashIn', x.left, account.id, t('bills.txSettled', c.env.lang, { name: x.name, bill: s.billName }), date) : undefined;
      const split: Split = { ...s, repaidAmount: roundCents((s.repaidAmount || 0) + x.left), settled: true, settledDate: date, repaymentTxIds: tx ? [...s.repaymentTxIds, tx.id] : s.repaymentTxIds };
      splits.push(tx ? { split, tx } : { split });
    }
    if (lines.length < MAX_LINES) {
      lines.push(c.tr(borrowed ? 'nova.lineSettleOut' : 'nova.lineSettleItem', { name: x.name, what: x.what, amount: c.money(x.left), account: account?.name ?? c.tr('nova.noAccount') }));
    }
  }
  if (picked.length > MAX_LINES) lines.push(c.tr('nova.lineMore', { n: picked.length - MAX_LINES }));
  for (const [account, amount] of net) lines.push(c.tr(amount >= 0 ? 'nova.lineTotalIn' : 'nova.lineTotalOut', { amount: c.money(Math.abs(amount)), account }));
  lines.push(c.tr('nova.lineDate', { date }));
  return {
    title: c.tr('nova.titleSettle', { n: picked.length }),
    lines,
    risky: true,
    request: post('/api/settle', { ...(loans.length ? { loans } : {}), ...(splits.length ? { splits } : {}) }),
  };
}

// ── Loans and one-off splits ──────────────────────────────────────────────────

function addLoan(c: Ctx, i: Record<string, unknown>): Draft {
  const direction = oneOf(i.direction, ['lent', 'borrowed'] as const, 'direction');
  const { contact, create } = personOf(c, i.person, i.new_person === true);
  const amount = amountOf(i.amount);
  const date = dateOf(i.date, c.env);
  const account = has(i.account) ? accountOf(c, i.account) : null;
  const note = str(i.note, 100);
  const desc = t(direction === 'lent' ? 'loans.txLent' : 'loans.txBorrowed', c.env.lang, { name: contact.name });
  const tx = account ? buildLoanTx(direction, 'principal', amount, account.id, desc, date) : null;
  const loan: Loan = {
    id: generateId(), direction, contactId: contact.id, contactName: contact.name, account: account?.id ?? '', category: '',
    principal: amount, repaidAmount: 0, date, note, settled: false, settledDate: '', principalTxId: tx?.id ?? '', repaymentTxIds: [],
  };
  const lines = [c.tr(direction === 'lent' ? 'nova.lineLent' : 'nova.lineBorrowed', { amount: c.money(amount), account: account?.name ?? c.tr('nova.noAccount'), date })];
  if (note) lines.push(c.tr('nova.lineKV', { field: fieldName(c, 'note'), value: note }));
  if (create) lines.push(c.tr('nova.lineNewPerson', { name: contact.name }));
  return {
    title: c.tr(direction === 'lent' ? 'nova.titleLent' : 'nova.titleBorrowed', { name: contact.name }),
    lines,
    risky: true,
    requests: [...(create ? [create] : []), post('/api/loans', tx ? { loan, tx } : { loan })],
  };
}

function splitExpense(c: Ctx, i: Record<string, unknown>): Draft {
  const description = str(i.description, 100);
  if (!description) throw new PlanError('description is required');
  const rows = (Array.isArray(i.people) ? (i.people as Record<string, unknown>[]) : []).filter((p) => str(p?.name, 60));
  if (!rows.length) throw new PlanError('who shares it? give at least one person');
  const people = rows.map((p) => ({ ...personOf(c, p.name, i.new_people === true), amount: has(p.amount) ? numOf(p.amount, `amount for ${str(p.name, 60)}`) : null }));
  if (new Set(people.map((p) => p.contact.id)).size !== people.length) throw new PlanError('the same person is listed twice', undefined, { code: 'sharesTwice', params: { name: '' } });
  const includeMe = i.include_me !== false;
  const totalIn = has(i.total) ? amountOf(i.total, 'total') : null;
  if (totalIn == null && people.some((p) => p.amount == null)) throw new PlanError('without a total, every person needs an amount');
  const { shares, myShare, over, total } = resolveSplit(totalIn, people.map((p) => p.amount), includeMe, has(i.my_share) ? numOf(i.my_share, 'my_share') : 0);
  if (over) throw new PlanError('the shares add up to more than the total', undefined, { code: 'sharesOver', params: { sum: formatCurrency(roundCents(people.reduce((s, p) => s + (p.amount ?? 0), 0))), amount: formatCurrency(totalIn ?? 0) } });
  if (!(total > 0)) throw new PlanError('the total must be more than 0');
  const resolved = people.map((p, idx) => ({ ...p, amount: roundCents(shares[idx]) })).filter((p) => p.amount > 0);
  if (!resolved.length) throw new PlanError('nobody else has a share to pay back');
  const account = has(i.account) ? accountOf(c, i.account) : null;
  const category = categoryOf(c.env, 'expense', i.category);
  const date = dateOf(i.date, c.env);

  const requests: ActionRequest[] = people.flatMap((p) => (p.create ? [p.create] : []));
  const lines = [c.tr('nova.lineSplitTotal', { amount: c.money(total), n: resolved.length + (includeMe ? 1 : 0) })];
  let myShareTxId = '';
  if (myShare > 0) {
    const tx: Transaction = { id: generateId(), date, description, amount: myShare, type: 'expense', category, account: account?.id ?? '', createdAt: new Date().toISOString() };
    myShareTxId = tx.id;
    requests.push(post('/api/transactions', tx));
    lines.push(c.tr('nova.lineMyShare', { amount: c.money(myShare), category }));
  }
  const groupId = newOneOffGroupId();
  for (const p of resolved) {
    const fronted = account ? buildSplitTx('cashOut', p.amount, account.id, t('bills.txFronted', c.env.lang, { name: p.contact.name, bill: description }), date) : null;
    const split: Split = {
      id: generateId(), billId: groupId, billName: description, contactId: p.contact.id, contactName: p.contact.name, amount: p.amount,
      category, account: account?.id ?? '', date, settled: false, settledDate: '', repaidAmount: 0, repaymentTxIds: [],
      frontedTxId: fronted?.id ?? '', settleTxId: '', myShareTxId,
    };
    requests.push(post('/api/splits', fronted ? { split, tx: fronted } : split));
    lines.push(c.tr(p.create ? 'nova.lineOwesNew' : 'nova.lineOwes', { name: p.contact.name, amount: c.money(p.amount) }));
  }
  lines.push(c.tr('nova.linePaidWith', { account: account?.name ?? c.tr('nova.noAccount'), date }));
  return { title: c.tr('nova.titleSplitExpense', { desc: description }), lines, risky: true, requests };
}

// ── Bills ─────────────────────────────────────────────────────────────────────

export const billOf = (c: Ctx, query: unknown) => findOne(c, c.env.data.bills, (b) => b.name, query, 'bill');

function saveBill(c: Ctx, i: Record<string, unknown>): Draft {
  const existing = has(i.bill) ? billOf(c, i.bill) : null;
  const view = (b: Bill): View => [
    ['name', b.name], ['amount', c.money(b.amount)], ['frequency', c.tr(`nova.freq.${b.frequency}`)], ['nextDue', b.nextDue],
    ['account', b.account ? c.acct(b.account) : ''], ['category', b.category], ['active', yesNo(c, b.isActive)], ['variable', b.variable ? yesNo(c, true) : ''],
  ];
  const next: Bill = existing ? { ...existing } : { id: generateId(), name: '', amount: 0, frequency: 'monthly', nextDue: ymd(c.env.now), account: '', category: 'Bills', isActive: true };
  if (has(i.name)) next.name = str(i.name, 80);
  if (has(i.amount)) next.amount = amountOf(i.amount);
  if (has(i.frequency)) next.frequency = oneOf(i.frequency, BILL_FREQUENCIES, 'frequency');
  if (has(i.next_due)) next.nextDue = dayOf(i.next_due, 'next_due');
  if (has(i.account)) next.account = accountOf(c, i.account).id;
  if (has(i.category)) next.category = categoryOf(c.env, 'expense', i.category);
  if (typeof i.active === 'boolean') next.isActive = i.active;
  if (typeof i.variable === 'boolean') next.variable = i.variable;
  if (!next.name) throw new PlanError('name is required');
  if (!(next.amount > 0)) throw new PlanError('amount is required');
  if (!existing && c.env.data.bills.some((b) => fold(b.name) === fold(next.name))) throw new PlanError(`a bill named "${next.name}" already exists; pass bill to change it`, undefined, { code: 'exists', params: { name: next.name } });
  if (next.amount < billOthersShare(next) - 0.005) throw new PlanError('the amount is less than what the other people on this bill owe; change their shares with edit_bill_people first');
  return { title: saveTitle(c, 'bill', !existing, next.name), lines: saveLines(c, existing ? view(existing) : null, view(next)), risky: false, request: post('/api/bills', next) };
}

function payBill(c: Ctx, i: Record<string, unknown>): Draft {
  const bill = billOf(c, i.bill);
  if (!bill.isActive) throw new PlanError(`"${bill.name}" is not active (already paid off or paused)`);
  const date = dateOf(i.date, c.env);
  const once = bill.frequency === 'once';
  const parts = billParticipants(bill);
  const advance = (paid?: number): Bill => ({
    ...bill,
    nextDue: once ? bill.nextDue : nextDueAfter(bill.nextDue, bill.frequency),
    isActive: once ? false : bill.isActive,
    // A variable bill's amount is an estimate: an unsplit one follows what was really paid.
    amount: bill.variable && paid != null && paid > 0 && parts.length === 0 ? roundCents(paid) : bill.amount,
  });
  const after = (b: Bill) => (once ? c.tr('nova.lineBillClosed') : c.tr('nova.lineNextDue', { date: b.nextDue }));
  const title = c.tr('nova.titlePayBill', { name: bill.name });

  if (i.record_transaction === false) {
    const updated = advance();
    return { title, lines: [c.tr('nova.lineNoTx'), after(updated)], risky: false, request: post('/api/bills', updated) };
  }

  const amount = has(i.amount) ? amountOf(i.amount) : defaultBillPaymentAmount(bill);
  if (!(amount > 0)) throw new PlanError('how much was paid?');
  const people = parts.map((p) => ({ contact: c.env.contacts.find((x) => x.id === p.contactId), amount: roundCents(p.amount) })).filter((p): p is { contact: Contact; amount: number } => !!p.contact && p.amount > 0);
  if (parts.length) needRead(c, 'contacts');
  const updated = advance(amount);
  const lines: string[] = [];
  const requests: ActionRequest[] = [];
  const receivable = (contact: Contact, share: number, account: string, frontedTxId: string): Split => ({
    id: generateId(), billId: bill.id, billName: bill.name, contactId: contact.id, contactName: contact.name, amount: share, category: bill.category,
    account, date, settled: false, settledDate: '', repaidAmount: 0, repaymentTxIds: [], frontedTxId, settleTxId: '',
  });

  if (bill.loanAccountId) {
    // Loan-linked bill: interest is an expense, the rest pays the loan down.
    const loan = c.env.data.accounts.find((a) => a.id === bill.loanAccountId);
    if (!loan) throw new PlanError('the loan account this bill pays no longer exists; fix the bill on the Bills page');
    const several = paymentsIn(c, i.payments, amount);
    const from = several ? c.env.data.accounts.find((a) => a.id === several[0].account) : has(i.account) ? accountOf(c, i.account) : c.env.data.accounts.find((a) => a.id === (bill.account || loan.paymentAccountId));
    if (!from) throw new PlanError('which account pays this bill?', spendable(c));
    const oneAccount = buildLoanPaymentTxs(from.id, loan.id, Math.max(0, loan.balance), loan.apr ?? 0, amount, bill.name, bill.category, date);
    const txs = several ? payRowsWith(oneAccount, several, generateId(), generateId) : oneAccount;
    const interest = roundCents(txs.filter((x) => x.type === 'expense').reduce((s, x) => s + x.amount, 0));
    lines.push(c.tr('nova.linePayBill', { amount: c.money(amount), account: several ? paidText(c, several) : from.name, category: bill.category, date }));
    lines.push(c.tr('nova.lineLoanPayment', { interest: c.money(interest), principal: c.money(roundCents(amount - interest)), loan: loan.name }));
    requests.push(...(several ? [post('/api/transactions', { splits: txs })] : txs.map((tx) => post('/api/transactions', tx))), post('/api/bills', updated));
    // The loan rows already take the whole amount out of the account, so shares are note-only receivables.
    for (const p of people) requests.push(post('/api/splits', receivable(p.contact, p.amount, from.id, '')));
  } else {
    // The accounts pay the whole bill: the user's own part first, then the other people's.
    const whole = roundCents(amount + people.reduce((s, p) => s + p.amount, 0));
    const several = paymentsIn(c, i.payments, whole);
    const account = several ? c.env.data.accounts.find((a) => a.id === several[0].account) : has(i.account) ? accountOf(c, i.account) : c.env.data.accounts.find((a) => a.id === bill.account);
    if (!account) throw new PlanError('which account pays this bill?', spendable(c));
    const tx: Transaction = { id: generateId(), date, description: bill.name, amount, type: 'expense', category: bill.category, account: account.id, createdAt: new Date().toISOString() };
    lines.push(c.tr('nova.linePayBill', { amount: c.money(several ? whole : amount), account: several ? paidText(c, several) : account.name, category: bill.category, date }));
    const [mine, ...theirs] = spreadPayments([amount, ...people.map((p) => p.amount)], several ?? [{ account: account.id, amount: whole }]);
    requests.push(post('/api/transactions', mine.length > 1 ? { splits: buildPaymentTxs(tx, mine, generateId(), generateId) } : { ...tx, account: mine[0].account }), post('/api/bills', updated));
    // The expense is only the user's share; each other share is fronted out of the same account.
    // A share two accounts paid for becomes two records, so each payback goes to the account it came from.
    for (const { contact, amount: share, account: from } of people.flatMap((p, n) => theirs[n].map((x) => ({ contact: p.contact, ...x })))) {
      const fronted = buildSplitTx('cashOut', share, from, t('bills.txFronted', c.env.lang, { name: contact.name, bill: bill.name }), date);
      requests.push(post('/api/splits', { split: receivable(contact, share, from, fronted.id), tx: fronted }));
    }
  }
  for (const p of people) lines.push(c.tr('nova.lineOwes', { name: p.contact.name, amount: c.money(p.amount) }));
  if (updated.amount !== bill.amount) lines.push(c.tr('nova.lineEstimate', { amount: c.money(updated.amount) }));
  lines.push(after(updated));
  return { title, lines, risky: true, requests };
}

const spendable = (c: Ctx) => c.env.data.accounts.filter((a) => a.type !== 'pool' && a.type !== 'loan').map((a) => a.name);

// ── Budgets, goals, accounts ──────────────────────────────────────────────────

function setBudget(c: Ctx, i: Record<string, unknown>): Draft {
  const category = categoryOf(c.env, 'expense', has(i.category) ? i.category : '—');
  const existing = c.env.data.budgets.find((b) => fold(b.category) === fold(category)) ?? null;
  const view = (b: Budget): View => [['category', b.category], ['amount', c.money(b.amount)], ['period', c.tr(`nova.freq.${b.period}`)]];
  const next: Budget = {
    ...(existing ?? { id: generateId(), category }),
    amount: amountOf(i.amount),
    period: has(i.period) ? oneOf(i.period, ['weekly', 'monthly', 'yearly'] as const, 'period') : existing?.period ?? 'monthly',
  };
  return { title: saveTitle(c, 'budget', !existing, category), lines: saveLines(c, existing ? view(existing) : null, view(next)), risky: false, request: post('/api/budgets', next) };
}

function saveGoal(c: Ctx, i: Record<string, unknown>): Draft {
  const goals = c.env.data.goals;
  const existing = has(i.goal) ? findOne(c, goals, (g) => g.name, i.goal, 'goal') : null;
  const view = (g: Goal): View => [
    ['name', g.name], ['target', c.money(g.targetAmount)], ['saved', g.linkedAccountId ? '' : c.money(g.currentAmount)],
    ['deadline', g.deadline], ['linkedAccount', g.linkedAccountId ? c.acct(g.linkedAccountId) : ''],
  ];
  const next: Goal = existing ? { ...existing } : { id: generateId(), name: '', targetAmount: 0, currentAmount: 0, deadline: '', icon: '🎯' };
  if (has(i.name)) next.name = str(i.name, 80);
  if (has(i.target)) next.targetAmount = amountOf(i.target, 'target');
  if (has(i.saved)) next.currentAmount = numOf(i.saved, 'saved');
  if (typeof i.deadline === 'string') next.deadline = i.deadline.trim() ? dayOf(i.deadline, 'deadline') : '';
  if (typeof i.linked_account === 'string') next.linkedAccountId = i.linked_account.trim() ? accountOf(c, i.linked_account).id : undefined;
  if (!next.name) throw new PlanError('name is required');
  if (!(next.targetAmount > 0)) throw new PlanError('target is required');
  if (!existing && goals.some((g) => fold(g.name) === fold(next.name))) throw new PlanError(`a goal named "${next.name}" already exists; pass goal to change it`);
  return { title: saveTitle(c, 'goal', !existing, next.name), lines: saveLines(c, existing ? view(existing) : null, view(next)), risky: false, request: post('/api/goals', next) };
}

const SPENDABLE_TYPES: Account['type'][] = ['checking', 'savings', 'cash'];

function saveAccount(c: Ctx, i: Record<string, unknown>): Draft {
  const existing = has(i.account) ? accountOf(c, i.account) : null;
  const view = (a: Account): View => [
    ['name', a.name], ['type', c.tr(`nova.acctType.${a.type}`)], ['institution', a.institution], ['balance', c.money(a.balance)], ['last4', a.last4],
    ['creditLimit', a.creditLimit != null ? c.money(a.creditLimit) : ''], ['apr', a.apr != null ? `${a.apr}%` : ''], ['minBalance', a.minBalance != null ? c.money(a.minBalance) : ''],
  ];
  if (existing && has(i.type) && i.type !== existing.type) throw new PlanError('an account\'s type is changed on the Accounts page (it resets type-specific fields)');
  const next: Account = existing
    ? { ...existing }
    : { id: generateId(), name: '', type: has(i.type) ? oneOf(i.type, ACCOUNT_TYPES, 'type') : 'checking', institution: '', balance: 0, last4: '', color: '#6366f1', createdAt: ymd(c.env.now) };
  if (has(i.name)) next.name = str(i.name, 60);
  if (typeof i.institution === 'string') next.institution = str(i.institution, 60);
  if (has(i.balance)) next.balance = numOf(i.balance, 'balance', -100_000_000);
  if (typeof i.last4 === 'string') next.last4 = i.last4.replace(/\D/g, '').slice(-4);
  if (has(i.credit_limit)) {
    if (next.type !== 'credit') throw new PlanError('only a credit card has a credit limit');
    next.creditLimit = numOf(i.credit_limit, 'credit_limit');
  }
  if (has(i.apr)) {
    if (!['credit', 'loan', 'savings'].includes(next.type)) throw new PlanError('APR/APY applies to credit, loan and savings accounts');
    const apr = Number(i.apr);
    if (!Number.isFinite(apr) || apr < 0 || apr > 100) throw new PlanError('apr must be a percent between 0 and 100');
    next.apr = apr;
  }
  if (has(i.min_balance)) {
    if (!SPENDABLE_TYPES.includes(next.type)) throw new PlanError('the low-balance buffer applies to checking, savings and cash accounts');
    next.minBalance = numOf(i.min_balance, 'min_balance');
  }
  if (!next.name) throw new PlanError('name is required');
  // Two accounts with one name can't be told apart in any picker (or by Nova).
  if (c.env.data.accounts.some((a) => a.id !== next.id && fold(a.name) === fold(next.name))) throw new PlanError(`an account named "${next.name}" already exists; choose a different name`);
  const lines = saveLines(c, existing ? view(existing) : null, view(next));
  if (existing && next.balance !== existing.balance) lines.push(c.tr('nova.lineBalanceSet'));
  return {
    title: saveTitle(c, 'account', !existing, next.name), lines, risky: !!existing && next.balance !== existing.balance, request: post('/api/accounts', next),
    // A rename or new limit doesn't depend on the balance, which any other card may move.
    // Setting the balance is checked as the exact number the card promised.
    ...(existing && !has(i.balance) ? { base: existing } : {}),
  };
}

// ── Paychecks, subscriptions, people, categories ──────────────────────────────

function addPaycheck(c: Ctx, i: Record<string, unknown>): Draft {
  const total = amountOf(i.total, 'total');
  const tips = has(i.tips) ? numOf(i.tips, 'tips') : 0;
  const taxable = roundCents(total - tips);
  if (!(taxable > 0)) throw new PlanError('tips cannot be the whole paycheck');
  const date = dateOf(i.date, c.env);
  const account = has(i.account) ? accountOf(c, i.account) : null;
  const year = date.slice(0, 4);
  const ytd = c.env.data.paychecks.filter((p) => p.date.slice(0, 4) === year).reduce((s, p) => s + p.grossAmount, 0);
  const tax = calcPaycheckTax(taxable, c.env.data.settings, ytd);
  // Full-deposit model (same as the Paychecks page): nothing is withheld; the tax
  // parts are what to set aside.
  const entry: PaycheckEntry = {
    id: generateId(), date, grossAmount: tax.grossPaycheck, federalWithheld: tax.federalTax, stateWithheld: tax.stateTax, localWithheld: tax.cityTax,
    ficaWithheld: tax.ficaSs + tax.ficaMedicare, k401: 0, hsa: 0, netAmount: tax.grossPaycheck, notes: account?.id ?? '', gratuityAmount: tips,
  };
  const requests = [post('/api/paychecks', entry)];
  // The deposit shares the paycheck's id, so deleting the paycheck reverses exactly this row.
  if (account) requests.push(post('/api/transactions', { id: entry.id, date, description: 'Paycheck', amount: roundCents(tax.grossPaycheck + tips), type: 'income', category: 'Paycheck', account: account.id }));
  const setAside = roundCents(entry.federalWithheld + entry.stateWithheld + entry.localWithheld + entry.ficaWithheld);
  const lines = [account ? c.tr('nova.linePaycheck', { amount: c.money(total), account: account.name, date }) : c.tr('nova.linePaycheckNoDeposit', { amount: c.money(total), date })];
  if (tips > 0) lines.push(c.tr('nova.lineTips', { amount: c.money(tips) }));
  lines.push(c.tr('nova.lineTaxAside', { amount: c.money(setAside) }));
  return { title: c.tr('nova.titlePaycheck'), lines, risky: true, requests };
}

function saveSubscription(c: Ctx, i: Record<string, unknown>): Draft {
  needRead(c, 'subscriptions');
  const subs = c.env.subscriptions ?? [];
  const existing = has(i.subscription) ? findOne(c, subs, (s) => s.merchant, i.subscription, 'subscription') : null;
  const view = (s: TrackedSubscription): View => [
    ['merchant', s.merchant], ['amount', c.money(s.amount)], ['frequency', c.tr(`nova.freq.${s.frequency}`)], ['startDate', s.startDate],
    ['category', s.category], ['account', s.account ? c.acct(s.account) : ''], ['note', s.notes], ['active', yesNo(c, s.isActive)],
  ];
  const next: TrackedSubscription = existing ? { ...existing } : { id: generateId(), merchant: '', amount: 0, frequency: 'monthly', startDate: ymd(c.env.now), category: 'Entertainment', account: '', isActive: true, notes: '' };
  if (has(i.merchant)) next.merchant = str(i.merchant, 80);
  if (has(i.amount)) next.amount = amountOf(i.amount);
  if (has(i.frequency)) next.frequency = oneOf(i.frequency, FREQUENCIES, 'frequency');
  if (has(i.start_date)) next.startDate = dayOf(i.start_date, 'start_date');
  if (has(i.category)) next.category = categoryOf(c.env, 'expense', i.category);
  if (has(i.account)) next.account = accountOf(c, i.account).id;
  if (typeof i.notes === 'string') next.notes = str(i.notes, 200);
  if (typeof i.active === 'boolean') next.isActive = i.active;
  if (!next.merchant) throw new PlanError('merchant is required');
  if (!(next.amount > 0)) throw new PlanError('amount is required');
  if (!existing && subs.some((s) => fold(s.merchant) === fold(next.merchant))) throw new PlanError(`"${next.merchant}" is already tracked; pass subscription to change it`, undefined, { code: 'exists', params: { name: next.merchant } });
  return { title: saveTitle(c, 'subscription', !existing, next.merchant), lines: saveLines(c, existing ? view(existing) : null, view(next)), risky: false, request: post('/api/subscriptions', next) };
}

function savePerson(c: Ctx, i: Record<string, unknown>): Draft {
  needRead(c, 'contacts');
  const name = str(i.name, 60);
  if (!name) throw new PlanError('name is required');
  const existing = has(i.person) ? findOne(c, c.env.contacts, (x) => x.name, i.person, 'person') : null;
  if (c.env.contacts.some((x) => x.id !== existing?.id && fold(x.name) === fold(name))) throw new PlanError(`"${name}" is already in the people list`);
  const view = (x: Contact): View => [['name', x.name]];
  const next: Contact = existing ? { ...existing, name } : { id: generateId(), name, createdAt: new Date().toISOString() };
  return { title: saveTitle(c, 'person', !existing, name), lines: saveLines(c, existing ? view(existing) : null, view(next)), risky: false, request: post('/api/contacts', next) };
}

function saveCategory(c: Ctx, i: Record<string, unknown>): Draft {
  const type = oneOf(i.type, ['expense', 'income'] as const, 'type');
  const name = str(i.name, 40).replace(/\|/g, '');
  if (!name) throw new PlanError('name is required');
  const s = c.env.data.settings;
  const custom = { expense: s.customExpenseCategories ?? [], income: s.customIncomeCategories ?? [] };
  const mine = custom[type].find((x) => fold(x) === fold(name));
  const kind = c.tr(type === 'expense' ? 'nova.kind.expenseCategory' : 'nova.kind.incomeCategory');
  let lines: string[];
  if (i.remove === true) {
    if (!mine) throw new PlanError(`"${name}" is not a custom ${type} category (built-in ones are archived in Settings)`, custom[type]);
    const d = c.env.data;
    const used = d.transactions.filter((x) => x.type === type && x.category === mine).length
      + (type === 'expense' ? d.bills.filter((b) => b.category === mine).length + d.budgets.filter((b) => b.category === mine).length : 0);
    if (used) throw new PlanError(`"${mine}" is still used by ${used} transaction(s), bill(s) or budget(s); archive it in Settings instead`);
    custom[type] = custom[type].filter((x) => x !== mine);
    lines = [c.tr('nova.lineKV', { field: fieldName(c, 'name'), value: mine })];
  } else {
    let known = true;
    try { categoryOf(c.env, type, name); } catch { known = false; }
    if (known || mine) throw new PlanError(`the ${type} category "${name}" already exists`);
    custom[type] = [...custom[type], name];
    lines = [c.tr('nova.lineKV', { field: fieldName(c, 'name'), value: name })];
  }
  return {
    title: c.tr(i.remove === true ? 'nova.titleRemove' : 'nova.titleCreate', { what: kind, name: mine ?? name }),
    lines,
    risky: i.remove === true,
    request: send('PUT', '/api/categories', { customExpenseCategories: custom.expense, customIncomeCategories: custom.income }),
    base: { customExpenseCategories: s.customExpenseCategories ?? [], customIncomeCategories: s.customIncomeCategories ?? [] },
  };
}

// ── Deletes ───────────────────────────────────────────────────────────────────

function deleteRecord(c: Ctx, i: Record<string, unknown>): Draft {
  const kind = oneOf(i.kind, DELETE_KINDS, 'kind');
  const d = c.env.data;
  const done = (path: ActionPath, what: string, record: { id: string }, name: string, lines: string[]): Draft => ({
    title: c.tr('nova.titleRemove', { what: c.tr(`nova.kind.${what}`), name }),
    lines,
    risky: true,
    request: send('DELETE', path, { id: record.id }),
    guard: record, // the card is refused if the record changed since it was shown
  });
  switch (kind) {
    case 'bill': {
      const b = billOf(c, i.name);
      return done('/api/bills', 'bill', b, b.name, [c.tr('nova.lineBill', { amount: c.money(b.amount), freq: c.tr(`nova.freq.${b.frequency}`), date: b.nextDue })]);
    }
    case 'budget': {
      const b = pickByName(d.budgets, (x) => x.category, str(i.name), 'budget category', c.flags);
      return done('/api/budgets', 'budget', b, b.category, [c.tr('nova.lineKV', { field: fieldName(c, 'amount'), value: c.money(b.amount) })]);
    }
    case 'goal': {
      const g = findOne(c, d.goals, (x) => x.name, i.name, 'goal');
      return done('/api/goals', 'goal', g, g.name, [c.tr('nova.lineKV', { field: fieldName(c, 'target'), value: c.money(g.targetAmount) })]);
    }
    case 'account': {
      const a = accountOf(c, i.name);
      const used = d.transactions.filter((x) => x.account === a.id || x.toAccount === a.id).length;
      if (used) throw new PlanError(`"${a.name}" still has ${used} transaction(s); they must be moved or deleted first (an account with history can't be removed)`);
      return done('/api/accounts', 'account', a, a.name, [c.tr('nova.lineKV', { field: fieldName(c, 'balance'), value: c.money(a.balance) })]);
    }
    case 'subscription': {
      needRead(c, 'subscriptions');
      const s = findOne(c, c.env.subscriptions ?? [], (x) => x.merchant, i.name, 'subscription');
      return done('/api/subscriptions', 'subscription', s, s.merchant, [c.tr('nova.lineKV', { field: fieldName(c, 'amount'), value: c.money(s.amount) })]);
    }
    case 'person': {
      needRead(c, 'contacts', 'loans', 'splits');
      const p = findOne(c, c.env.contacts, (x) => x.name, i.name, 'person');
      const open = c.env.loans.filter((l) => l.contactId === p.id && !l.settled).length + c.env.splits.filter((s) => s.contactId === p.id && splitRemaining(s) > 0).length;
      if (open) throw new PlanError(`${p.name} still has ${open} open loan(s)/split(s); settle or delete those first`);
      return done('/api/contacts', 'person', p, p.name, []);
    }
    case 'paycheck': {
      const q = str(i.name, 60);
      const hits = d.paychecks.filter((p) => p.id === q || p.date === q);
      if (hits.length !== 1) throw new PlanError(hits.length ? 'several paychecks on that date; pass the id' : 'no paycheck with that id or date', d.paychecks.slice(-12).map((p) => `${p.id}: ${p.date}, ${formatCurrency(p.grossAmount + (p.gratuityAmount || 0))}`));
      const p = hits[0];
      const deposit = d.transactions.find((x) => x.id === p.id);
      return done('/api/paychecks', 'paycheck', p, p.date, [
        c.tr('nova.lineKV', { field: fieldName(c, 'amount'), value: c.money(p.grossAmount + (p.gratuityAmount || 0)) }),
        ...(deposit ? [c.tr('nova.lineDepositReversed', { account: c.acct(deposit.account) })] : []),
      ]);
    }
    case 'owed_item': {
      needRead(c, 'loans', 'splits');
      const q = str(i.name, 60);
      const loan = c.env.loans.find((l) => l.id === q);
      const split = c.env.splits.find((s) => s.id === q);
      if (loan) {
        const rows = [loan.principalTxId, ...loan.repaymentTxIds].filter(Boolean).length;
        return done('/api/loans', 'loan', loan, loan.contactName, [c.tr('nova.lineOwedItem', { what: loan.note || c.tr('nova.kind.loan'), amount: c.money(loan.principal), date: loan.date }), c.tr('nova.lineRowsReversed', { n: rows })]);
      }
      if (split) {
        const rows = [split.frontedTxId, split.settleTxId, ...split.repaymentTxIds].filter(Boolean).length;
        return done('/api/splits', 'split', split, split.contactName, [c.tr('nova.lineOwedItem', { what: split.billName, amount: c.money(split.amount), date: split.date }), c.tr('nova.lineRowsReversed', { n: rows })]);
      }
      throw new PlanError('no loan or split with that id; look it up with people_owed first');
    }
  }
}

export const RECORD_PLANNERS: Record<string, (c: Ctx, i: Record<string, unknown>) => Draft> = {
  settle_paybacks: settlePaybacks,
  add_loan: addLoan,
  split_expense: splitExpense,
  save_bill: saveBill,
  pay_bill: payBill,
  set_budget: setBudget,
  save_goal: saveGoal,
  save_account: saveAccount,
  add_paycheck: addPaycheck,
  save_subscription: saveSubscription,
  save_person: savePerson,
  save_category: saveCategory,
  delete_record: deleteRecord,
};
