import { describe, it, expect } from 'vitest';
import { planAction, type ActionEnv, type ActionPlan } from '../ai/actions';
import { runAdvisorTool } from '../ai/tools';
import { DEFAULT_TAX_SETTINGS } from '@/lib/utils';
import type { Account, Bill, Loan, Split, Transaction } from '@/types';

const NOW = new Date(2026, 11, 4); // Dec 4, 2026
const acct = (id: string, name: string, type: Account['type'] = 'checking', balance = 1000): Account =>
  ({ id, name, type, institution: 'Bank', balance, last4: '1234', color: '#000', createdAt: '2026-01-01' });
const loan = (id: string, o: Partial<Loan> = {}): Loan =>
  ({ id, direction: 'lent', contactId: 'c1', contactName: 'Mom', account: 'chk', category: '', principal: 100, repaidAmount: 0, date: '2026-11-01', note: 'Amazon', settled: false, settledDate: '', principalTxId: '', repaymentTxIds: [], ...o });
const split = (id: string, o: Partial<Split> = {}): Split =>
  ({ id, billId: 'b1', billName: 'Insurance', contactId: 'c2', contactName: 'Ba', amount: 131.46, category: 'Bills', account: 'cap', date: '2026-11-01', settled: false, settledDate: '', repaidAmount: 0, repaymentTxIds: [], ...o });
const rent: Bill = { id: 'b-rent', name: 'Rent', amount: 1200, frequency: 'monthly', nextDue: '2026-12-01', account: 'chk', category: 'Bills', isActive: true, splitParticipants: [{ contactId: 'c1', amount: 400 }, { contactId: 'c2', amount: 300 }] };
const txs: Transaction[] = [{ id: 't1', date: '2026-11-10', description: 'Lunch', amount: 12, type: 'expense', category: 'Food', account: 'chk' }];

const makeEnv = (over: Partial<ActionEnv> = {}): ActionEnv => ({
  now: NOW,
  lang: 'en',
  fundings: [],
  loans: [loan('l1'), loan('l2', { principal: 50, repaidAmount: 20, note: 'Gas' }), loan('l3', { direction: 'borrowed', contactId: 'c2', contactName: 'Ba', principal: 70 }), loan('l4', { settled: true, repaidAmount: 100 })],
  splits: [split('s1'), split('s2', { amount: 40, repaidAmount: 40, settled: true }), split('s3', { contactId: 'c1', contactName: 'Mom', amount: 18.66, account: '' })],
  contacts: [{ id: 'c1', name: 'Mom', createdAt: '2026-01-01' }, { id: 'c2', name: 'Ba', createdAt: '2026-01-01' }],
  subscriptions: [{ id: 'sub1', merchant: 'Spotify', amount: 11.99, frequency: 'monthly', startDate: '2026-01-05', category: 'Entertainment', account: 'cap', isActive: true, notes: '' }],
  data: {
    paychecks: [], budgets: [{ id: 'bg1', category: 'Food', amount: 300, period: 'monthly' }], goals: [], netWorthHistory: [], settings: DEFAULT_TAX_SETTINGS,
    bills: [rent, { id: 'b-net', name: 'Internet', amount: 60, frequency: 'monthly', nextDue: '2026-12-10', account: 'chk', category: 'Bills', isActive: true, variable: true }],
    accounts: [acct('chk', 'Checking'), acct('cap', 'Capital One', 'credit'), acct('empty', 'Old Savings', 'savings', 0)],
    transactions: txs,
  },
  ...over,
});
const plan = (tool: string, input: unknown, env = makeEnv()): ActionPlan => {
  const r = planAction(tool, input, env);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.options ?? [])}`);
  return r.plan;
};
const fail = (tool: string, input: unknown, env = makeEnv()) => {
  const r = planAction(tool, input, env);
  if (r.ok) throw new Error('expected the plan to be refused');
  return r.error;
};

describe('settle_paybacks — mark everything owed to me paid in ONE write', () => {
  const p = plan('settle_paybacks', {});
  const body = p.request.body as { loans: { loan: Loan; tx?: Transaction }[]; splits: { split: Split; tx?: Transaction }[] };

  it('is a single request to the bulk route, however many items', () => {
    expect(p.requests).toHaveLength(1);
    expect(p.request).toMatchObject({ method: 'POST', path: '/api/settle' });
  });

  it('settles only open "owed to me" items, each for exactly what is left', () => {
    expect(body.loans.map((x) => x.loan.id)).toEqual(['l1', 'l2']); // not the borrowed l3, not the settled l4
    expect(body.splits.map((x) => x.split.id)).toEqual(['s1', 's3']);
    expect(body.loans[1].loan).toMatchObject({ repaidAmount: 50, settled: true, settledDate: '2026-12-04' });
    expect(body.loans[1].tx).toMatchObject({ amount: 30, type: 'transfer', toAccount: 'chk' });
    expect(body.loans[1].loan.repaymentTxIds).toEqual([body.loans[1].tx!.id]);
    expect(body.splits[0].tx).toMatchObject({ amount: 131.46, toAccount: 'cap' });
  });

  it('a note-only item (no account) is settled without a cash row', () => {
    expect(body.splits[1].tx).toBeUndefined();
    expect(body.splits[1].split).toMatchObject({ settled: true, repaidAmount: 18.66, repaymentTxIds: [] });
  });

  it('shows one line per item plus the total per account', () => {
    expect(p.title).toBe('Mark 4 paid back');
    expect(p.lines).toContain('Total into Checking: $130.00');
    expect(p.lines).toContain('Total into Capital One: $131.46');
  });

  it('can be limited to one person, to given ids, or sent to one account', () => {
    const mom = plan('settle_paybacks', { person: 'Mom' }).request.body as typeof body;
    expect([...mom.loans.map((x) => x.loan.id), ...(mom.splits ?? []).map((x) => x.split.id)]).toEqual(['l1', 'l2', 's3']);
    const one = plan('settle_paybacks', { item_ids: ['l3'], account: 'Checking' }).request.body as typeof body;
    expect(one.loans[0].tx).toMatchObject({ amount: 70, account: 'chk' }); // repaying a borrowed loan takes money OUT
    expect(fail('settle_paybacks', { item_ids: ['l4'] })).toMatch(/not an open loan or split/);
    expect(fail('settle_paybacks', { person: 'Nobody' })).toMatch(/nothing open/);
  });

  it('planning it twice over the same data gives the same fingerprint; any payback in between changes it', () => {
    expect(plan('settle_paybacks', {}).fp).toBe(p.fp);
    const env = makeEnv();
    env.loans[0] = { ...env.loans[0], repaidAmount: 10 };
    expect(plan('settle_paybacks', {}, env).fp).not.toBe(p.fp);
  });
});

describe('pay_bill', () => {
  it('a shared bill: my share as an expense, the bill moved on, one receivable (with its fronted cash row) per person — in that order', () => {
    const p = plan('pay_bill', { bill: 'Rent' });
    expect(p.requests.map((r) => r.path)).toEqual(['/api/transactions', '/api/bills', '/api/splits', '/api/splits']);
    expect(p.requests[0].body).toMatchObject({ amount: 500, type: 'expense', account: 'chk', description: 'Rent' });
    expect(p.requests[1].body).toMatchObject({ id: 'b-rent', nextDue: '2027-01-01', amount: 1200 });
    const first = p.requests[2].body as { split: Split; tx: Transaction };
    expect(first.split).toMatchObject({ billId: 'b-rent', contactName: 'Mom', amount: 400, frontedTxId: first.tx.id });
    expect(first.tx).toMatchObject({ amount: 400, account: 'chk', type: 'transfer' });
    expect(p.lines).toContain('Mom owes you $400.00');
  });

  it('a variable bill takes the amount really paid as its new estimate', () => {
    const p = plan('pay_bill', { bill: 'internet', amount: 72.5 });
    expect(p.requests[0].body).toMatchObject({ amount: 72.5 });
    expect(p.requests[1].body).toMatchObject({ amount: 72.5, nextDue: '2027-01-10' });
  });

  it('record_transaction false only moves the due date', () => {
    const p = plan('pay_bill', { bill: 'Rent', record_transaction: false });
    expect(p.requests).toHaveLength(1);
    expect(p.request).toMatchObject({ path: '/api/bills', body: { nextDue: '2027-01-01' } });
  });
});

describe('records — accounts, budgets, loans, splits, paychecks, deletes', () => {
  it('never creates a second account with an existing name (the "Checking (2)" problem)', () => {
    expect(fail('save_account', { name: 'checking', type: 'checking' })).toMatch(/already exists/);
    expect(fail('save_account', { account: 'Capital One', name: 'Checking' })).toMatch(/already exists/);
  });

  it('changes only the given account fields and keeps the rest', () => {
    const p = plan('save_account', { account: 'Checking', balance: -16.18 });
    expect(p.request).toMatchObject({ path: '/api/accounts', body: { id: 'chk', name: 'Checking', balance: -16.18, last4: '1234' } });
    expect(p.lines[0]).toBe('Balance: $1,000.00 → -$16.18');
    expect(fail('save_account', { account: 'Checking' })).toBe('nothing to change');
  });

  it('refuses to delete an account that still has transactions; an unused one can go', () => {
    expect(fail('delete_record', { kind: 'account', name: 'Checking' })).toMatch(/still has 1 transaction/);
    expect(plan('delete_record', { kind: 'account', name: 'Old Savings' }).request).toEqual({ method: 'DELETE', path: '/api/accounts', body: { id: 'empty' } });
  });

  it('set_budget updates the existing category budget instead of adding a second one', () => {
    expect(plan('set_budget', { category: 'food', amount: 450 }).request.body).toEqual({ id: 'bg1', category: 'Food', amount: 450, period: 'monthly' });
    expect((plan('set_budget', { category: 'Shopping', amount: 100, period: 'weekly' }).request.body as { id: string }).id).not.toBe('bg1');
  });

  it('add_loan to an unknown person needs the user to say they are new; then the person is saved first', () => {
    expect(fail('add_loan', { direction: 'lent', person: 'Bảo', amount: 26 })).toMatch(/not in the user's people list/);
    const p = plan('add_loan', { direction: 'lent', person: 'Bảo', amount: 26, account: 'Checking', new_person: true });
    expect(p.requests.map((r) => r.path)).toEqual(['/api/contacts', '/api/loans']);
    const { loan: l, tx } = p.requests[1].body as { loan: Loan; tx: Transaction };
    expect(l).toMatchObject({ contactName: 'Bảo', principal: 26, principalTxId: tx.id, contactId: (p.requests[0].body as { id: string }).id });
    expect(tx).toMatchObject({ amount: 26, account: 'chk', type: 'transfer' });
  });

  it('split_expense: $90 three ways → my $30 expense and two $30 receivables that point at it', () => {
    const p = plan('split_expense', { description: 'Dinner', total: 90, people: [{ name: 'Mom' }, { name: 'Ba' }], account: 'Capital One', category: 'Food' });
    expect(p.requests.map((r) => r.path)).toEqual(['/api/transactions', '/api/splits', '/api/splits']);
    const mine = p.requests[0].body as Transaction;
    expect(mine).toMatchObject({ amount: 30, type: 'expense', category: 'Food', account: 'cap' });
    const shares = p.requests.slice(1).map((r) => (r.body as { split: Split }).split);
    expect(shares.map((s) => [s.contactName, s.amount, s.myShareTxId])).toEqual([['Mom', 30, mine.id], ['Ba', 30, mine.id]]);
    expect(new Set(shares.map((s) => s.billId)).size).toBe(1);
    expect(fail('split_expense', { description: 'Dinner', total: 50, people: [{ name: 'Mom', amount: 60 }] })).toMatch(/more than the total/);
  });

  it('add_paycheck logs the entry and its deposit under one id (so deleting the paycheck reverses it)', () => {
    const p = plan('add_paycheck', { total: 1100, tips: 100, account: 'Checking' });
    expect(p.requests.map((r) => r.path)).toEqual(['/api/paychecks', '/api/transactions']);
    const entry = p.requests[0].body as { id: string; grossAmount: number; gratuityAmount: number; notes: string };
    expect(entry).toMatchObject({ grossAmount: 1000, gratuityAmount: 100, notes: 'chk' });
    expect(p.requests[1].body).toMatchObject({ id: entry.id, amount: 1100, type: 'income', account: 'chk' });
  });

  it('deleting a loan or split names how many money rows are reversed; a person with open items stays', () => {
    const p = plan('delete_record', { kind: 'owed_item', name: 's1' });
    expect(p.request).toEqual({ method: 'DELETE', path: '/api/splits', body: { id: 's1' } });
    expect(fail('delete_record', { kind: 'person', name: 'Mom' })).toMatch(/open loan/);
  });

  it('save_category only adds new names and only removes unused custom ones', () => {
    expect(fail('save_category', { type: 'expense', name: 'food' })).toMatch(/already exists/);
    expect(plan('save_category', { type: 'expense', name: 'Pets' }).request).toEqual({ method: 'PUT', path: '/api/categories', body: { customExpenseCategories: ['Pets'], customIncomeCategories: [] } });
    expect(fail('save_category', { type: 'expense', name: 'Food', remove: true })).toMatch(/not a custom/);
  });

  it('list_records gives Nova the names and ids those actions take', () => {
    const out = JSON.parse(runAdvisorTool('list_records', {}, makeEnv()));
    expect(out.bills[0]).toMatchObject({ id: 'b-rent', name: 'Rent', sharedWith: [{ person: 'Mom', owes: 400 }, { person: 'Ba', owes: 300 }] });
    expect(out.people).toEqual(['Mom', 'Ba']);
    expect(out.subscriptions[0]).toMatchObject({ merchant: 'Spotify', account: 'Capital One' });
    expect(Object.keys(JSON.parse(runAdvisorTool('list_records', { kind: 'budgets' }, makeEnv())))).toEqual(['budgets']);
  });
});
