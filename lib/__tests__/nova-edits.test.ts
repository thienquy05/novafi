import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { ActionPlan } from '@/lib/ai/actions';
import type { Account, Funding, Split, Transaction } from '@/types';

// Nova's edits end to end: planAction → /api/advisor/execute → the real write routes and
// sheets layer, against the in-memory Google Sheets mock. Every test gets its own book.
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));

/** Set to make the next atomic batchUpdate fail, before or after it is applied. */
const fault = vi.hoisted(() => ({ next: null as null | 'before' | 'after' }));
vi.mock('@/lib/devMock', async (original) => {
  const real = await original<typeof import('@/lib/devMock')>();
  return {
    ...real,
    createMockSheetsClient: () => {
      const client = real.createMockSheetsClient();
      const run = client.spreadsheets.batchUpdate;
      client.spreadsheets.batchUpdate = async (p) => {
        const mode = fault.next;
        fault.next = null;
        if (mode === 'before') throw Object.assign(new Error('backend error'), { code: 500 });
        const res = await run(p);
        if (mode === 'after') throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
        return res;
      };
      return client;
    },
  };
});

type M = {
  sheets: typeof import('@/lib/sheets'); actions: typeof import('@/lib/ai/actions'); load: typeof import('@/lib/ai/load'); store: typeof import('@/lib/ai/historyStore');
  execute: typeof import('@/app/api/advisor/execute/route'); tools: typeof import('@/lib/ai/tools'); funding: typeof import('@/lib/funding'); cache: typeof import('@/lib/cache'); recat: typeof import('@/app/api/recategorize/route');
};
let m: M;
let SID = '';
let books = 0;
const NY = 'New York 26’'; // curly apostrophe, as in the user's data
const cents = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: number[]) => cents(xs.reduce((s, x) => s + x, 0));

const acct = (id: string, name: string, type: Account['type'], balance: number): Account => ({ id, name, type, institution: 'Bank', balance, last4: '', color: '#000', createdAt: '2026-01-01' });

beforeAll(async () => {
  vi.stubEnv('NOVAFI_MOCK', '1');
  vi.stubEnv('NODE_ENV', 'test');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T12:00:00Z') });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  m = {
    sheets: await import('@/lib/sheets'), actions: await import('@/lib/ai/actions'), load: await import('@/lib/ai/load'), store: await import('@/lib/ai/historyStore'),
    execute: await import('@/app/api/advisor/execute/route'), tools: await import('@/lib/ai/tools'), funding: await import('@/lib/funding'), cache: await import('@/lib/cache'), recat: await import('@/app/api/recategorize/route'),
  };
});
afterAll(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const get = <T,>(fn: (token: string, sid: string) => Promise<T>) => fn('mock', SID);
const state = async () => ({
  accounts: await get(m.sheets.getAccounts), transactions: await get(m.sheets.getTransactions), fundings: await get(m.sheets.getFundings),
  splits: await get(m.sheets.getSplits), loans: await get(m.sheets.getLoans), bills: await get(m.sheets.getBills), contacts: await get(m.sheets.getContacts),
});
type State = Awaited<ReturnType<typeof state>>;
const byId = <T extends { id: string }>(xs: T[]) => Object.fromEntries(xs.map((x) => [x.id, x]));
const comparable = (s: State) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, byId(v as { id: string }[])]));

const req = (body: unknown) => new NextRequest('http://test/api/advisor/execute', { method: 'POST', body: JSON.stringify(body) });
const inputs = () => { m.cache.clearCache(); return m.load.loadAdvisorInputs({ accessToken: 'mock', spreadsheetId: SID, req: req({}) }); };
async function plan(tool: string, input: Record<string, unknown>) {
  const { toolEnv, lang } = await inputs();
  const undo = tool === 'undo_action' ? await m.store.loadUndoSource('mock', SID, String(input.action_id ?? '')) : undefined;
  return m.actions.planAction(tool, input, { ...toolEnv, lang, undo });
}
async function planned(tool: string, input: Record<string, unknown>): Promise<ActionPlan> {
  const r = await plan(tool, input);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.options ?? [])}`);
  return r.plan;
}
const confirm = (tool: string, input: Record<string, unknown>, fp: string) => { m.cache.clearCache(); return m.execute.POST(req({ tool, input, fp })); };
/** Plan and confirm, as the user tapping the card does. */
async function run(tool: string, input: Record<string, unknown>) {
  vi.setSystemTime(Date.now() + 1000); // spendings are told apart by when they were saved
  const p = await planned(tool, input);
  const res = await confirm(tool, input, p.fp);
  expect(res.status, `${tool} ${JSON.stringify(input)} ${JSON.stringify(await res.clone().json())}`).toBe(200);
  return p;
}
const refused = async (tool: string, input: Record<string, unknown>) => { const r = await plan(tool, input); return r.ok ? 'PLANNED' : r.error; };
const tool = async (name: string, input: unknown) => JSON.parse(m.tools.runAdvisorTool(name, input, (await inputs()).toolEnv));
const owed = (f: Funding) => f.participants.map((p) => [p.name, m.funding.participantOwed(p, f.repayments)]);
const names = (f: Funding) => Object.fromEntries(f.participants.map((p) => [p.name, p.contributed]));

/** 46 open-tab spendings, 2 split dinners, and rows that must never be touched. */
async function seed() {
  const s = m.sheets;
  await get(s.deleteAllData);
  await s.saveSettings('mock', SID, { ...(await get(s.getSettings)), customExpenseCategories: [NY] });
  for (const c of ['Lan', 'Quý']) await s.upsertContact('mock', SID, { id: `c-${c}`, name: c, createdAt: '2026-01-01' });
  const txs: Transaction[] = [];
  let tab: Funding = {
    id: 'ny', description: 'New York', account: 'card', date: '2026-10-01', kind: 'virtual', autoSplit: true, totalContributed: 0, spent: 0, contributionTxId: '', spendTxIds: [], repayments: [], closed: false,
    participants: [{ id: 'me', name: 'Me', contributed: 0, isMe: true }, { id: 'an', name: 'An', contributed: 0, isMe: false }, { id: 'bi', name: 'Bình', contributed: 0, isMe: false }],
  };
  for (let n = 0; n < 46; n++) {
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 15, 12, 0, n))); // one createdAt per spending
    const p = m.funding.planSpendAdd(tab, { amount: 30 + n, mine: m.funding.defaultMyShare(tab, 30 + n), account: 'card', description: `NYC ${n}`, date: n < 6 ? '2026-08-20' : `2026-12-${String(1 + (n % 14)).padStart(2, '0')}`, category: n % 2 ? 'Food' : 'Other' });
    tab = p.funding;
    txs.push(...p.addTxs);
  }
  tab = { ...tab, repayments: [{ id: 'pay1', participant: 'An', participantId: 'an', amount: 100, account: 'chk', date: '2026-12-05' }] };
  txs.push({ id: 'pay1', date: '2026-12-05', description: 'An paid', amount: 100, type: 'transfer', category: 'FundingRepay', account: '', toAccount: 'chk' });
  await s.upsertFunding('mock', SID, tab);

  const dinner = (id: string, date: string, mine: number, parts: [string, number, number][]) => {
    if (mine) txs.push({ id: `${id}-me`, date, description: id, amount: mine, type: 'expense', category: 'Food', account: 'card', createdAt: `${date}T19:00:00.000Z` });
    return parts.map(([who, amount, repaid]): Split => {
      txs.push({ id: `${id}-${who}`, date, description: `Fronted ${who}`, amount, type: 'transfer', category: 'Split', account: 'card', toAccount: '' });
      if (repaid) txs.push({ id: `${id}-${who}-back`, date, description: 'back', amount: repaid, type: 'transfer', category: 'Split', account: '', toAccount: 'chk' });
      return { id: `sp-${id}-${who}`, billId: `oneoff:${id}`, billName: id, contactId: `c-${who}`, contactName: who, amount, category: 'Food', account: 'card', date, settled: false, settledDate: '', repaidAmount: repaid, repaymentTxIds: repaid ? [`${id}-${who}-back`] : [], frontedTxId: `${id}-${who}`, settleTxId: '', myShareTxId: mine ? `${id}-me` : '' };
    });
  };
  await s.upsertSplits('mock', SID, [...dinner('Ramen', '2026-12-03', 20, [['Lan', 20, 5], ['Quý', 20, 0]]), ...dinner('Pizza', '2026-12-04', 15, [['Lan', 15, 0]]), ...dinner('Gift', '2026-12-05', 0, [['Lan', 40, 0]])]);
  txs.push(
    { id: 'coffee', date: '2026-12-06', description: 'Coffee', amount: 5, type: 'expense', category: 'Food', account: 'chk', createdAt: '2026-12-06T08:00:00.000Z' },
    { id: 'salary', date: '2026-12-01', description: 'Pay', amount: 1000, type: 'income', category: 'Paycheck', account: 'chk' },
    { id: 'move', date: '2026-12-02', description: 'To savings', amount: 50, type: 'transfer', category: 'Transfer', account: 'chk', toAccount: 'sav' },
  );
  await s.addTransactions('mock', SID, txs);
  for (const a of [acct('chk', 'Checking', 'checking', 5000), acct('sav', 'Savings', 'savings', 900), acct('card', 'Card', 'credit', 4000)]) await s.upsertAccount('mock', SID, a);
  await s.upsertBudget('mock', SID, { id: 'b-ny', category: NY, amount: 2000, period: 'monthly' });
  await s.upsertBudget('mock', SID, { id: 'b-food', category: 'Food', amount: 500, period: 'monthly' });
}

beforeEach(async () => {
  SID = `mock-nova-${++books}`;
  fault.next = null;
  vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
  const { auth } = await import('@/lib/auth');
  (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ accessToken: 'mock', spreadsheetId: SID, user: {} });
  m.cache.clearCache();
  await seed();
  vi.setSystemTime(new Date('2026-12-15T13:00:00Z'));
});

describe('bulk_edit_category: 46 group tab spendings + 2 splits to New York 26’ in one card', () => {
  const input = { new_category: NY, tab: 'New York', transaction_ids: ['Ramen-me', 'sp-Pizza-Lan'] };

  it('shows one card with the count, the total and old → new', async () => {
    const before = await state();
    const p = await planned('bulk_edit_category', input);
    const mine = before.transactions.filter((t) => t.type === 'expense' && t.id !== 'coffee');
    expect(mine).toHaveLength(48);
    expect(p.requests).toHaveLength(1);
    expect(p.request.path).toBe('/api/recategorize');
    expect(p.title).toContain('48');
    expect(p.lines[0]).toBe(`48 item(s), ${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(sum(mine.map((t) => t.amount)))} in total`);
    expect(p.lines.filter((l) => l.includes(`→ ${NY}:`))).toEqual([expect.stringMatching(/^Food → .*: 25 item/), expect.stringMatching(/^Other → .*: 23 item/)]);
    expect(p.lines).toContain('…and 18 more');
  });

  it('changes only categories: balances, owed, shares, paybacks and row count stay; budgets and totals move', async () => {
    const before = await state();
    const spentBefore = (await inputs()).context.budgets;
    await run('bulk_edit_category', input);
    const after = await state();

    expect(after.accounts).toEqual(before.accounts);
    expect(after.fundings).toEqual(before.fundings);
    expect(after.fundings.map(owed)).toEqual(before.fundings.map(owed));
    expect(after.loans).toEqual(before.loans);
    // Same rows, same order, nothing but the 48 categories different.
    expect(after.transactions.map((t) => ({ ...t, category: '' }))).toEqual(before.transactions.map((t) => ({ ...t, category: '' })));
    const changed = after.transactions.filter((t, n) => t.category !== before.transactions[n].category);
    expect(changed).toHaveLength(48);
    expect(changed.every((t) => t.type === 'expense' && t.category === NY)).toBe(true);
    expect(after.transactions.filter((t) => t.type !== 'expense')).toEqual(before.transactions.filter((t) => t.type !== 'expense'));
    // Split records: only the label, and only on the two chosen dinners.
    expect(after.splits.map((s) => ({ ...s, category: '' }))).toEqual(before.splits.map((s) => ({ ...s, category: '' })));
    expect(after.splits.map((s) => s.category)).toEqual([NY, NY, NY, 'Food']);

    const budgets = (await inputs()).context.budgets;
    const spent = (list: typeof budgets, c: string) => list.find((b) => b.category === c)!.spentThisMonth;
    const december = sum(changed.filter((t) => t.date >= '2026-12-01').map((t) => t.amount));
    expect(spent(spentBefore, NY)).toBe(0);
    expect(spent(budgets, NY)).toBeCloseTo(december, 0);
    expect(spent(budgets, 'Food')).toBe(5); // only the coffee is left
    const trend = await tool('category_trend', { category: NY, months: 6 });
    expect(sum(trend.categories[NY])).toBeCloseTo(sum(changed.map((t) => t.amount)), -1);
  });

  it('planning without confirming (or cancelling) writes nothing', async () => {
    const before = await state();
    await planned('bulk_edit_category', input);
    expect(await state()).toEqual(before);
    expect(await get(m.store.loadActions)).toEqual([]);
  });

  it('is refused whole when one row changed after the card was shown', async () => {
    const p = await planned('bulk_edit_category', input);
    const row = (await state()).transactions.find((t) => t.description === 'NYC 45' && t.type === 'expense')!;
    await m.sheets.updateTransaction('mock', SID, { ...row, category: 'Fun' });
    const before = await state();
    expect((await confirm('bulk_edit_category', input, p.fp)).status).toBe(409);
    expect(await state()).toEqual(before);
  });

  it('the route itself writes nothing when any row is gone or different', async () => {
    const before = await state();
    const [a, b] = before.transactions.filter((t) => t.type === 'expense');
    const send = (transactions: unknown[]) => m.recat.POST(req({ transactions }));
    expect((await send([{ id: a.id, from: a.category, to: NY }, { id: 'gone', from: 'Food', to: NY }])).status).toBe(409);
    expect((await send([{ id: a.id, from: a.category, to: NY }, { id: b.id, from: 'Wrong', to: NY }])).status).toBe(409);
    expect((await send([{ id: a.id, from: a.category, to: 'Funding' }])).status).toBe(400);
    expect(await state()).toEqual(before);
  });

  it('a failed save says so: nothing saved → 503, lost reply but saved → ok', async () => {
    const before = await state();
    const p = await planned('bulk_edit_category', input);
    fault.next = 'before';
    const failed = await confirm('bulk_edit_category', input, p.fp);
    expect([failed.status, await failed.json()]).toEqual([503, { error: 'not_saved' }]);
    expect(await state()).toEqual(before);
    fault.next = 'after';
    expect((await confirm('bulk_edit_category', input, p.fp)).status).toBe(200);
    expect((await state()).transactions.filter((t) => t.category === NY)).toHaveLength(48);
  });

  it('can be undone, and only once', async () => {
    const before = await state();
    const done = await run('bulk_edit_category', input);
    // An unrelated later change must not block it, nor be lost.
    await run('add_transaction', { type: 'expense', amount: 7, description: 'Bagel', account: 'Card' });
    const p = await run('undo_action', { action_id: done.fp });
    expect(p.lines).toContainEqual(expect.stringMatching(new RegExp(`^${NY} → Food: 25 item`)));
    const after = await state();
    expect(after.transactions.filter((t) => t.description !== 'Bagel')).toEqual(before.transactions);
    expect(after.splits).toEqual(before.splits);
    expect(after.accounts.find((a) => a.id === 'card')!.balance).toBe(4007);
    expect(await refused('undo_action', { action_id: done.fp })).toMatch(/already undone/);
  });

  it('rejects unknown names and rows that have no category of their own', async () => {
    expect(await refused('bulk_edit_category', { ...input, new_category: "New York 26'" })).toMatch(/unknown expense category/);
    expect(await refused('bulk_edit_category', { ...input, new_category: '' })).toMatch(/which category/);
    expect(await refused('bulk_edit_category', { new_category: 'Funding', tab: 'New York' })).toMatch(/unknown/);
    expect(await refused('bulk_edit_category', { new_category: NY })).toMatch(/at least one filter/);
    expect(await refused('bulk_edit_category', { new_category: NY, transaction_ids: ['coffee', 'nope'] })).toMatch(/no transaction or split with id nope/);
    for (const [id, why] of [['salary', /income/], ['move', /transfer/], ['pay1', /payback/], ['sp-Gift-Lan', /no share/]] as const) {
      expect(await refused('bulk_edit_category', { new_category: NY, transaction_ids: ['coffee', id] })).toMatch(why);
    }
  });

  it('filters combine, and leave transfers and other people\'s shares out unless asked', async () => {
    const dec = { new_category: NY, start_date: '2026-12-01', end_date: '2026-12-31', current_category: 'Food' };
    const p = await planned('bulk_edit_category', dec);
    const { transactions } = await state();
    const want = transactions.filter((t) => t.type === 'expense' && t.category === 'Food' && t.date >= '2026-12-01').map((t) => t.id).sort();
    expect((p.request.body as { transactions: { id: string }[] }).transactions.map((u) => u.id).sort()).toEqual(want);
    expect(p.lines.some((l) => l.includes("only other people's shares"))).toBe(true);
    const all = await planned('bulk_edit_category', { new_category: NY, start_date: '2026-12-02', end_date: '2026-12-05', include_transfers: true, include_others_shares: true });
    const body = all.request.body as { transactions: { id: string }[]; splits: { id: string }[] };
    expect(body.transactions.map((u) => u.id)).toContain('move');
    expect(body.splits.map((u) => u.id)).toContain('sp-Gift-Lan');
    expect(body.transactions.some((u) => ['pay1', 'Ramen-Lan', 'Ramen-Lan-back'].includes(u.id))).toBe(false);
  });
});

const spendId = async (desc: string, type = 'expense') => (await state()).transactions.find((t) => t.description === desc && t.type === type)!.id;

describe('group tab spendings', () => {
  it('group_tab_spend splits one bill by custom amounts; edits keep the proportion; delete takes it all back', async () => {
    const before = await state();
    const [tab] = before.fundings;
    await run('group_tab_spend', { tab: 'New York', amount: 100, description: 'Show', account: 'Card', category: NY, shares: [{ name: 'me', amount: 20 }, { name: 'An', amount: 50 }] });
    let now = (await state()).fundings[0];
    const delta = (f: Funding) => f.participants.map((p, n) => cents(p.contributed - tab.participants[n].contributed));
    expect(delta(now)).toEqual([20, 50, 30]);

    const id = await spendId('Show');
    const p = await run('edit_group_spending', { spending_id: id, amount: 200 });
    expect(p.lines).toEqual(expect.arrayContaining(['Amount: $100.00 → $200.00', 'Me: $20.00 → $40.00', 'An: $50.00 → $100.00', 'Bình: $30.00 → $60.00']));
    const s = await state();
    now = s.fundings[0];
    expect(delta(now)).toEqual([40, 100, 60]);
    expect(now.spent).toBe(cents(tab.spent + 200));
    expect(s.accounts.find((a) => a.id === 'card')!.balance).toBe(4200);
    expect(s.transactions).toHaveLength(before.transactions.length + 2);
    expect(s.transactions.filter((t) => t.description === 'Show').map((t) => t.amount).sort()).toEqual([160, 40]);
    expect((await tool('find_transactions', { query: 'show', tab: 'New York' })).transactions[0].customShares).toEqual([{ name: 'An', amount: 100 }, { name: 'Bình', amount: 60 }]);

    await run('delete_group_spending', { spending_id: id });
    expect(comparable(await state())).toEqual(comparable(before));
  });

  it('an equal spending stays equal when its amount changes; every field moves together', async () => {
    const before = await state();
    const id = await spendId('NYC 0'); // $30, $10 each
    const p = await run('edit_group_spending', { spending_id: id, amount: 60, description: 'Museum', date: '2026-12-10', account: 'Checking', category: NY });
    expect(p.lines).toEqual(expect.arrayContaining(['Description: NYC 0 → Museum', 'Date: 2026-08-20 → 2026-12-10', 'Account: Card → Checking', `Category: Other → ${NY}`, 'An: $10.00 → $20.00']));
    const after = await state();
    const rows = after.transactions.filter((t) => t.description === 'Museum');
    expect(rows.map((t) => [t.type, t.amount, t.category, t.account, t.date]).sort()).toEqual([['expense', 20, NY, 'chk', '2026-12-10'], ['transfer', 40, 'Funding', 'chk', '2026-12-10']]);
    expect(after.transactions).toHaveLength(before.transactions.length);
    expect(byId(after.accounts).card.balance).toBe(3970);
    expect(byId(after.accounts).chk.balance).toBe(4940);
    expect(names(after.fundings[0]).An).toBe(cents(names(before.fundings[0]).An + 10));
    await run('undo_action', {});
    expect(comparable(await state())).toEqual(comparable(before));
  });

  it('category only: one cell changes, found from either row of the spending', async () => {
    const before = await state();
    const p = await run('edit_group_spending', { spending_id: await spendId('NYC 3', 'transfer'), category: NY });
    expect(p.request.path).toBe('/api/recategorize');
    const after = await state();
    expect(after.transactions.filter((t, n) => t.category !== before.transactions[n].category).map((t) => t.description)).toEqual(['NYC 3']);
    expect({ ...after, transactions: [] }).toEqual({ ...before, transactions: [] });
  });

  it('refuses shares that do not add up, unknown people and no-op edits', async () => {
    const spending_id = await spendId('NYC 0');
    expect(await refused('edit_group_spending', { spending_id, shares: [{ name: 'An', amount: 31 }] })).toMatch(/more than the \$30/);
    expect(await refused('edit_group_spending', { spending_id, shares: [{ name: 'me', amount: 1 }, { name: 'An', amount: 1 }, { name: 'Bình', amount: 1 }] })).toMatch(/add up to \$3.00/);
    expect(await refused('edit_group_spending', { spending_id, shares: [{ name: 'Zed', amount: 1 }] })).toMatch(/no person/);
    expect(await refused('edit_group_spending', { spending_id, category: 'Other' })).toMatch(/nothing to change/);
    expect(await refused('edit_group_spending', { spending_id: 'coffee', category: NY })).toMatch(/no group tab spending/);
    expect(await refused('edit_transaction', { id: spending_id, category: NY })).toMatch(/edit_group_spending/);
  });

  it('a reimbursed vault spending keeps its reimbursement in step, and delete reverses it', async () => {
    const vault: Funding = {
      id: 'v', description: 'Vault', account: 'sav', poolAccountId: 'sav', date: '2026-12-01', kind: 'real', closed: false, totalContributed: 300, spent: 90, contributionTxId: '', spendTxIds: ['v1'], repayments: [],
      participants: [{ name: 'An', contributed: 300, isMe: false }], contributions: [], reimbursements: [{ id: 'vr', spendKey: '2026-12-07T10:00:00.000Z', amount: 90, account: 'card', date: '2026-12-08' }],
    };
    await m.sheets.addTransactions('mock', SID, [
      { id: 'v1', date: '2026-12-07', description: 'Cake', amount: 90, type: 'transfer', category: 'Funding', account: 'card', toAccount: '', createdAt: '2026-12-07T10:00:00.000Z' },
      { id: 'vr', date: '2026-12-08', description: 'reimb', amount: 90, type: 'transfer', category: 'FundingReimburse', account: 'sav', toAccount: 'card' },
    ]);
    await m.sheets.upsertFunding('mock', SID, vault);
    expect(await refused('edit_group_spending', { spending_id: 'v1', category: NY })).toMatch(/no share/);
    const p = await run('edit_group_spending', { spending_id: 'v1', amount: 100 });
    expect(p.lines).toContain('Its reimbursement is updated to $100.00 into Card');
    let s = await state();
    expect(byId(s.fundings).v).toMatchObject({ spent: 100, reimbursements: [{ amount: 100, account: 'card', date: '2026-12-08' }] });
    expect([byId(s.accounts).sav.balance, byId(s.accounts).card.balance]).toEqual([890, 4000]);
    await run('delete_group_spending', { spending_id: 'v1' });
    s = await state();
    expect(byId(s.fundings).v).toMatchObject({ spent: 0, reimbursements: [], spendTxIds: [] });
    expect([byId(s.accounts).sav.balance, byId(s.accounts).card.balance]).toEqual([990, 4000]); // charge and reimbursement cancel out on the card
  });
});

describe('shares that a manual re-split changed', () => {
  it('refuses to take back more than someone has left, instead of saving shares that do not add up', async () => {
    const { fundings: [tab] } = await state();
    await run('group_tab_people', { tab: 'New York', split: 'custom', amounts: [{ name: 'An', amount: 0 }] });
    const spending_id = await spendId('NYC 40');
    expect(await refused('delete_group_spending', { spending_id })).toMatch(/re-split/i);
    await run('group_tab_people', { tab: 'New York', split: 'equal' });
    await run('delete_group_spending', { spending_id: await spendId('NYC 40') });
    const after = (await state()).fundings[0];
    expect(after.spent).toBe(cents(tab.spent - 70));
    expect(sum(after.participants.map((p) => p.contributed))).toBe(after.spent);
  });
});

describe('edit_split', () => {
  it('category only relabels the user\'s row and every member', async () => {
    const before = await state();
    await run('edit_split', { split_id: 'Ramen-Lan', category: NY });
    const after = await state();
    expect(after.splits.filter((s) => s.category === NY).map((s) => s.id)).toEqual(['sp-Ramen-Lan', 'sp-Ramen-Quý']);
    expect(byId(after.transactions)['Ramen-me'].category).toBe(NY);
    expect(after.accounts).toEqual(before.accounts);
  });

  it('shares, date and description change together; paybacks stay; undo restores', async () => {
    const before = await state();
    const p = await run('edit_split', { split_id: 'sp-Ramen-Lan', description: 'Sushi', date: '2026-12-09', shares: [{ name: 'Lan', amount: 30 }, { name: 'me', amount: 10 }] });
    expect(p.lines).toEqual(expect.arrayContaining(['Me: $20.00 → $10.00', 'Lan: $20.00 → $30.00']));
    const after = await state();
    const lan = byId(after.splits)['sp-Ramen-Lan'];
    expect(lan).toMatchObject({ amount: 30, repaidAmount: 5, repaymentTxIds: ['Ramen-Lan-back'], billName: 'Sushi', date: '2026-12-09', settled: false });
    expect(byId(after.transactions)[lan.frontedTxId!]).toMatchObject({ amount: 30, date: '2026-12-09', account: 'card' });
    expect(byId(after.transactions)['Ramen-me']).toMatchObject({ amount: 10, description: 'Sushi', date: '2026-12-09' });
    expect(after.accounts).toEqual(before.accounts); // same total, same card
    expect(after.transactions).toHaveLength(before.transactions.length);
    await run('undo_action', { action_id: p.fp });
    expect(comparable(await state())).toEqual(comparable(before));
  });

  it('takes someone off only if they paid nothing back', async () => {
    expect(await refused('edit_split', { split_id: 'sp-Ramen-Lan', shares: [{ name: 'Lan', amount: 0 }] })).toMatch(/already paid/);
    await run('edit_split', { split_id: 'sp-Ramen-Lan', shares: [{ name: 'Quý', amount: 0 }] });
    const after = await state();
    expect(after.splits.map((s) => s.id)).not.toContain('sp-Ramen-Quý');
    expect(byId(after.transactions)['Ramen-Quý']).toBeUndefined();
    expect(byId(after.accounts).card.balance).toBe(3980);
  });
});

describe('save_group_tab and edit_bill_people', () => {
  it('creates a tab whose default category is used by new spendings, then renames it', async () => {
    await run('save_group_tab', { name: 'Tokyo', people: ['Lan', 'Quý'], default_category: NY });
    await run('group_tab_spend', { tab: 'Tokyo', amount: 90, description: 'Hotel', account: 'Card' });
    let s = await state();
    const tokyo = s.fundings.find((f) => f.description === 'Tokyo')!;
    expect(tokyo).toMatchObject({ autoSplit: true, defaultCategory: NY, spent: 90 });
    expect(tokyo.participants.map((p) => p.contributed)).toEqual([30, 30, 30]);
    expect(s.transactions.find((t) => t.description === 'Hotel' && t.type === 'expense')!.category).toBe(NY);
    const p = await run('save_group_tab', { tab: 'Tokyo', name: 'Tokyo 27', default_category: '' });
    expect(p.lines).toEqual(expect.arrayContaining(['Name: Tokyo → Tokyo 27', `Default category: ${NY} → —`]));
    s = await state();
    expect(byId(s.fundings)[tokyo.id]).toEqual({ ...tokyo, description: 'Tokyo 27', defaultCategory: undefined });
    expect(await refused('save_group_tab', { name: 'new york', people: ['Lan'] })).toMatch(/already exists/);
    expect(await refused('save_group_tab', { tab: 'Tokyo 27', default_category: 'Nope' })).toMatch(/unknown/);
  });

  it('sets who shares a bill, with custom and equal parts, and clears it', async () => {
    await m.sheets.upsertBill('mock', SID, { id: 'net', name: 'Internet', amount: 90, frequency: 'monthly', nextDue: '2027-01-01', account: 'chk', category: 'Bills', isActive: true, splitContactId: 'c-Lan', splitAmount: 45 });
    const p = await run('edit_bill_people', { bill: 'Internet', people: [{ name: 'Lan', amount: 30 }, { name: 'Quý' }] });
    expect(p.lines).toEqual(expect.arrayContaining(['Lan: $45.00 → $30.00', 'Quý: $30.00 (new)', 'Me: $45.00 → $30.00']));
    expect((await state()).bills[0]).toMatchObject({ amount: 90, splitParticipants: [{ contactId: 'c-Lan', amount: 30 }, { contactId: 'c-Quý', amount: 30 }] });
    expect((await state()).bills[0].splitContactId).toBe('');
    expect(await refused('edit_bill_people', { bill: 'Internet', people: [{ name: 'Lan', amount: 91 }] })).toMatch(/more than/);
    expect(await refused('edit_bill_people', { bill: 'Internet', people: [{ name: 'Nobody' }] })).toMatch(/not in the user's people list/);
    await run('edit_bill_people', { bill: 'Internet', people: [] });
    expect((await state()).bills[0].splitParticipants).toBeUndefined();
  });
});

describe('undo_action', () => {
  it('reverses adds, deletes and bulk paybacks, balances included', async () => {
    const before = await state();
    const actions: [string, Record<string, unknown>][] = [
      ['add_transaction', { type: 'expense', amount: 12, description: 'Tea', account: 'Checking' }],
      ['delete_transaction', { id: 'coffee' }],
      ['settle_paybacks', {}],
      ['split_expense', { description: 'Tacos', total: 30, people: [{ name: 'Lan' }], account: 'Card' }],
      ['transfer_money', { from: 'Checking', to: 'Savings', amount: 40 }],
      ['delete_record', { kind: 'owed_item', name: 'sp-Ramen-Lan' }],
      ['save_category', { type: 'expense', name: 'Tokyo' }],
    ];
    for (const [name, input] of actions) {
      await run(name, input);
      expect(comparable(await state()), name).not.toEqual(name === 'save_category' ? {} : comparable(before));
      await run('undo_action', {});
      expect(comparable(await state()), name).toEqual(comparable(before));
    }
    expect((await get(m.sheets.getSettings)).customExpenseCategories).toEqual([NY]);
    const log = await get(m.store.loadActions);
    expect(log).toHaveLength(actions.length);
    expect(log.every((a) => a.undoneAt)).toBe(true);
    expect(await refused('undo_action', {})).toMatch(/nothing to undo/);
  });

  it('refuses when a record changed since, or a created one is in use', async () => {
    const add = await run('add_transaction', { type: 'expense', amount: 12, description: 'Tea', account: 'Checking' });
    await run('edit_transaction', { id: await spendId('Tea'), amount: 15 });
    const before = await state();
    expect(await refused('undo_action', { action_id: add.fp })).toMatch(/has changed since/);
    expect(await state()).toEqual(before);
    const person = await run('save_person', { name: 'Mai' });
    await run('add_loan', { direction: 'lent', person: 'Mai', amount: 5, account: 'Checking' });
    expect(await refused('undo_action', { action_id: person.fp })).toMatch(/used by other records/);
    const cat = await run('save_category', { type: 'expense', name: 'Tokyo' });
    await run('edit_transaction', { id: 'coffee', category: 'Tokyo' });
    expect(await refused('undo_action', { action_id: cat.fp })).toMatch(/"Tokyo" is in use/);
  });

  it('a card for an undo that changed meanwhile is refused; a failed undo changes nothing', async () => {
    await run('add_transaction', { type: 'expense', amount: 12, description: 'Tea', account: 'Checking' });
    const stale = await planned('undo_action', {});
    await run('transfer_money', { from: 'Checking', to: 'Savings', amount: 1 });
    expect((await confirm('undo_action', {}, stale.fp)).status).toBe(409);
    const before = await state();
    const p = await planned('undo_action', {});
    fault.next = 'before';
    expect((await confirm('undo_action', {}, p.fp)).status).toBe(503);
    expect(await state()).toEqual(before);
    fault.next = 'after';
    expect((await confirm('undo_action', {}, p.fp)).status).toBe(200);
  });

  it('recent_actions lists what can be undone, newest first', async () => {
    const tea = await run('add_transaction', { type: 'expense', amount: 12, description: 'Tea', account: 'Checking' });
    await run('undo_action', {});
    const cake = await run('add_transaction', { type: 'expense', amount: 9, description: 'Cake', account: 'Checking' });
    const history = (await get(m.store.loadActions)).map((a) => ({ id: a.id, at: a.at, title: a.title, undone: !!a.undoneAt }));
    const out = JSON.parse(m.tools.runAdvisorTool('recent_actions', {}, { ...(await inputs()).toolEnv, history }));
    expect(out.actions.map((a: { id: string; undone: boolean }) => [a.id, a.undone])).toEqual([[cake.fp, false], [tea.fp, true]]);
  });

  it('keeps the last 30', async () => {
    for (let n = 1; n <= 32; n++) await run('set_budget', { category: 'Food', amount: 500 + n });
    const log = await get(m.store.loadActions);
    expect(log).toHaveLength(30);
    expect(log.at(-1)!.changes[0]).toMatchObject({ t: 'Budgets', id: 'b-food' });
  }, 20_000);
});

describe('find_transactions with dates, tab and pages', () => {
  it('lists every tab spending once, at any age, page by page, with ids that say how to edit them', async () => {
    const pages = await Promise.all([1, 2].map((page) => tool('find_transactions', { tab: 'new york', page })));
    expect(pages.map((p) => p.transactions.length)).toEqual([40, 6]);
    expect(pages[0]).toMatchObject({ matches: 46, page: 1, pages: 2, moreNotShown: 6 });
    const rows = pages.flatMap((p) => p.transactions);
    expect(new Set(rows.map((r: { id: string }) => r.id)).size).toBe(46);
    expect(rows.at(-1)).toMatchObject({ date: '2026-08-20', tab: 'New York', tabId: 'ny', editable: true, editWith: 'edit_group_spending' });
    expect(rows.find((r: { description: string }) => r.description === 'NYC 0')).toMatchObject({ amount: 10, wholeBill: 30 });
  });

  it('a date range reaches past 2 months; without one old rows are only counted', async () => {
    expect((await tool('find_transactions', { start_date: '2026-08-01', end_date: '2026-08-31', category: 'Food' })).transactions).toHaveLength(3);
    const old = await tool('find_transactions', { query: 'nyc', months: 12 });
    expect(old).toMatchObject({ matches: 46, olderNotListed: 6 });
    expect(await tool('find_transactions', { start_date: '2026-13-01' })).toEqual({ error: 'start_date must be YYYY-MM-DD' });
    expect((await tool('find_transactions', { tab: 'Paris' })).tabs).toEqual([{ id: 'ny', name: 'New York' }]);
  });

  it('marks what each row belongs to', async () => {
    const rows = byId((await tool('find_transactions', { page_size: 100, start_date: '2026-12-01' })).transactions as { id: string }[]);
    expect(rows['Ramen-me']).toMatchObject({ splitId: 'sp-Ramen-Lan', editable: true, editWith: 'edit_split' });
    expect(rows['Ramen-Lan']).toMatchObject({ othersShare: true, editWith: 'edit_split' });
    expect(rows['Ramen-Lan-back']).toMatchObject({ editable: false });
    expect(rows.pay1).toMatchObject({ tabId: 'ny', editable: false });
    expect(rows.coffee).toMatchObject({ editable: true, editWith: 'edit_transaction' });
  });
});

describe('several cards planned together, confirmed one after another', () => {
  /** Plan every card first (one Nova reply), then confirm them in order. */
  async function together(cards: [string, Record<string, unknown>][]) {
    const plans: ActionPlan[] = [];
    for (const [t, i] of cards) plans.push(await planned(t, i));
    const statuses: number[] = [];
    for (const [n, [t, i]] of cards.entries()) {
      vi.setSystemTime(Date.now() + 1000);
      statuses.push((await confirm(t, i, plans[n].fp)).status);
    }
    return { plans, statuses };
  }
  const payback = (person: string, amount: number, account = 'Checking'): [string, Record<string, unknown>] => ['group_tab_payback', { tab: 'New York', person, amount, account }];
  const tabNow = async () => (await state()).fundings[0];
  const owes = async (name: string) => Object.fromEntries(owed(await tabNow()))[name];

  it('everyone pays back on one tab, then it is archived: all saved, nothing lost', async () => {
    const [an, bi] = [await owes('An'), await owes('Bình')];
    const before = await state();
    const { statuses } = await together([payback('An', an), payback('Bình', bi), ['group_tab_archive', { tab: 'New York', archived: true }]]);
    expect(statuses).toEqual([200, 200, 200]);
    const after = await state();
    expect(after.fundings[0].closed).toBe(true);
    expect(after.fundings[0].repayments).toHaveLength(3);
    expect(owed(after.fundings[0]).every(([, left]) => left === 0)).toBe(true);
    expect(byId(after.accounts).chk.balance).toBe(cents(byId(before.accounts).chk.balance + an + bi));
    expect(after.transactions).toHaveLength(before.transactions.length + 2);
  });

  it('several spendings on one tab, and deleting several, all save and the shares add up', async () => {
    const before = await tabNow();
    const spend = (amount: number, description: string): [string, Record<string, unknown>] => ['group_tab_spend', { tab: 'New York', amount, description, account: 'Card' }];
    expect((await together([spend(100, 'Show'), spend(31, 'Taxi'), spend(20.01, 'Snack')])).statuses).toEqual([200, 200, 200]);
    const mid = await state();
    expect(mid.fundings[0].spent).toBe(cents(before.spent + 151.01));
    expect(sum(Object.values(names(mid.fundings[0])))).toBe(mid.fundings[0].spent);
    const ids = ['Show', 'Taxi', 'Snack'].map((d) => mid.transactions.find((x) => x.description === d)!.id);
    expect((await together(ids.map((spending_id) => ['delete_group_spending', { spending_id }]))).statuses).toEqual([200, 200, 200]);
    expect(names(await tabNow())).toEqual(names(before));
  });

  it('two spendings with custom shares, the first ones this tab has', async () => {
    expect((await tabNow()).spendShares).toBeUndefined();
    const custom = (amount: number, description: string, an: number): [string, Record<string, unknown>] => ['group_tab_spend', { tab: 'New York', amount, description, account: 'Card', shares: [{ name: 'An', amount: an }] }];
    expect((await together([custom(100, 'Show', 50), custom(40, 'Taxi', 5)])).statuses).toEqual([200, 200]);
    expect(Object.values((await tabNow()).spendShares!).map((x) => x.an)).toEqual([50, 5]);
  });

  it('two reimbursements from one group vault', async () => {
    const vault: Funding = { id: 'v', description: 'Vault', account: 'sav', poolAccountId: 'sav', date: '2026-12-01', kind: 'real', totalContributed: 500, spent: 70, contributionTxId: '', spendTxIds: ['v1', 'v2'], repayments: [], closed: false, participants: [{ id: 'm', name: 'Me', contributed: 500, isMe: true }] };
    await m.sheets.upsertFunding('mock', SID, vault);
    await m.sheets.addTransactions('mock', SID, [['v1', 30], ['v2', 40]].map(([id, amount], n) => ({ id: String(id), date: '2026-12-02', description: String(id), amount: Number(amount), type: 'expense' as const, category: 'Food', account: 'chk', createdAt: `2026-12-02T10:00:0${n}.000Z` })));
    const back = (id: string): [string, Record<string, unknown>] => ['group_tab_reimburse', { tab: 'Vault', spending_ids: [id], move_money: true }];
    expect((await together([back('v1'), back('v2')])).statuses).toEqual([200, 200]);
    expect(byId((await state()).accounts).sav.balance).toBe(830);
  });

  it('several new categories, and an account rename after money moved in it', async () => {
    const { statuses } = await together([
      ['save_category', { type: 'expense', name: 'Pets' }], ['save_category', { type: 'expense', name: 'Garden' }],
      ['add_transaction', { type: 'expense', amount: 10, description: 'Lunch', account: 'Checking' }], ['save_account', { account: 'Checking', name: 'Main' }],
    ]);
    expect(statuses).toEqual([200, 200, 200, 200]);
    expect((await get(m.sheets.getSettings)).customExpenseCategories).toEqual([NY, 'Pets', 'Garden']);
    expect(byId((await state()).accounts).chk).toMatchObject({ name: 'Main', balance: 4990 });
  });

  it('still refuses a card saved twice, or one whose own numbers moved', async () => {
    const [t, i] = payback('Bình', 50);
    const card = await planned(t, i);
    expect((await confirm(t, i, card.fp)).status).toBe(200);
    expect((await confirm(t, i, card.fp)).status).toBe(409); // the same payback again
    expect((await tabNow()).repayments).toHaveLength(2);

    const spend = { tab: 'New York', amount: 60, description: 'Dinner', account: 'Card' };
    const shown = await planned('group_tab_spend', spend);
    const pay = await planned(...payback('An', 20));
    expect((await confirm('group_tab_spend', spend, shown.fp)).status).toBe(200);
    expect((await confirm('group_tab_spend', spend, shown.fp)).status).toBe(409); // the same spending again
    expect((await confirm(...payback('An', 20), pay.fp)).status).toBe(409); // An owes more now than the card said
  });

  it('a card is only good for its own tab, person and amount', async () => {
    await run('save_group_tab', { name: 'Tokyo', people: ['An', 'Bình'] });
    const fps = await Promise.all([payback('An', 20), payback('An', 21), payback('Bình', 20), payback('An', 20, 'Savings')].map(async ([t, i]) => (await planned(t, i)).fp));
    const archives = await Promise.all(['New York', 'Tokyo'].map(async (tab) => (await planned('group_tab_archive', { tab, archived: true })).fp));
    expect(new Set([...fps, ...archives]).size).toBe(6);
  });
});
