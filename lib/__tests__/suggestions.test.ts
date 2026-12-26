import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { findCategoryFixes, findPaidBills, findTightBudgets } from '@/lib/suggestions';
import { pastChoiceFor } from '@/lib/pastChoices';
import type { Account, Bill, Budget, Transaction } from '@/types';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));

const CATS = ['Food', 'Grocery', 'Entertainment', 'Bills', 'Other'];
let n = 0;
const tx = (description: string, category: string, over: Partial<Transaction> = {}): Transaction => ({ id: `t${++n}`, date: '2026-12-01', description, amount: 5, type: 'expense', category, account: 'chk', ...over });
const bill = (over: Partial<Bill> = {}): Bill => ({ id: 'b1', name: 'Internet', amount: 60, frequency: 'monthly', nextDue: '2026-12-15', account: 'chk', category: 'Bills', isActive: true, createdAt: '2026-01-01', ...over } as Bill);
const budget = (over: Partial<Budget> = {}): Budget => ({ id: 'g1', category: 'Food', amount: 300, period: 'monthly', ...over } as Budget);

describe('what the user normally picks', () => {
  const rows = [tx('Coffee', 'Food', { amount: 4.5 }), tx('coffee', 'Food', { amount: 4.5 }), tx('COFFEE', 'Food', { amount: 6 })];
  it('offers category, account and amount only when they are a habit', () => {
    expect(pastChoiceFor('coffee', 'expense', rows, CATS, ['chk'])).toEqual({ category: 'Food', account: 'chk', amount: '4.5' });
    expect(pastChoiceFor('coffee', 'expense', rows, CATS, ['other'])).toMatchObject({ account: '' }); // closed account
    expect(pastChoiceFor('coffee', 'income', rows, CATS, ['chk'])).toEqual({ category: '', account: '', amount: '' });
    expect(pastChoiceFor('coff', 'expense', rows, CATS, ['chk'])).toEqual({ category: '', account: '', amount: '' });
    expect(pastChoiceFor('', 'expense', rows, CATS, ['chk'])).toEqual({ category: '', account: '', amount: '' });
    expect(pastChoiceFor('coffee', 'expense', rows.slice(0, 1), CATS, ['chk'])).toMatchObject({ account: '', amount: '' }); // once is no habit
    expect(pastChoiceFor('coffee', 'expense', [tx('coffee', 'Food', { amount: 1 }), tx('coffee', 'Food', { amount: 2 })], CATS, ['chk']).amount).toBe('');
  });
});

describe('"Other" that has a usual category', () => {
  const known = [tx('Aldi', 'Grocery'), tx('ALDI', 'Grocery'), tx('aldi', 'Grocery')];
  it('needs 3 past entries that nearly all agree', () => {
    const lost = [tx('Aldi', 'Other'), tx('Aldi', 'Other')];
    expect(findCategoryFixes([...known, ...lost], CATS)).toEqual([{ key: 'cat:aldi', description: 'Aldi', category: 'Grocery', ids: lost.map((x) => x.id) }]);
    expect(findCategoryFixes([...known.slice(1), ...lost], CATS)).toEqual([]);
    expect(findCategoryFixes([...known, tx('Aldi', 'Food'), ...lost], CATS)).toEqual([]); // 75%
    expect(findCategoryFixes([...known, ...lost], ['Food'])).toEqual([]); // category gone
    expect(findCategoryFixes([...known, lost[0]], CATS, new Set([lost[0].id]))).toEqual([]); // belongs to a loan or split
  });
});

describe('a bill that looks paid', () => {
  const pay = (over: Partial<Transaction> = {}) => tx('Internet', 'Bills', { amount: 60, date: '2026-12-13', ...over });
  const found = (b: Partial<Bill>, ...rows: Transaction[]) => findPaidBills([bill(b)], rows, '2026-12-16').length;
  it('same name, within 5% and 5 days', () => {
    expect(findPaidBills([bill()], [pay()], '2026-12-16')).toMatchObject([{ key: 'bill:b1:2026-12-15', bill: { id: 'b1' } }]);
    expect([found({}, pay({ amount: 63 })), found({}, pay({ amount: 63.5 }))]).toEqual([1, 0]);
    expect([found({}, pay({ date: '2026-12-10' })), found({}, pay({ date: '2026-12-09' })), found({}, pay({ date: '2026-12-17' }))]).toEqual([1, 0, 0]);
    expect(found({}, pay({ description: 'Internet cafe' }))).toBe(0);
    expect(found({}, pay({ type: 'income' }))).toBe(0);
  });
  it('stays silent when it cannot be sure', () => {
    expect(found({}, pay(), pay({ date: '2026-12-14' }))).toBe(0);
    expect([found({ isActive: false }, pay()), found({ frequency: 'weekly' }, pay()), found({ loanAccountId: 'car' }, pay()), found({ splitParticipants: [{ contactId: 'c', amount: 30 }] }, pay({ amount: 30 }))]).toEqual([0, 0, 0, 0]);
    expect(findPaidBills([bill(), bill({ id: 'b2' })], [pay()], '2026-12-16')).toEqual([]);
  });
});

describe('a budget that is often too small', () => {
  const spend = (month: string, amount: number) => tx('x', 'Food', { date: `2026-${month}-10`, amount });
  const now = new Date(2026, 11, 15);
  it('over in 2 of the last 3 full months; this month does not count', () => {
    expect(findTightBudgets([budget()], [spend('09', 352), spend('10', 100), spend('11', 401)], now)).toMatchObject([{ key: 'budget:g1:300', monthsOver: 2, amount: 355 }]);
    expect(findTightBudgets([budget()], [spend('10', 100), spend('11', 401), spend('12', 900)], now)).toEqual([]);
    expect(findTightBudgets([budget()], [spend('09', 300), spend('10', 300), spend('11', 300)], now)).toEqual([]);
  });
  it('a changed budget is a new question', () => {
    expect(findTightBudgets([budget({ amount: 310 })], [spend('09', 352), spend('11', 401)], now)[0].key).toBe('budget:g1:310');
  });
});

describe('confirming one (real routes, no AI)', () => {
  type Post = (req: NextRequest) => Promise<Response>;
  const SID = 'suggest';
  let m: { sheets: typeof import('@/lib/sheets'); cache: typeof import('@/lib/cache'); plan: Post; execute: Post; undo: Post; settings: Post };
  beforeAll(async () => {
    vi.stubEnv('NOVAFI_MOCK', '1');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-16T12:00:00Z') });
    const { auth } = await import('@/lib/auth');
    vi.mocked(auth).mockResolvedValue({ accessToken: 'mock', spreadsheetId: SID } as never);
    const [sheets, cache, plan, execute, undo, settings] = await Promise.all([import('@/lib/sheets'), import('@/lib/cache'), import('@/app/api/advisor/plan/route'), import('@/app/api/advisor/execute/route'), import('@/app/api/undo/route'), import('@/app/api/settings/route')]);
    m = { sheets, cache, plan: plan.POST as unknown as Post, execute: execute.POST as unknown as Post, undo: undo.POST as unknown as Post, settings: settings.PATCH as unknown as Post };
  });
  afterAll(() => { vi.useRealTimers(); });
  beforeEach(async () => {
    await m.sheets.deleteAllData('mock', SID);
    await m.sheets.upsertAccount('mock', SID, { id: 'chk', name: 'Chase', type: 'checking', institution: '', balance: 1000, last4: '', color: '#000', createdAt: '2026-01-01' } as Account);
    await m.sheets.upsertBill('mock', SID, bill());
    await m.sheets.addTransactions('mock', SID, [tx('Internet', 'Bills', { id: 'pay', amount: 60, date: '2026-12-13' }), tx('Aldi', 'Other', { id: 'o1' }), tx('Aldi', 'Other', { id: 'o2' })]);
  });
  const send = (post: Post, body: unknown) => { m.cache.clearCache(); return post(new NextRequest('http://test/x', { method: 'POST', body: JSON.stringify(body) })); };
  const state = async () => { m.cache.clearCache(); return { bills: await m.sheets.getBills('mock', SID), txs: await m.sheets.getTransactions('mock', SID), accounts: await m.sheets.getAccounts('mock', SID) }; };

  it('marking a bill paid moves the due date only, and can be undone', async () => {
    const before = await state();
    const { card } = await (await send(m.plan, { tool: 'pay_bill', input: { bill: 'b1', date: '2026-12-13', record_transaction: false } })).json();
    expect(await state()).toEqual(before); // the card alone (or Cancel) saves nothing
    const res = await send(m.execute, card);
    expect(res.status).toBe(200);
    const after = await state();
    expect(after.bills[0].nextDue).toBe('2027-01-15');
    expect([after.txs, after.accounts]).toEqual([before.txs, before.accounts]);
    const { undo } = await res.json();
    if (undo) { expect((await send(m.undo, undo)).status).toBe(200); expect((await state()).bills[0].nextDue).toBe('2026-12-15'); }
  });

  it('fixes the categories of exactly the listed expenses', async () => {
    const { card } = await (await send(m.plan, { tool: 'bulk_edit_category', input: { transaction_ids: ['o1', 'o2'], new_category: 'Grocery' } })).json();
    expect((await send(m.execute, card)).status).toBe(200);
    const { txs, accounts } = await state();
    expect(Object.fromEntries(txs.map((x) => [x.id, x.category]))).toEqual({ pay: 'Bills', o1: 'Grocery', o2: 'Grocery' });
    expect(accounts[0].balance).toBe(1000);
  });

  it('plans nothing else', async () => {
    expect((await send(m.plan, { tool: 'delete_transaction', input: { transaction_id: 'o1' } })).status).toBe(400);
    expect((await send(m.plan, { tool: 'pay_bill', input: { bill: 'gone' } })).status).toBe(422);
  });

  it('a dismissed suggestion is kept in the sheet, and can come back', async () => {
    const key = findPaidBills((await state()).bills, (await state()).txs, '2026-12-16')[0].key;
    expect((await send(m.settings, { list: 'dismissedSuggestions', add: [key] })).status).toBe(200);
    expect((await m.sheets.getSettings('mock', SID)).dismissedSuggestions).toEqual([key]);
    await send(m.settings, { list: 'dismissedSuggestions', remove: [key] });
    expect((await m.sheets.getSettings('mock', SID)).dismissedSuggestions).toEqual([]);
  });
});
