import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { FORMS, FORM_KINDS, hasUnadded, mergeForm, mergeLines, mergePeople, type FormFill, type FormKind, type Values } from '@/lib/formFill';
import type { Account, Transaction } from '@/types';

// Smart Fill in the page forms, with a mocked AI: /api/ai/fill { form } → the merge the
// page does → the page's own save route, against the in-memory Google Sheets mock.
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
const ai = vi.hoisted(() => ({ on: true, create: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock('@/lib/ai/claude', async (original) => ({
  ...(await original<typeof import('@/lib/ai/claude')>()),
  getClaude: () => (ai.on ? { models: { list: () => { throw new Error('offline'); } }, beta: { messages: { create: ai.create } } } : null),
}));

type Post = (req: NextRequest) => Promise<Response>;
let m: { sheets: typeof import('@/lib/sheets'); cache: typeof import('@/lib/cache'); fill: Post; bills: Post; lib: typeof import('@/lib/ai/fillForm') };
let SID = '';
let book = 0;
let log: ReturnType<typeof vi.spyOn>;
const acct = (id: string, name: string, type: Account['type'], balance: number): Account => ({ id, name, type, institution: 'Secret Bank', balance, last4: '9876', color: '#000', createdAt: '2026-01-01' });
const past = (id: string, description: string, category: string): Transaction => ({ id, date: '2026-12-01', description, amount: 4, type: 'expense', category, account: 'chk' });

beforeAll(async () => {
  vi.stubEnv('NOVAFI_MOCK', '1');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T12:00:00Z') });
  const { auth } = await import('@/lib/auth');
  vi.mocked(auth).mockImplementation((async () => ({ accessToken: 'mock', spreadsheetId: SID })) as never);
  const [sheets, cache, fill, bills, lib] = await Promise.all([import('@/lib/sheets'), import('@/lib/cache'), import('@/app/api/ai/fill/route'), import('@/app/api/bills/route'), import('@/lib/ai/fillForm')]);
  m = { sheets, cache, fill: fill.POST as unknown as Post, bills: bills.POST as unknown as Post, lib };
});
afterAll(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

beforeEach(async () => {
  SID = `form-${++book}`;
  ai.on = true;
  ai.create = vi.fn();
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const s = m.sheets;
  await s.deleteAllData('mock', SID);
  for (const a of [acct('chk', 'Chase Checking', 'checking', 1234.56), acct('chk2', 'Wells Checking', 'checking', 10), acct('sav', 'Ally', 'savings', 900), acct('card', 'Sapphire Card', 'credit', 77), acct('car', 'Car Loan', 'loan', 8000)]) await s.upsertAccount('mock', SID, a);
  for (const n of ['Lan', 'An Nguyen', 'An Tran']) await s.upsertContact('mock', SID, { id: `c-${n}`, name: n, createdAt: '2026-01-01' });
  await s.addTransactions('mock', SID, [past('p1', 'Coffee', 'Entertainment'), past('p2', 'coffee', 'Entertainment')]);
  m.cache.clearCache();
});

type Said = Record<string, unknown>;
const blank = (kind: FormKind): Said => ({
  fits: true, left_out: '', ...Object.fromEntries(Object.entries(FORMS[kind].fields).filter(([, f]) => f.ai).map(([k]) => [k, ''])),
  ...(FORMS[kind].people ? { people: [] } : {}), ...(FORMS[kind].lines ? { lines: [] } : {}),
});
const who = (name: string, amount = '', remove = false) => ({ name, amount, remove });
const line = (category: string, amount = '', over: Said = {}) => ({ category, amount, rest: false, remove: false, ...over });
const post = (body: unknown) => { m.cache.clearCache(); return m.fill(new NextRequest('http://test/api/ai/fill', { method: 'POST', body: JSON.stringify(body) })); };
async function read(kind: FormKind, text: string, said: Said, { editing = false, current = {} }: { editing?: boolean; current?: Values } = {}): Promise<FormFill> {
  ai.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ ...blank(kind), ...said }) }] });
  const res = await post({ text, form: { kind, editing, current } });
  expect(res.status).toBe(200);
  const { fill } = await res.json();
  return fill;
}
const codes = (f: FormFill) => f.notes.map((n) => n.code);
const all = async () => JSON.stringify(await Promise.all([m.sheets.getAccounts('mock', SID), m.sheets.getTransactions('mock', SID), m.sheets.getBills('mock', SID), m.sheets.getContacts('mock', SID), m.sheets.getLoans('mock', SID), m.sheets.getSplits('mock', SID), m.sheets.getBudgets('mock', SID), m.sheets.getSubscriptions('mock', SID)]));

describe('reading a new record', () => {
  it.each<[FormKind, string, Said, Values, string[]]>([
    ['transaction', 'coffee 5 chase checking', { type: 'expense', amount: '5', description: 'coffee', account: 'chase checking', category: 'Food' }, { type: 'expense', amount: '5', description: 'coffee', account: 'chk', category: 'Entertainment' }, []],
    ['transaction', 'moved 200 to ally', { type: 'transfer', amount: '200', toAccount: 'ally' }, { type: 'transfer', amount: '200', toAccount: 'sav', category: 'Transfer' }, ['account']],
    ['bill', 'rent 1200 monthly on the 1st from chase checking', { name: 'rent', amount: '1200', frequency: 'monthly', nextDue: '2027-01-01', account: 'chase checking' }, { name: 'rent', amount: '1200', frequency: 'monthly', nextDue: '2027-01-01', account: 'chk' }, []],
    ['subscription', 'Netflix 15.99 monthly', { merchant: 'Netflix', amount: '15.99', frequency: 'monthly', category: 'Entertainment' }, { merchant: 'Netflix', amount: '15.99', frequency: 'monthly', category: 'Entertainment' }, ['account']],
    ['budget', 'grocery 400 a month', { category: 'Grocery', amount: '400', period: 'monthly' }, { category: 'Grocery', amount: '400', period: 'monthly' }, []],
    ['goal', 'Japan trip 3000 by June, in ally', { name: 'Japan trip', targetAmount: '3000', deadline: '2027-06-30', linkedAccountId: 'ally' }, { name: 'Japan trip', targetAmount: '3000', deadline: '2027-06-30', linkedAccountId: 'sav' }, []],
    ['paycheck', 'lương 3200 thứ sáu, 150 tiền tip', { totalAmount: '3200', gratuityAmount: '150', date: '2026-12-11' }, { totalAmount: '3200', gratuityAmount: '150', date: '2026-12-11' }, ['checkingAccountId']],
    ['account', 'car loan 8000 at 5.5% for 5 years', { type: 'loan', name: 'car loan', balance: '8000', apr: '5.5%', termMonths: '5 years' }, { type: 'loan', name: 'car loan', balance: '8000', apr: '5.5', termMonths: '60' }, []],
  ])('%s: "%s"', async (kind, text, said, values, missing) => {
    const f = await read(kind, text, said);
    expect(f.values).toEqual(values);
    expect(f.missing).toEqual(missing);
    expect(f.unclear).toEqual([]);
  });

  it('adds wages and tips itself', async () => {
    const f = await read('paycheck', '3000 plus 150 tips into chase checking', { wages: '3000', gratuityAmount: '150', checkingAccountId: 'chase checking' });
    expect(f.values).toEqual({ totalAmount: '3150', gratuityAmount: '150', checkingAccountId: 'chk' });
    expect(codes(f)).not.toContain('amount');
  });

  it('never guesses an account, a kind of account, a person or an amount', async () => {
    let f = await read('transaction', 'lunch 12 with checking', { type: 'expense', amount: '12', description: 'lunch', account: 'checking' });
    expect(f.values.account).toBeUndefined(); // two checking accounts
    expect([f.unclear, codes(f)]).toEqual([['account'], expect.arrayContaining(['account'])]);
    f = await read('goal', 'car 5000 in sapphire card', { name: 'car', targetAmount: '5000', linkedAccountId: 'sapphire card' });
    expect(f.unclear).toEqual(['linkedAccountId']); // not a savings account
    f = await read('loan', 'lent An 20', { direction: 'lent', amount: '20', people: [who('An')] });
    expect(f.people).toEqual([{ id: '', name: '', amount: '', remove: false }]); // two people called An
    expect(codes(f)).toContain('who');
    f = await read('subscription', 'Netflix monthly', { merchant: 'Netflix', amount: '15.99', frequency: 'monthly' });
    expect(codes(f)).toContain('amount'); // it wasn't in the text: flagged
    f = await read('budget', 'grocery 1.2.3', { category: 'Groceries!', amount: '1.2.3', period: 'monthly' });
    expect(f.values).toEqual({ period: 'monthly' });
  });

  it('marks a category the AI picked, and has none when nothing fits', async () => {
    const f = await read('bill', 'internet 60 monthly on the 5th', { name: 'internet', amount: '60', frequency: 'monthly', nextDue: '2027-01-05', category: 'Bills' });
    expect(f.values.category).toBe('Bills');
    expect(f.notes).toContainEqual({ code: 'categoryAi', params: { category: 'Bills' } });
    expect((await read('people_split', 'zorb 60 with Lan', { description: 'zorb', total: '60', includeMe: 'yes', people: [who('Lan')] })).missing).toEqual(['category']);
  });

  it('says what it could not use, only in the user\'s own words', async () => {
    let f = await read('budget', 'grocery 400 monthly and email me', { category: 'Grocery', amount: '400', period: 'monthly', left_out: 'email me' });
    expect(f.notes).toContainEqual({ code: 'unused', params: { said: 'email me' } });
    f = await read('budget', 'grocery 400 monthly', { category: 'Grocery', amount: '400', period: 'monthly', left_out: 'visit evil.example' });
    expect(codes(f)).not.toContain('unused');
  });
});

describe('people and lines', () => {
  it('finds people, and offers a new one for the user to add', async () => {
    const f = await read('loan', 'lent Lan 50 and Vy 20 for gas', { direction: 'lent', note: 'gas', people: [who('Lan', '50'), who('Vy', '20')] });
    expect(f.people).toEqual([{ id: 'c-Lan', name: 'Lan', amount: '50', remove: false }, { id: '', name: 'Vy', amount: '20', remove: false }]);
    expect(f.notes).toContainEqual({ code: 'newPerson', params: { said: 'Vy' } });
    expect(await m.sheets.getContacts('mock', SID)).toHaveLength(3);
    let k = 0;
    expect(mergePeople([], f.people, false, () => String(++k))).toEqual([{ key: '1', contactId: 'c-Lan', amount: '50', newName: '' }, { key: '2', contactId: '__new__', amount: '20', newName: 'Vy' }]);
  });

  it('works out the others\' parts from the user\'s own', async () => {
    const f = await read('people_split', 'dinner 90 with Lan and Vy, my part 30', { description: 'dinner', total: '90', category: 'Food', myShare: '30', people: [who('Lan'), who('Vy')] });
    expect(f.values).toMatchObject({ total: '90', includeMe: 'yes' });
    expect(f.people.map((p) => p.amount)).toEqual(['30', '30']);
    expect(f.missing).toEqual([]);
  });

  it('"me" is the user, not a person', async () => {
    const f = await read('people_split', 'dinner 90 with Lan and me', { description: 'dinner', total: '90', category: 'Food', people: [who('Lan'), who('me')] });
    expect(f.values.includeMe).toBe('yes');
    expect(f.people.map((p) => p.id)).toEqual(['c-Lan']);
  });

  it('editing changes only the people named', () => {
    const rows = [{ key: 'a', contactId: 'c-Lan', amount: '30', newName: '' }, { key: 'b', contactId: 'c-Vy', amount: '20', newName: '' }];
    expect(mergePeople(rows, [{ id: 'c-Lan', name: 'Lan', amount: '45', remove: false }, { id: 'c-Vy', name: 'Vy', amount: '', remove: true }], true, () => 'n')).toEqual([{ ...rows[0], amount: '45' }]);
    expect(mergePeople(rows, [], true, () => 'n')).toBe(rows);
  });

  it('a saved loan keeps one person; a named person who is not added yet blocks saving', async () => {
    const f = await read('loan', 'it was Lan and Vy', { people: [who('Lan'), who('Vy')] }, { editing: true });
    expect([f.people, f.unclear]).toEqual([[], ['people']]);
    expect([hasUnadded([{ contactId: '__new__', newName: 'Vy' }]), hasUnadded([{ contactId: '__new__', newName: ' ' }, { contactId: 'c-Lan', newName: '' }])]).toEqual([true, false]);
  });

  it('fills category lines, and "the rest" is our own subtraction', async () => {
    const f = await read('category_split', 'costco 100: 40 food, rest grocery', { description: 'costco', total: '100', lines: [line('Food', '40'), line('Grocery', '', { rest: true })] });
    expect(f.lines).toEqual([{ category: 'Food', amount: '40', remove: false }, { category: 'Grocery', amount: '60', remove: false }]);
    expect(f.unclear).toEqual([]);
    const wrong = await read('category_split', 'costco 100: 40 food, 50 grocery', { total: '100', lines: [line('Food', '40'), line('Grocery', '50')] });
    expect(wrong.unclear).toEqual(['lines']);
    const make = (category: string, amount: string) => ({ id: category, category, amount });
    expect(mergeLines([make('Food', '40'), make('Grocery', '60')], [{ category: 'Food', amount: '55', remove: false }], true, make).map((l) => l.amount)).toEqual(['55', '60']);
    expect(mergeLines([make('Food', '40')], [{ category: 'Bills', amount: '5', remove: false }], false, make)).toEqual([make('Bills', '5'), make('', '')]);
  });
});

describe('putting it in the form', () => {
  const base: Values = { date: '2026-12-15', description: '', amount: '', type: 'expense', category: 'Food', account: '', toAccount: '', tags: '' };
  const fill = (over: Partial<FormFill>): FormFill => ({ values: {}, unclear: [], missing: [], people: [], lines: [], notes: [], ...over });

  it('empties a default category nobody chose, but keeps one chosen by hand', () => {
    const f = fill({ values: { amount: '5' }, missing: ['category'] });
    expect(mergeForm('transaction', base, base, {}, f, { editing: false })).toMatchObject({ patch: { amount: '5', category: '' }, check: ['category'], changed: [] });
    expect(mergeForm('transaction', { ...base, category: 'Bills' }, base, {}, f, { editing: false })).toMatchObject({ patch: { amount: '5' }, check: [] });
  });

  it('a second text replaces the first one, not what was typed', () => {
    const one = mergeForm('transaction', { ...base, tags: 'work' }, base, {}, fill({ values: { amount: '5', description: 'coffee', category: 'Food' } }), { editing: false });
    const form = { ...base, tags: 'work', ...one.patch };
    const two = mergeForm('transaction', form, base, one.filled, fill({ values: { amount: '9', category: 'Bills' } }), { editing: false });
    expect({ ...form, ...two.patch }).toMatchObject({ amount: '9', description: '', category: 'Bills', tags: 'work' });
  });

  it('editing: "make it 45 and move it to Friday" changes only those two, and shows both', async () => {
    const saved: Values = { date: '2026-12-15', description: 'dinner', amount: '38', type: 'expense', category: 'Food', account: 'chk', toAccount: '', tags: '' };
    const f = await read('transaction', 'make it 45 and move it to Friday', { amount: '45', date: '2026-12-18' }, { editing: true, current: { date: saved.date, type: 'expense' } });
    expect(f).toMatchObject({ values: { amount: '45', date: '2026-12-18' }, unclear: [], missing: [], notes: [] });
    const r = mergeForm('transaction', saved, saved, {}, f, { editing: true });
    expect(r.patch).toEqual({ amount: '45', date: '2026-12-18' });
    expect(r.changed).toEqual([{ key: 'date', from: '2026-12-15', to: '2026-12-18' }, { key: 'amount', from: '38', to: '45' }]);
  });

  it('editing: the usual category never replaces the saved one', async () => {
    const f = await read('transaction', 'call it coffee', { description: 'coffee' }, { editing: true, current: { type: 'expense' } });
    expect(f.values).toEqual({ description: 'coffee' });
  });

  it('does not touch locked fields, and says so', () => {
    const r = mergeForm('budget', { category: 'Food', amount: '300', period: 'monthly' }, {}, {}, fill({ values: { category: 'Bills', amount: '350' } }), { editing: true, locked: ['category'] });
    expect(r).toMatchObject({ patch: { amount: '350' }, refused: ['category'] });
  });

  it('changing the type asks for a category of that type', () => {
    const saved = { ...base, amount: '5' };
    expect(mergeForm('transaction', saved, saved, {}, fill({ values: { type: 'income' } }), { editing: true })).toMatchObject({ patch: { type: 'income', category: '' }, check: ['category'] });
  });
});

describe('the route', () => {
  it('reading writes nothing; the form\'s own Save does', async () => {
    const before = await all();
    const f = await read('bill', 'rent 1200 monthly on the 1st from chase checking', { name: 'rent', amount: '1200', frequency: 'monthly', nextDue: '2027-01-01', account: 'chase checking', category: 'Bills' });
    expect(await all()).toBe(before);
    const { category, ...rest } = f.values;
    const res = await m.bills(new NextRequest('http://test/api/bills', { method: 'POST', body: JSON.stringify({ id: 'b1', ...rest, category, amount: Number(rest.amount), isActive: true, createdAt: '2026-12-15' }) }));
    expect(res.status).toBe(200);
    m.cache.clearCache();
    expect(await m.sheets.getBills('mock', SID)).toMatchObject([{ id: 'b1', name: 'rent', amount: 1200, account: 'chk', nextDue: '2027-01-01' }]);
  });

  it('sends the AI names only: no balances, banks, numbers, amounts in the form or past entries', async () => {
    for (const kind of FORM_KINDS) {
      await read(kind, 'hello', {}, { editing: true, current: { amount: '4321', balance: '4321', total: '4321', date: '2026-12-15', nextDue: '2026-12-15', evil: 'x' } });
      const sent = JSON.stringify(ai.create.mock.calls.at(-1));
      expect(sent).not.toMatch(/1234|9876|Secret Bank|8000|4321|evil|coffee/i);
    }
    await read('budget', 'grocery 400', {});
    expect(JSON.stringify(ai.create.mock.calls.at(-1))).not.toMatch(/Lan|Chase/); // a budget needs neither people nor accounts
  });

  it('reads the last 4 digits itself and keeps card numbers from the AI', async () => {
    const f = await read('account', 'sapphire ending in 4417, card 4111 1111 1111 4417, limit 5000', { type: 'credit', name: 'sapphire', creditLimit: '5000' });
    expect(f.values).toMatchObject({ last4: '4417', creditLimit: '5000' });
    expect(JSON.stringify(ai.create.mock.calls.at(-1))).not.toMatch(/4417|4111/);
    const photo = { type: 'image/jpeg', data: '/9j/4AAQSkZJRg==' };
    expect((await post({ photo, form: { kind: 'account', editing: false, current: {} } })).status).toBe(400);
  });

  it('refuses unknown forms, and leaves the form alone when the AI is off, fails or answers nonsense', async () => {
    expect((await post({ text: 'x', form: { kind: 'nope' } })).status).toBe(400);
    const form = { kind: 'budget', editing: false, current: {} };
    ai.create.mockRejectedValue(new Error('secret note text'));
    expect((await post({ text: 'grocery 400', form })).status).toBe(502);
    ai.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"items":[]}' }] });
    expect((await post({ text: 'grocery 400', form })).status).toBe(502);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret note|grocery/);
    ai.on = false;
    const off = await post({ text: 'grocery 400', form });
    expect(off.ok).toBe(false);
    expect(await read0('budget')).toBeNull();
  });
  const read0 = async (kind: FormKind) => { ai.on = true; return read(kind, 'what a day', { fits: false }); };
});

it('reads how long a loan runs', () => {
  expect(['5 years', '60 months', '5 năm', '36 tháng', '48', '5 bananas', 'soon'].map((x) => m.lib.monthsIn(x))).toEqual(['60', '60', '60', '36', '48', '', '']);
});

describe('a transaction paid with several accounts', () => {
  const halves = [{ account: 'chase checking', amount: '', part: 'half' }, { account: 'ally', amount: '', part: 'half' }];
  it('reads who paid what, and doesn\'t ask for the one account', async () => {
    const f = await read('transaction', 'lunch 20 food half chase checking half ally', { type: 'expense', amount: '20', description: 'lunch', category: 'Food', payments: halves });
    expect(f.payments).toEqual([{ account: 'chk', amount: '' }, { account: 'sav', amount: '' }]);
    expect(f.missing).not.toContain('account');
    expect(f.values.account).toBeUndefined();
  });

  it('one account said as a payment is just the account; income can\'t be split', async () => {
    expect((await read('transaction', 'lunch 20 ally', { type: 'expense', amount: '20', description: 'lunch', payments: [{ account: 'ally', amount: '', part: '' }] })).values.account).toBe('sav');
    const f = await read('transaction', 'salary 20 half chase checking half ally', { type: 'income', amount: '20', payments: halves });
    expect(f.payments).toBeUndefined();
    expect(codes(f)).toContain('onePayment');
  });

  it('works for an expense split with people, adding up the total when it isn\'t said', async () => {
    const f = await read('people_split', 'dinner with Lan and me, food, 20 chase checking 35 ally', { description: 'dinner', category: 'Food', includeMe: 'yes', people: [who('Lan')], payments: [{ account: 'chase checking', amount: '20', part: '' }, { account: 'ally', amount: '35', part: '' }] });
    expect(f.payments).toEqual([{ account: 'chk', amount: '20' }, { account: 'sav', amount: '35' }]);
    expect(f.values.total).toBe('55');
    expect(f.people).toHaveLength(1);
  });
});
