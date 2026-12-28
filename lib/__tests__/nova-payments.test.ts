import { describe, it, expect, vi } from 'vitest';
import { planAction, type ActionEnv, type ActionPlan } from '../ai/actions';
import { mayAutoSave } from '../ai/autoSave';
import { runAdvisorTool } from '../ai/tools';
import { groupFundingSpends, spendPayments, type SpendPlan } from '@/lib/funding';
import { buildSpendTxs } from '@/lib/funding';
import { DEFAULT_TAX_SETTINGS } from '@/lib/utils';
import type { Account, Bill, Funding, Split, Transaction } from '@/types';

// Nova with one purchase paid from several accounts.

const NOW = new Date(2026, 10, 14);
const acct = (id: string, name: string, type: Account['type'] = 'checking', balance = 1000): Account => ({ id, name, type, institution: 'Bank', balance, last4: '1234', color: '#000', createdAt: '2026-01-01' });
const row = (id: string, account: string, amount: number, over: Partial<Transaction> = {}): Transaction => ({ id, date: '2026-11-10', description: 'Dinner', amount, type: 'expense', category: 'Food', account, createdAt: '2026-11-10T20:00:00.000Z', ...over });
const GROUP = '1762800000000_abc123';
const dinner = [row('d1', 'cash', 30, { splitGroupId: GROUP, tags: ['date'] }), row('d2', 'card', 30, { splitGroupId: GROUP, tags: ['date'] })];

const makeEnv = (over: Partial<ActionEnv> = {}, transactions: Transaction[] = dinner, bills: Bill[] = []): ActionEnv => ({
  now: NOW, lang: 'en', fundings: [], loans: [], splits: [],
  contacts: [{ id: 'c1', name: 'Lan', createdAt: '2026-01-01' }],
  data: {
    paychecks: [], bills, budgets: [], goals: [], netWorthHistory: [], settings: DEFAULT_TAX_SETTINGS,
    accounts: [acct('cash', 'Wallet', 'cash'), acct('card', 'Sapphire', 'credit'), acct('chk', 'Checking')],
    transactions,
  },
  ...over,
});
const plan = (tool: string, input: unknown, env = makeEnv()): ActionPlan => {
  const r = planAction(tool, input, env);
  if (!r.ok) throw new Error(r.error);
  return r.plan;
};
const fails = (tool: string, input: unknown, env = makeEnv()) => {
  const r = planAction(tool, input, env);
  return r.ok ? '' : r.error;
};
type Body = { splits: Transaction[]; replaceGroupId?: string; replaceId?: string };
const paid = (txs: Transaction[]) => txs.map((x) => [x.account, x.amount]);
const HALVES = [{ account: 'Wallet' }, { account: 'Sapphire' }];
const add = (over: object) => ({ type: 'expense', amount: 60.01, description: 'Dinner', category: 'Food', date: '2026-11-13', payments: HALVES, ...over });

describe('add_transaction', () => {
  it('half and half is one group of rows adding up to the cent, and the card shows each part', () => {
    const p = plan('add_transaction', add({}));
    const { splits } = p.request.body as Body;
    expect(paid(splits)).toEqual([['cash', 30.01], ['card', 30]]);
    expect(new Set(splits.map((x) => x.splitGroupId)).size).toBe(1);
    expect(splits[0].splitGroupId).toBeTruthy();
    expect(p.lines[0]).toContain('Wallet $30.01 + Sapphire $30.00');
    expect(p.risky).toBe(true);
  });

  it('is never saved without asking', () => {
    const input = add({});
    expect(mayAutoSave(plan('add_transaction', input), input, makeEnv())).toBe(false);
  });

  it('fills in the rest, and gives the same fingerprint when planned again', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const input = add({ payments: [{ account: 'Wallet', amount: 20 }, { account: 'Sapphire' }] });
    const first = plan('add_transaction', input);
    expect(paid((first.request.body as Body).splits)).toEqual([['cash', 20], ['card', 40.01]]);
    vi.setSystemTime(NOW.getTime() + 5000);
    expect(plan('add_transaction', input).fp).toBe(first.fp);
    expect(plan('add_transaction', add({ payments: [{ account: 'Wallet', amount: 21 }, { account: 'Sapphire' }] })).fp).not.toBe(first.fp);
    vi.useRealTimers();
  });

  it('refuses parts that make no sense', () => {
    expect(fails('add_transaction', add({ payments: [{ account: 'Wallet', amount: 20 }, { account: 'Sapphire', amount: 20 }] }))).toMatch(/add up to \$40\.00 but \$60\.01/);
    expect(fails('add_transaction', add({ payments: [{ account: 'Wallet' }, { account: 'Wallet' }] }))).toMatch(/twice/);
    expect(fails('add_transaction', add({ payments: [{ account: 'Wallet' }] }))).toMatch(/two or more/);
    expect(fails('add_transaction', add({ payments: [{ account: 'Wallet', amount: 60.01 }, { account: 'Sapphire' }] }))).toMatch(/pay nothing/);
    expect(fails('add_transaction', add({ type: 'income' }))).toMatch(/only for expenses/);
    expect(fails('add_transaction', add({ payments: undefined }))).toMatch(/account is required/);
  });
});

describe('edit_transaction and delete_transaction', () => {
  it('any row changes the whole purchase; a new amount keeps each part\'s proportion', () => {
    const p = plan('edit_transaction', { id: 'd2', amount: 80, description: 'Big dinner' });
    const body = p.request.body as Body;
    expect(p.request).toMatchObject({ method: 'POST', path: '/api/transactions' });
    expect(body.replaceGroupId).toBe(GROUP);
    expect(paid(body.splits)).toEqual([['cash', 40], ['card', 40]]);
    expect(body.splits.every((x) => x.description === 'Big dinner' && x.tags?.[0] === 'date' && x.createdAt === dinner[0].createdAt)).toBe(true);
    expect(p.lines[0]).toContain('$60.00');
  });

  it('goes from several accounts to one, and from one to several', () => {
    const one = plan('edit_transaction', { id: 'd1', account: 'Checking' }).request.body as Body;
    expect(paid(one.splits)).toEqual([['chk', 60]]);
    expect(one.splits[0].splitGroupId).toBeUndefined();
    expect(one.replaceGroupId).toBe(GROUP);
    const several = plan('edit_transaction', { id: 'x', payments: HALVES }, makeEnv({}, [row('x', 'chk', 10)])).request.body as Body;
    expect(several.replaceId).toBe('x');
    expect(paid(several.splits)).toEqual([['cash', 5], ['card', 5]]);
  });

  it('is refused once a part was changed by hand after the card was shown', () => {
    const shown = plan('edit_transaction', { id: 'd1', amount: 80 }).fp;
    expect(plan('edit_transaction', { id: 'd1', amount: 80 }, makeEnv({}, [dinner[0], { ...dinner[1], tags: [] }])).fp).not.toBe(shown);
  });

  it('nothing changes: says so', () => {
    expect(fails('edit_transaction', { id: 'd1' })).toMatch(/nothing to change/);
  });

  it('leaves a category split (one account) to its own rows', () => {
    const rows = [row('a', 'chk', 5, { splitGroupId: 'g' }), row('b', 'chk', 6, { splitGroupId: 'g', category: 'Grocery' })];
    expect(plan('edit_transaction', { id: 'a', amount: 7 }, makeEnv({}, rows)).request.method).toBe('PUT');
    expect(plan('delete_transaction', { id: 'a' }, makeEnv({}, rows)).request.body).toEqual({ id: 'a' });
    expect(fails('edit_transaction', { id: 'a', payments: HALVES }, makeEnv({}, rows))).toMatch(/split into categories/);
  });

  it('deletes the whole purchase', () => {
    const p = plan('delete_transaction', { id: 'd2' });
    expect(p.request).toEqual({ method: 'DELETE', path: '/api/transactions', body: { groupId: GROUP } });
    expect(p.lines).toHaveLength(1);
    expect(p.lines[0]).toContain('Wallet $30.00 + Sapphire $30.00');
  });
});

it('bulk_edit_category counts the purchase once and changes every part', () => {
  const p = plan('bulk_edit_category', { new_category: 'Entertainment', current_category: 'Food' });
  expect(p.request.body).toEqual({ transactions: [{ id: 'd1', from: 'Food', to: 'Entertainment' }, { id: 'd2', from: 'Food', to: 'Entertainment' }], splits: [] });
  expect(p.lines[0]).toContain('$60.00');
  expect(plan('bulk_edit_category', { new_category: 'Entertainment', transaction_ids: ['d2'] }).request.body).toEqual(p.request.body);
});

it('find_transactions lists it once with who paid what', () => {
  const r = runAdvisorTool('find_transactions', { query: 'dinner' }, makeEnv()) as unknown;
  const res = (typeof r === 'string' ? JSON.parse(r) : r) as { matches: number; totalSpending: number; transactions: { id: string; amount: number; paidWith: unknown }[] };
  expect(res).toMatchObject({ matches: 1, totalSpending: 60 });
  expect(res.transactions[0]).toMatchObject({ id: 'd1', amount: 60, paidWith: [{ account: 'Wallet', amount: 30 }, { account: 'Sapphire', amount: 30 }] });
});

describe('group tabs', () => {
  const tab: Funding = {
    id: 'f', description: 'Trip', account: 'cash', date: '2026-10-01', kind: 'virtual', autoSplit: true, totalContributed: 0, spent: 0, contributionTxId: '', spendTxIds: [], repayments: [], closed: false,
    participants: [{ id: 'me', name: '', contributed: 0, isMe: true }, { id: 'an', name: 'An', contributed: 0, isMe: false }],
  };
  const spend = { tab: 'Trip', amount: 100, description: 'Boat', date: '2026-11-12', payments: [{ account: 'Wallet', amount: 30 }, { account: 'Sapphire' }] };
  const saved = (() => {
    const { funding, addTxs } = plan('group_tab_spend', spend, makeEnv({ fundings: [tab] }, [])).request.body as SpendPlan;
    return { funding, addTxs, env: makeEnv({ fundings: [funding] }, addTxs) };
  })();

  it('logs one spending paid by both accounts, shared as usual', () => {
    const [s] = groupFundingSpends(saved.funding.spendTxIds, saved.addTxs);
    expect(s).toMatchObject({ amount: 100, myShare: 50 });
    expect(spendPayments(s)).toEqual([{ account: 'cash', amount: 30 }, { account: 'card', amount: 70 }]);
    expect(saved.funding.participants.map((p) => p.contributed)).toEqual([50, 50]);
  });

  it('an edit keeps who paid in proportion; another account takes over all of it; deleting gives each its part back', () => {
    const id = saved.addTxs[1].id;
    const spends = (p: ActionPlan) => { const b = p.request.body as SpendPlan; return spendPayments(groupFundingSpends(b.funding.spendTxIds, b.addTxs)[0]); };
    expect(spends(plan('edit_group_spending', { spending_id: id, amount: 200 }, saved.env))).toEqual([{ account: 'cash', amount: 60 }, { account: 'card', amount: 140 }]);
    expect(spends(plan('edit_group_spending', { spending_id: id, account: 'Checking' }, saved.env))).toEqual([{ account: 'chk', amount: 100 }]);
    const del = plan('delete_group_spending', { spending_id: id }, saved.env);
    expect((del.request.body as SpendPlan).removeTxIds.sort()).toEqual(saved.addTxs.map((x) => x.id).sort());
    expect(del.lines.filter((l) => /goes back/.test(l))).toHaveLength(2);
  });

  it('a category change reaches every one of the user\'s own rows', () => {
    const rows = buildSpendTxs('cash', 100, 50, 'Boat', '2026-11-12', 'Food', [{ account: 'cash', amount: 30 }, { account: 'card', amount: 70 }]);
    const own = rows.filter((x) => x.type === 'expense').map((x) => x.id);
    expect(own).toHaveLength(2);
    const env = makeEnv({ fundings: [{ ...tab, spent: 100, spendTxIds: rows.map((x) => x.id) }] }, rows);
    for (const p of [plan('edit_group_spending', { spending_id: own[0], category: 'Entertainment' }, env), plan('bulk_edit_category', { new_category: 'Entertainment', tab: 'Trip' }, env)]) {
      expect((p.request.body as { transactions: { id: string }[] }).transactions.map((x) => x.id)).toEqual(own);
    }
  });
});

describe('pay_bill', () => {
  const bill = (over: Partial<Bill> = {}): Bill => ({ id: 'b', name: 'Rent', amount: 100, frequency: 'monthly', nextDue: '2026-11-15', category: 'Housing', account: 'chk', isActive: true, ...over } as Bill);
  const txOf = (p: ActionPlan) => p.requests.flatMap((r) => { const b = r.body as Partial<Body & { tx: Transaction }>; return r.path === '/api/transactions' ? b.splits ?? [r.body as Transaction] : b.tx ? [b.tx] : []; });

  it('an own bill becomes one grouped expense', () => {
    const p = plan('pay_bill', { bill: 'Rent', payments: [{ account: 'Wallet', amount: 25 }, { account: 'Checking' }] }, makeEnv({}, [], [bill()]));
    expect(paid(txOf(p))).toEqual([['cash', 25], ['chk', 75]]);
    expect(p.lines[0]).toContain('$100.00 from Wallet $25.00 + Checking $75.00');
  });

  it('on a shared bill the accounts pay the whole of it, and each payback goes where the money came from', () => {
    const shared = bill({ splitParticipants: [{ contactId: 'c1', amount: 40 }] });
    const p = plan('pay_bill', { bill: 'Rent', payments: [{ account: 'Wallet', amount: 80 }, { account: 'Checking', amount: 20 }] }, makeEnv({}, [], [shared]));
    expect(paid(txOf(p))).toEqual([['cash', 40], ['chk', 20], ['cash', 40]]);
    const splits = p.requests.filter((r) => r.path === '/api/splits').map((r) => (r.body as { split: Split }).split);
    expect(splits.map((s) => [s.contactName, s.amount, s.account])).toEqual([['Lan', 40, 'cash']]);
    expect(fails('pay_bill', { bill: 'Rent', payments: [{ account: 'Wallet', amount: 30 }, { account: 'Checking', amount: 30 }] }, makeEnv({}, [], [shared]))).toMatch(/\$60\.00 but \$100\.00/);
  });

  it('a loan payment is saved together, and can only be deleted as a whole', () => {
    const env = makeEnv({}, [], [bill({ loanAccountId: 'loan' })]);
    env.data.accounts.push({ ...acct('loan', 'Car', 'loan', 5000), apr: 6 });
    const p = plan('pay_bill', { bill: 'Rent', payments: HALVES }, env);
    const rows = txOf(p);
    expect(p.requests.filter((r) => r.path === '/api/transactions')).toHaveLength(1);
    expect(rows.reduce((s, x) => s + Math.round(x.amount * 100), 0)).toBe(10000);
    const after = makeEnv({}, rows);
    const plain = rows.find((x) => x.type === 'expense')!;
    expect(fails('edit_transaction', { id: plain.id, amount: 1 }, after)).toMatch(/loan payment/);
    expect(plan('delete_transaction', { id: plain.id }, after).request.body).toEqual({ groupId: plain.splitGroupId });
  });
});

describe('split_expense', () => {
  const shared = (env = makeEnv({}, [])) => plan('split_expense', { description: 'Hotpot', total: 60, people: [{ name: 'Lan', amount: 25 }], category: 'Food', date: '2026-11-13', payments: [{ account: 'Wallet', amount: 20 }, { account: 'Sapphire', amount: 40 }] }, env);
  /** The records the plan would leave behind. */
  const saved = () => {
    const p = shared();
    const bodies = p.requests.map((r) => r.body as { splits?: Transaction[]; split?: Split; tx?: Transaction });
    return makeEnv({ splits: bodies.flatMap((b) => (b.split ? [b.split] : [])) }, bodies.flatMap((b) => b.splits ?? (b.tx ? [b.tx] : [])));
  };

  it('each account pays its part; Lan owes one amount, from one account', () => {
    const p = shared();
    expect(p.lines.join('\n')).toContain('Wallet $20.00 + Sapphire $40.00');
    const env = saved();
    expect(env.splits.map((s) => [s.contactName, s.amount, s.account])).toEqual([['Lan', 25, 'card']]);
    expect(paid(env.data.transactions.filter((x) => x.type === 'expense'))).toEqual([['cash', 20], ['card', 15]]);
    expect(fails('split_expense', { description: 'x', total: 60, people: [{ name: 'Lan' }], payments: [{ account: 'Wallet', amount: 20 }, { account: 'Sapphire', amount: 20 }] })).toMatch(/\$40\.00 but \$60\.00/);
  });

  it('every row of the user\'s own share is changed through the split', () => {
    const env = saved();
    for (const x of env.data.transactions) {
      expect(fails('edit_transaction', { id: x.id, amount: 1 }, env)).toContain('edit_split');
      expect(fails('delete_transaction', { id: x.id }, env)).not.toBe('');
    }
  });

  it('edit_split changes a share or the category and keeps both accounts', () => {
    const env = saved();
    const p = plan('edit_split', { split_id: env.splits[0].id, shares: [{ name: 'me', amount: 65 }] }, env);
    expect(p.lines.join('\n')).toContain('Wallet $20.00 + Sapphire $40.00 → Wallet $30.00 + Sapphire $60.00');
    const label = plan('edit_split', { split_id: env.splits[0].id, category: 'Entertainment' }, env);
    expect(JSON.stringify(label.request.body).match(/"from":"Food"/g)).toHaveLength(3); // both own rows and Lan's record
  });
});
