import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ADD_PERSON, answerDraft, clearFill, mergeFill, type FillItem, type FillResponse, type QuickForm } from '@/lib/smartFill';
import type { Account, Funding, Loan, Split, Transaction } from '@/types';

// Smart Fill end to end with a mocked AI: /api/ai/fill → confirm → /api/advisor/execute →
// the real write routes and sheets layer, against the in-memory Google Sheets mock.
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
const ai = vi.hoisted(() => ({ on: true, create: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock('@/lib/ai/claude', async (original) => ({
  ...(await original<typeof import('@/lib/ai/claude')>()),
  getClaude: () => (ai.on ? { models: { list: () => { throw new Error('offline'); } }, beta: { messages: { create: ai.create } } } : null),
}));

type M = { sheets: typeof import('@/lib/sheets'); fill: typeof import('@/app/api/ai/fill/route'); execute: typeof import('@/app/api/advisor/execute/route'); cache: typeof import('@/lib/cache'); auth: typeof import('@/lib/auth'); lib: typeof import('@/lib/ai/fill'); funding: typeof import('@/lib/funding') };
let m: M;
let SID = '';
let book = 0;
let log: ReturnType<typeof vi.spyOn>;

const acct = (id: string, name: string, type: Account['type'], balance: number, last4 = ''): Account => ({ id, name, type, institution: 'Secret Bank', balance, last4, color: '#000', createdAt: '2026-01-01' });
const ny: Funding = {
  id: 'ny', description: 'New York', account: 'card', date: '2026-10-01', kind: 'virtual', autoSplit: true, totalContributed: 0, spent: 0, contributionTxId: '', spendTxIds: [], repayments: [], closed: false,
  participants: [{ id: 'me', name: 'Me', contributed: 0, isMe: true }, { id: 'an', name: 'An', contributed: 0, isMe: false }, { id: 'bi', name: 'Bình', contributed: 0, isMe: false }],
};
const loan = (id: string, contactId: string, contactName: string, principal: number, over: Partial<Loan> = {}): Loan => ({ id, direction: 'lent', contactId, contactName, account: 'chk', category: '', principal, repaidAmount: 0, date: '2026-11-01', note: `loan ${id}`, settled: false, settledDate: '', principalTxId: '', repaymentTxIds: [], ...over });
const lanSplit: Split = { id: 'pizza', billId: 'oneoff:p', billName: 'Pizza', contactId: 'c-Lan', contactName: 'Lan', amount: 30, category: 'Food', account: 'chk', date: '2026-12-01', settled: false, settledDate: '', repaidAmount: 0, repaymentTxIds: [] };
const past = (id: string, description: string, category: string): Transaction => ({ id, date: '2026-12-01', description, amount: 4, type: 'expense', category, account: 'chk' });

beforeAll(async () => {
  vi.stubEnv('NOVAFI_MOCK', '1');
  vi.stubEnv('NODE_ENV', 'test');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T12:00:00Z') });
  m = { sheets: await import('@/lib/sheets'), fill: await import('@/app/api/ai/fill/route'), execute: await import('@/app/api/advisor/execute/route'), cache: await import('@/lib/cache'), auth: await import('@/lib/auth'), lib: await import('@/lib/ai/fill'), funding: await import('@/lib/funding') };
});
afterAll(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

beforeEach(async () => {
  SID = `fill-${++book}`; // its own rate limit and book
  ai.on = true;
  ai.create = vi.fn();
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(m.auth.auth).mockResolvedValue({ accessToken: 'mock', spreadsheetId: SID } as never);
  const s = m.sheets;
  await s.deleteAllData('mock', SID);
  for (const a of [acct('chk', 'Chase Checking', 'checking', 1234.56, '9876'), acct('sav', 'Ally', 'savings', 900), acct('card', 'Sapphire Card', 'credit', 77)]) await s.upsertAccount('mock', SID, a);
  for (const n of ['Lan', 'Quý Phạm', 'Anh Tuấn']) await s.upsertContact('mock', SID, { id: `c-${n}`, name: n, createdAt: '2026-01-01' });
  await s.upsertFunding('mock', SID, ny);
  await s.upsertSplit('mock', SID, lanSplit);
  await s.addTransactions('mock', SID, [past('p1', 'Coffee', 'Entertainment'), past('p2', 'coffee', 'Entertainment'), past('p3', 'Coffee beans', 'Grocery')]);
  m.cache.clearCache();
});

const blank = { kind: 'expense', direction: '', amount: '', description: '', account: '', to_account: '', category: '', date: '', frequency: '', person: '', tab: '', shares: [] as { name: string; amount: string }[] };
const reads = (...items: (Partial<typeof blank>)[]) => ai.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ items: items.map((x) => ({ ...blank, ...x })) }) }] });
const call = (body: unknown, cookie = '') => { m.cache.clearCache(); return m.fill.POST(new NextRequest('http://test/api/ai/fill', { method: 'POST', body: JSON.stringify(body), headers: cookie ? { cookie } : {} })); };
async function fill(text: string, ...items: (Partial<typeof blank>)[]): Promise<FillItem[]> {
  reads(...items);
  const res = await call({ text });
  expect(res.status).toBe(200);
  return ((await res.json()) as FillResponse).items;
}
const answer = async (item: FillItem, value: string): Promise<FillItem> => {
  if (item.status !== 'ask') throw new Error(`not asking: ${JSON.stringify(item)}`);
  const res = await call({ drafts: [answerDraft(item.draft, item.ask.field, value)] });
  expect(res.status).toBe(200);
  return ((await res.json()) as FillResponse).items[0];
};
const card = (item: FillItem) => { if (item.status !== 'card') throw new Error(JSON.stringify(item)); return item.card; };
const asked = (item: FillItem) => { if (item.status !== 'ask') throw new Error(JSON.stringify(item)); return item.ask; };
const save = async (item: FillItem) => {
  vi.setSystemTime(Date.now() + 1000); // rows are told apart by when they were saved
  const { tool, input, fp } = card(item);
  m.cache.clearCache();
  const res = await m.execute.POST(new NextRequest('http://test/api/advisor/execute', { method: 'POST', body: JSON.stringify({ tool, input, fp }) }));
  m.cache.clearCache();
  return res.status;
};
const balances = async () => Object.fromEntries((await m.sheets.getAccounts('mock', SID)).map((a) => [a.id, a.balance]));
const book_ = async () => JSON.stringify([await m.sheets.getAccounts('mock', SID), await m.sheets.getTransactions('mock', SID), await m.sheets.getFundings('mock', SID), await m.sheets.getSplits('mock', SID), await m.sheets.getLoans('mock', SID), await m.sheets.getSubscriptions('mock', SID), await m.sheets.getContacts('mock', SID)]);

describe('Smart Fill — the user\'s examples', () => {
  it('"coffee 5 chase" fills the expense form with the category they always use', async () => {
    const [x] = await fill('coffee 5 chase', { amount: '5', description: 'coffee', account: 'chase', category: 'Food' });
    expect(x).toMatchObject({ status: 'form', asks: [], form: { type: 'expense', amount: '5', description: 'coffee', account: 'chk', category: 'Entertainment', date: '' } });
    expect(x.notes).toEqual([{ code: 'match', params: { said: 'chase', found: 'Chase Checking' } }, { code: 'categoryPast', params: { category: 'Entertainment' } }]);
  });

  it('"moved 200 to savings" fills a transfer and asks only for the from account', async () => {
    const [x] = await fill('moved 200 to savings', { kind: 'transfer', amount: '200', to_account: 'savings' });
    if (x.status !== 'form') throw new Error(JSON.stringify(x));
    expect(x.form).toMatchObject({ type: 'transfer', amount: '200', toAccount: 'sav', account: '' });
    expect(x.asks.map((a) => a.field)).toEqual(['account']);
    expect(x.notes).toEqual([{ code: 'match', params: { said: 'savings', found: 'Ally' } }]);
  });

  it('"Lan paid me back 20" asks where the money landed, then lowers what Lan owes', async () => {
    const [x] = await fill('Lan paid me back 20', { kind: 'payback', direction: 'in', amount: '20', person: 'Lan' });
    expect(asked(x)).toMatchObject({ field: 'account', reason: 'missing' });
    const y = await answer(x, 'chk');
    expect(card(y).tool).toBe('record_payback');
    expect(await save(y)).toBe(200);
    expect((await m.sheets.getSplits('mock', SID))[0]).toMatchObject({ repaidAmount: 20, settled: false });
    expect((await balances()).chk).toBe(1254.56);
  });

  it('"Netflix 15.99 monthly" adds the subscription and no charge', async () => {
    const before = await balances();
    const [x] = await fill('Netflix 15.99 monthly', { kind: 'subscription', amount: '15.99', description: 'Netflix', frequency: 'monthly', category: 'Entertainment' });
    expect(await save(x)).toBe(200);
    expect(await m.sheets.getSubscriptions('mock', SID)).toMatchObject([{ merchant: 'Netflix', amount: 15.99, frequency: 'monthly', category: 'Entertainment' }]);
    expect(await m.sheets.getTransactions('mock', SID)).toHaveLength(3);
    expect(await balances()).toEqual(before);
  });

  it('"dinner 120 New York tab, An 50, Bình 40" leaves the user 30 and each friend their part', async () => {
    const [x] = await fill('dinner 120 New York tab, An 50, Bình 40', { kind: 'tab_spend', amount: '120', description: 'dinner', tab: 'New York tab', category: 'Food', shares: [{ name: 'An', amount: '50' }, { name: 'Bình', amount: '40' }] });
    const y = await answer(x, 'card');
    expect(await save(y)).toBe(200);
    const [f] = await m.sheets.getFundings('mock', SID);
    expect(f.participants.map((p) => [p.name, p.contributed])).toEqual([['Me', 30], ['An', 50], ['Bình', 40]]);
    expect(f.participants.filter((p) => !p.isMe).map((p) => m.funding.participantOwed(p, f.repayments))).toEqual([50, 40]);
    expect((await balances()).card).toBe(197);
  });
});

describe('Smart Fill — Vietnamese and several items', () => {
  it('reads Vietnamese words for accounts and people', async () => {
    const [x] = await fill('chuyển 200 từ chase sang tiết kiệm', { kind: 'transfer', amount: '200', account: 'chase', to_account: 'tiết kiệm' });
    expect(x).toMatchObject({ status: 'form', asks: [], form: { account: 'chk', toAccount: 'sav' } });
    const [y] = await fill('quý trả 5 tiền phở', { kind: 'loan', direction: 'out', amount: '5', person: 'quý', account: 'thẻ của tôi' });
    expect(asked(y)).toMatchObject({ field: 'account' }); // "thẻ" isn't in the note, so it is not used
  });

  it('answers in the app language', async () => {
    reads({ kind: 'subscription', amount: '9', description: 'Spotify', category: 'Entertainment' });
    const [x] = ((await (await call({ text: 'Spotify 9' }, 'nf_lang=vi')).json()) as FillResponse).items;
    expect(asked(x).options?.find((o) => o.value === 'monthly')?.label).not.toBe('monthly');
  });

  it('makes one card per item, each saved separately and once', async () => {
    const items = await fill('tea 4 chase and bread 6 chase', { amount: '4', description: 'tea', account: 'chase', category: 'Food' }, { amount: '6', description: 'bread', account: 'chase', category: 'Grocery' });
    expect(items.map((x) => x.status)).toEqual(['card', 'card']);
    expect(await save(items[0])).toBe(200);
    expect((await balances()).chk).toBe(1230.56);
    expect(await save(items[1])).toBe(200);
    expect((await balances()).chk).toBe(1224.56);
    expect((await m.sheets.getTransactions('mock', SID)).filter((x) => ['tea', 'bread'].includes(x.description))).toHaveLength(2);
  });

  it('refuses a card whose tab changed, and matching it again without the AI makes it savable', async () => {
    const spend = (description: string, amount: string) => ({ kind: 'tab_spend', amount, description, tab: 'New York', account: 'chase', category: 'Food' });
    const [a, b, late] = await fill('taxi 30, lunch 60 and tea 40 New York with chase', spend('taxi', '30'), spend('lunch', '60'), spend('tea', '40'));
    expect(await save(a)).toBe(200);
    expect(await save(b)).toBe(200); // another spending on the tab doesn't outdate this one
    expect((await m.sheets.getFundings('mock', SID))[0].participants.map((p) => p.contributed)).toEqual([30, 30, 30]);
    const [tab] = await m.sheets.getFundings('mock', SID);
    await m.sheets.upsertFunding('mock', SID, { ...tab, participants: [...tab.participants, { id: 'new', name: 'Hoa', contributed: 0, isMe: false }] });
    expect(await save(late)).toBe(409); // someone joined: the card's shares are wrong now
    ai.create.mockClear();
    const [again] = ((await (await call({ drafts: [late.draft] })).json()) as FillResponse).items;
    expect(ai.create).not.toHaveBeenCalled();
    expect(await save(again)).toBe(200);
    expect((await m.sheets.getFundings('mock', SID))[0].participants.map((p) => p.contributed)).toEqual([40, 40, 40, 10]);
  });
});

describe('Smart Fill — never guesses', () => {
  it('writes nothing until a card is confirmed', async () => {
    const before = await book_();
    await fill('Netflix 15.99 monthly', { kind: 'subscription', amount: '15.99', description: 'Netflix', frequency: 'monthly', category: 'Entertainment' });
    expect(await book_()).toBe(before);
  });

  it('leaves a missing account, amount and category empty', async () => {
    const [x] = await fill('some thing', { description: 'thing', category: 'Not A Category' });
    if (x.status !== 'form') throw new Error('form');
    expect(x.form).toMatchObject({ amount: '', account: '', category: '' });
    expect(x.asks.map((a) => a.field).sort()).toEqual(['account', 'amount', 'category']);
  });

  it('never takes "Other" from the AI as a category', async () => {
    const [x] = await fill('stuff 5 chase', { amount: '5', description: 'stuff', account: 'chase', category: 'Other' });
    expect(x.status === 'form' && x.form.category).toBe('');
  });

  it('marks a category the AI chose, and trusts one the user wrote', async () => {
    const [a] = await fill('ramen 5 chase', { amount: '5', description: 'ramen', account: 'chase', category: 'Food' });
    expect(a.notes).toContainEqual({ code: 'categoryAi', params: { category: 'Food' } });
    const [b] = await fill('coffee 5 chase grocery', { amount: '5', description: 'coffee', account: 'chase', category: 'Grocery' });
    expect(b.status === 'form' && b.form.category).toBe('Grocery');
  });

  it('drops an account or amount the AI made up', async () => {
    const [x] = await fill('coffee 5', { amount: '50', description: 'coffee', account: 'Sapphire Card' });
    if (x.status !== 'form') throw new Error('form');
    expect(x.form.account).toBe('');
    expect(x.notes).toContainEqual({ code: 'amount' });
  });

  it('uses the words really written when the AI answers with the full name', async () => {
    await m.sheets.upsertAccount('mock', SID, acct('chs', 'Chase Savings', 'savings', 1));
    const [x] = await fill('coffee 5 chase', { amount: '5', description: 'coffee', account: 'Chase Checking' });
    if (x.status !== 'form') throw new Error('form');
    expect(x.form.account).toBe('');
    expect(x.asks[0]).toMatchObject({ field: 'account', reason: 'ambiguous', said: 'Chase', options: [{ value: 'chk' }, { value: 'chs' }] });
  });

  it('asks which person when a name fits two, and who when it fits none', async () => {
    await m.sheets.upsertContact('mock', SID, { id: 'c-A2', name: 'Anh Thư', createdAt: '2026-01-01' });
    const lend = { kind: 'loan', direction: 'out', amount: '20', account: 'chase' };
    const [two] = await fill('lent Anh 20 chase', { ...lend, person: 'Anh' });
    expect(asked(two)).toMatchObject({ field: 'person', reason: 'ambiguous', options: [{ label: 'Anh Tuấn' }, { label: 'Anh Thư' }] });
    const [none] = await fill('lent Khoa 20 chase', { ...lend, person: 'Khoa' });
    expect(asked(none)).toMatchObject({ field: 'person', reason: 'unknown', canAdd: true });
    const added = await answer(none, `${ADD_PERSON}Khoa`);
    expect(await save(added)).toBe(200);
    expect((await m.sheets.getContacts('mock', SID)).map((c) => c.name)).toContain('Khoa');
  });

  it('"An" never lands on Lan', async () => {
    const [x] = await fill('An paid me back 20 chase', { kind: 'payback', direction: 'in', amount: '20', person: 'An', account: 'chase' });
    expect(x.status).not.toBe('card');
  });

  it('shows every open item when someone owes in several places, and splits nothing by itself', async () => {
    await m.sheets.upsertLoan('mock', SID, loan('l1', 'c-Lan', 'Lan', 100));
    const [x] = await fill('Lan paid me back 20 chase', { kind: 'payback', direction: 'in', amount: '20', person: 'Lan', account: 'chase' });
    expect(asked(x)).toMatchObject({ field: 'target', options: [{ value: 'item:l1' }, { value: 'item:pizza' }] });
    expect(await save(await answer(x, 'item:l1'))).toBe(200);
    expect((await m.sheets.getLoans('mock', SID))[0].repaidAmount).toBe(20);
    expect((await m.sheets.getSplits('mock', SID))[0].repaidAmount).toBe(0);
  });

  it('keeps the date of a payback', async () => {
    const [x] = await fill('Lan paid me back 20 chase 2026-12-10', { kind: 'payback', direction: 'in', amount: '20', person: 'Lan', account: 'chase', date: '2026-12-10' });
    expect(await save(x)).toBe(200);
    expect((await m.sheets.getTransactions('mock', SID)).find((t) => t.amount === 20)?.date).toBe('2026-12-10');
  });

  it('refuses shares that are more than the bill', async () => {
    const [x] = await fill('dinner 60 New York An 50 Bình 40 chase', { kind: 'tab_spend', amount: '60', description: 'dinner', tab: 'New York', account: 'chase', category: 'Food', shares: [{ name: 'An', amount: '50' }, { name: 'Bình', amount: '40' }] });
    expect(x).toMatchObject({ status: 'problem', code: 'sharesOver' });
  });

  it('splits a bill without a tab, respecting the user\'s own part', async () => {
    const people = (me: string) => ({ kind: 'split', amount: '90', description: 'dinner', account: 'chase', category: 'Food', shares: [{ name: 'me', amount: me }, { name: 'Lan', amount: '' }, { name: 'quý', amount: '' }] });
    const [x] = await fill('dinner 90 chase, me 40, Lan and quý the rest', people('40'));
    expect(await save(x)).toBe(200);
    const made = (await m.sheets.getSplits('mock', SID)).filter((s) => s.billName === 'dinner');
    expect(made.map((s) => [s.contactName, s.amount])).toEqual([['Lan', 25], ['Quý Phạm', 25]]);
    const [over] = await fill('dinner 90 chase, me 95, Lan and quý', people('95'));
    expect(over).toMatchObject({ status: 'problem', code: 'sharesOver' });
  });
});

describe('Smart Fill — the request and its failures', () => {
  it('sends names only: no balances, account numbers, banks or history', async () => {
    await fill('coffee 5 chase', { amount: '5', description: 'coffee' });
    const sent = JSON.stringify(ai.create.mock.calls[0][0]);
    expect(sent).toContain('Chase Checking');
    for (const secret of ['1234.56', '9876', 'Secret Bank', 'Coffee beans', 'Pizza']) expect(sent).not.toContain(secret);
  });

  it('needs a sign-in', async () => {
    vi.mocked(m.auth.auth).mockResolvedValue(null as never);
    expect((await call({ text: 'x' })).status).toBe(401);
  });

  it('says when there is no API key', async () => {
    ai.on = false;
    const res = await call({ text: 'coffee 5' });
    expect([res.status, (await res.json()).error]).toEqual([503, 'not_configured']);
  });

  it('fails cleanly, without logging the text, when the AI errors or answers nonsense', async () => {
    ai.create.mockRejectedValue(new Error('boom coffee 5'));
    expect((await call({ text: 'coffee 5' })).status).toBe(502);
    for (const text of ['not json coffee', '{}', '{"items":[{"kind":"steal"}]}']) {
      ai.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
      expect((await call({ text: 'coffee 5' })).status).toBe(502);
    }
    ai.create.mockResolvedValue({ stop_reason: 'refusal', content: [] });
    expect((await call({ text: 'coffee 5' })).status).toBe(502);
    expect(JSON.stringify(log.mock.calls.filter((c: unknown[]) => c[0] === '[smart fill]'))).not.toContain('coffee');
  });

  it('stops at the hourly limit', async () => {
    reads({ amount: '5' });
    const { rateLimited } = await import('@/lib/ai/claude');
    while (!rateLimited(SID));
    const res = await call({ text: 'coffee 5' });
    expect([res.status, (await res.json()).error]).toEqual([429, 'rate_limited']);
    expect(ai.create).not.toHaveBeenCalled();
  });

  it('accepts real images only and passes them on', async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64');
    reads({ amount: '12.5', description: 'Cafe', account: 'chase' });
    const ok = await call({ photo: { type: 'image/jpeg', data: jpeg } });
    expect(((await ok.json()) as FillResponse).items[0]).toMatchObject({ status: 'form', form: { amount: '12.5', account: 'chk' }, notes: [{ code: 'photo' }, { code: 'match' }] });
    expect(ai.create.mock.calls[0][0].messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } });
    const bad = [{ type: 'image/png', data: jpeg }, { type: 'application/pdf', data: jpeg }, { type: 'image/jpeg', data: 'not base64!' }, { type: 'image/jpeg', data: 'A'.repeat(3_000_004) }];
    for (const photo of bad) expect((await call({ photo })).status).toBe(400);
  });

  it('rejects empty, oversized or malformed requests', async () => {
    for (const body of [null, {}, { text: '  ' }, { text: 'x'.repeat(1001) }, { drafts: [] }, { drafts: [{ kind: 'nope' }] }, { drafts: 'x' }]) expect((await call(body)).status).toBe(400);
  });

  it('is not a save: no write cookie, and the browser does not queue it as one', async () => {
    reads({ amount: '5' });
    expect((await call({ text: 'x 5' })).cookies.get('nf_wv')).toBeUndefined();
    const { isApiWrite } = await import('@/lib/client/store');
    expect([isApiWrite('POST', '/api/ai/fill'), isApiWrite('POST', '/api/advisor/execute'), isApiWrite('POST', '/api/transactions')]).toEqual([false, true, true]);
  });

  it('says what it cannot do, and when nothing was found', async () => {
    expect((await fill('delete my rent', { kind: 'other' }))[0]).toMatchObject({ status: 'problem', code: 'unsupported' });
    expect(await fill('hello')).toEqual([]);
  });
});

describe('Smart Fill — a bill for one group tab', () => {
  type L = { label?: string; price: string; people?: string[]; everyone?: boolean; tax_rate?: string };
  const none = { is_bill: true, total: '', description: '', account: '', category: '', date: '', final_parts: false, tax_rate: '', tax_amount: '', tax_mentioned: false, tax_included: false, tip_amount: '', tip_percent: '', discount: '', fees: '' };
  const read = async (body: Record<string, unknown>, a: Partial<typeof none>, items: L[] = []) => {
    ai.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ ...none, ...a, items: items.map((x) => ({ label: '', people: [], everyone: false, tax_rate: '', ...x })) }) }] });
    return call({ tab: 'ny', ...body });
  };
  const ok = async (...args: Parameters<typeof read>) => {
    const res = await read(...args);
    expect(res.status).toBe(200);
    return (await res.json()) as import('@/lib/smartFill').BillFillResponse;
  };
  const mine = [{ price: '30', people: ['me'] }, { price: '50', people: ['An'] }, { price: '40', people: ['Binh'] }];

  it('reads the example into 39 / 61 / 50', async () => {
    const { bill } = await ok({ text: 'me 30, An 50, Binh 40, tax 10%, tip 18' }, { tax_rate: '10', tax_mentioned: true, tip_amount: '18' }, mine);
    expect(bill).toMatchObject({ mode: 'items', needsTax: false, bill: { tax: '10', taxUnit: '%', tip: '18', tipUnit: '$' } });
    const { calcBill } = await import('@/lib/billSplit');
    const lines = bill!.bill.lines.map((l, i) => ({ ...l, id: String(i) }));
    const r = calcBill({ ...bill!.bill, lines }, ['me', 'an', 'bi']);
    expect([...r.rows.map((x) => x.total), r.total]).toEqual([39, 61, 50, 150]);
    // …and through the real save route.
    const f = m.funding.planSpendAdd(ny, { amount: r.total, mine: 39, account: 'card', description: 'Dinner', date: '2026-12-15', category: 'Food', otherShares: [61, 50] });
    const { POST } = await import('@/app/api/funding/route');
    expect((await POST(new NextRequest('http://test/api/funding', { method: 'POST', body: JSON.stringify(f) }))).status).toBe(200);
    m.cache.clearCache();
    const [saved] = await m.sheets.getFundings('mock', SID);
    expect(saved.participants.map((p) => p.contributed)).toEqual([39, 61, 50]);
    expect((await balances()).card).toBe(227);
    // Editing only the note keeps every part, and the balance.
    const txs = await m.sheets.getTransactions('mock', SID);
    const [s] = m.funding.groupFundingSpends(saved.spendTxIds, txs);
    const e = m.funding.planSpendEdit(saved, s, { amount: s.amount, mine: s.myShare, account: 'card', description: 'Pho', date: s.date, category: 'Food' }, txs, 'x');
    expect(e.funding.participants).toEqual(saved.participants);
    expect(e.funding.spendShares).toEqual(saved.spendShares);
  });

  it('final parts open as amounts, and whoever is not named keeps the rest', async () => {
    const { bill } = await ok({ text: 'dinner 120, An 50, Bình 40, chase' }, { total: '120', description: 'dinner', account: 'chase', final_parts: true }, mine.slice(1));
    expect(bill).toMatchObject({ mode: 'amounts', amount: '120', amounts: { an: '50', bi: '40' }, account: 'chk' });
    expect(m.funding.fillShares(120, [null, 50, 40]).shares[0]).toBe(30);
  });

  it('asks for a tax that is mentioned without a rate', async () => {
    expect((await ok({ text: 'me 30 An 50 plus tax' }, { tax_mentioned: true }, mine.slice(0, 2))).bill).toMatchObject({ needsTax: true, mode: 'items' });
  });

  it('leaves an item open when a name is unknown, ambiguous or not in the text', async () => {
    const { bill, notes } = await ok({ text: 'Khoa 30, An 50' }, {}, [{ price: '30', people: ['Khoa'] }, { price: '50', people: ['An', 'Bình'] }]);
    expect(bill!.bill.lines.map((l) => l.people)).toEqual([[], []]);
    expect(notes).toContainEqual({ code: 'who', params: { said: 'Khoa' } });
  });

  it('a receipt photo never puts a person on an item by itself', async () => {
    const photo = { type: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64') };
    const { bill, notes } = await ok({ photo, text: 'An had the pho, the rest shared by all' }, { total: '33.5', tax_amount: '3.5', tax_rate: '10' },
      [{ label: 'Pho', price: '15', people: ['An'] }, { label: 'Tea', price: '5', people: ['Bình'] }, { label: 'Rolls', price: '10', everyone: true }]);
    expect(bill!.bill.lines.map((l) => l.people)).toEqual([['an'], [], ['me', 'an', 'bi']]);
    expect(bill).toMatchObject({ amount: '33.5', bill: { tax: '3.5', taxUnit: '$' } });
    expect(notes[0]).toEqual({ code: 'photo' });
  });

  it('sends only this tab\'s people, and no balances', async () => {
    await ok({ text: 'An 5' }, {}, []);
    const sent = JSON.stringify(ai.create.mock.calls[0][0]);
    for (const secret of ['1234.56', '9876', 'Secret Bank', 'Pizza', 'Anh Tuấn']) expect(sent).not.toContain(secret);
  });

  it('refuses other tabs and bad answers', async () => {
    expect((await read({ text: 'x 5', tab: 'nope' }, {})).status).toBe(400);
    expect((await read({ text: 'x 5' }, {}, [{ price: 'five' }])).status).toBe(502);
    expect((await ok({ text: 'hello' }, { is_bill: false })).bill).toBeNull();
    const before = await book_();
    await ok({ text: 'An 5' }, {}, [{ price: '5', people: ['An'] }]);
    expect(await book_()).toBe(before);
  });
});

describe('Smart Fill — one purchase paid with several accounts', () => {
  const pay = (account: string, amount = '', part = '') => ({ account, amount, part });
  const paying = (payments: ReturnType<typeof pay>[], over: Partial<typeof blank> = {}) => ({ amount: '60', description: 'dinner', category: 'Food', ...over, payments });
  const codes = (item: FillItem) => item.notes.map((n) => n.code);
  const form = (item: FillItem) => { if (item.status !== 'form') throw new Error(JSON.stringify(item)); return item; };
  beforeEach(async () => { await m.sheets.upsertAccount('mock', SID, acct('wal', 'Wallet', 'cash', 200)); m.cache.clearCache(); });

  it('"half cash half chase" fills both accounts; blank amounts share the total equally', async () => {
    const [item] = await fill('dinner $60, half cash half chase', paying([pay('cash', '', 'half'), pay('chase', '', 'half')]));
    expect(form(item).form).toMatchObject({ amount: '60', account: '', payments: [{ account: 'wal', amount: '' }, { account: 'chk', amount: '' }] });
    expect(form(item).asks).toEqual([]);
    expect(codes(item)).not.toContain('payments');
  });

  it('works out a percent, a fraction and the rest itself, to the cent', () => {
    const { paymentAmounts } = m.lib;
    expect(paymentAmounts(60, [pay('a', '', '30%'), pay('b', '', 'the rest')])).toEqual({ amounts: ['18', ''], unclear: false });
    expect(paymentAmounts(100, [pay('a', '', 'a third'), pay('b', '', 'two thirds')])).toEqual({ amounts: ['33.33', '66.67'], unclear: false });
    expect(paymentAmounts(0.99, [pay('a', '', '50%'), pay('b', '', '25%'), pay('c', '', '25%')]).amounts.reduce((x, a) => x + Math.round(Number(a) * 100), 0)).toBe(99);
    expect(paymentAmounts(60, [pay('a', '20'), pay('b')])).toEqual({ amounts: ['20', ''], unclear: false });
    expect(paymentAmounts(0, [pay('a', '', 'nửa'), pay('b', '', 'một nửa')])).toEqual({ amounts: ['', ''], unclear: false });
  });

  it('says so when the text doesn\'t tell how much each one paid', async () => {
    expect(m.lib.paymentAmounts(60, [pay('a'), pay('b')]).unclear).toBe(true);
    expect(m.lib.paymentAmounts(60, [pay('a', '', 'most'), pay('b')]).unclear).toBe(true);
    expect(m.lib.paymentAmounts(0, [pay('a', '', '30%'), pay('b')]).unclear).toBe(true);
    const [item] = await fill('dinner 60 cash and chase', paying([pay('cash'), pay('chase')]));
    expect(codes(item)).toContain('payments');
    const [made] = await fill('dinner 60 cash and chase', paying([pay('cash', '', 'half'), pay('chase', '', 'half')])); // "half" isn't in the text
    expect(codes(made)).toContain('payments');
  });

  it('adds the parts up when no total is given', async () => {
    const [item] = await fill('dinner 20 cash 35 chase', paying([pay('cash', '20'), pay('chase', '35')], { amount: '' }));
    expect(form(item).form).toMatchObject({ amount: '55', payments: [{ account: 'wal', amount: '20' }, { account: 'chk', amount: '35' }] });
    expect(codes(item)).not.toContain('amount');
  });

  it('is never saved by itself', async () => {
    reads({ ...paying([pay('cash', '', 'half'), pay('chase checking', '', 'half')]), review: false } as never);
    const res = await call({ text: 'dinner 60 food half cash half chase checking', auto: true });
    expect(((await res.json()) as FillResponse).items[0].status).toBe('form');
  });

  it('keeps an unclear account open, and one account can\'t be used twice', async () => {
    const [item] = await fill('dinner 60 half cash half amex', paying([pay('cash', '', 'half'), pay('amex', '', 'half')]));
    expect(form(item).form.payments).toEqual([{ account: 'wal', amount: '' }, { account: '', amount: '' }]);
    expect(form(item).asks).toMatchObject([{ field: 'payment.1', reason: 'unknown', said: 'amex' }]);
    const [twice] = await fill('dinner 60 half cash half wallet', paying([pay('cash', '', 'half'), pay('wallet', '', 'half')]));
    expect(form(twice).asks).toMatchObject([{ field: 'payment.1', reason: 'same' }]);
  });

  it('on a card: asks which account, then saves one grouped purchase and moves both balances', async () => {
    const [first] = await fill('dinner 60 half cash half amex, gas 5 chase', paying([pay('cash', '', 'half'), pay('amex', '', 'half')]), { amount: '5', description: 'gas', account: 'chase', category: 'Food' });
    expect(asked(first)).toMatchObject({ field: 'payment.1', said: 'amex' });
    const ready = await answer(first, 'card');
    expect(card(ready).lines[0]).toContain('Wallet $30.00 + Sapphire Card $30.00');
    await save(ready);
    const rows = (await m.sheets.getTransactions('mock', SID)).filter((x) => x.description === 'dinner');
    expect(rows.map((x) => [x.account, x.amount])).toEqual([['wal', 30], ['card', 30]]);
    expect(rows[0].splitGroupId && rows[0].splitGroupId === rows[1].splitGroupId).toBeTruthy();
    const balance = Object.fromEntries((await m.sheets.getAccounts('mock', SID)).map((a) => [a.id, a.balance]));
    expect(balance).toMatchObject({ wal: 170, card: 107 });
  });

  it('parts that don\'t add up are explained, not changed', async () => {
    const [item] = await fill('dinner 60, 20 cash 20 chase, gas 5 chase', paying([pay('cash', '20'), pay('chase', '20')]), { amount: '5', description: 'gas', account: 'chase', category: 'Food' });
    expect(item).toMatchObject({ status: 'problem', code: 'paymentsSum', params: { sum: '$40.00', amount: '$60.00' } });
  });

  it('works for a group tab spending; elsewhere only one account can pay, and it says so', async () => {
    const [item] = await fill('new york boat 60 half cash half chase', paying([pay('cash', '', 'half'), pay('chase', '', 'half')], { kind: 'tab_spend', tab: 'new york', description: 'boat' }));
    await save(item);
    const [tab] = await m.sheets.getFundings('mock', SID);
    const [s] = m.funding.groupFundingSpends(tab.spendTxIds, await m.sheets.getTransactions('mock', SID));
    expect(m.funding.spendPayments(s)).toEqual([{ account: 'wal', amount: 30 }, { account: 'chk', amount: 30 }]);
    const [netflix] = await fill('netflix 15 monthly half cash half chase', paying([pay('cash', '', 'half'), pay('chase', '', 'half')], { kind: 'subscription', description: 'netflix', frequency: 'monthly', category: 'Entertainment' }));
    expect(codes(netflix)).toContain('onePayment');
  });

  it('works for an expense split with people', async () => {
    const [item] = await fill('dinner 60 with Lan half cash half chase', paying([pay('cash', '', 'half'), pay('chase', '', 'half')], { kind: 'split', shares: [{ name: 'Lan', amount: '' }] } as never));
    expect(codes(item)).not.toContain('onePayment');
    expect(card(item).lines.join('\n')).toContain('Wallet $30.00 + Chase');
    await save(item);
    const balance = Object.fromEntries((await m.sheets.getAccounts('mock', SID)).map((a) => [a.id, a.balance]));
    expect(balance.wal).toBe(170);
    expect((await m.sheets.getSplits('mock', SID)).filter((s) => s.billName === 'dinner').map((s) => s.amount)).toEqual([30]);
  });

  it('a bill in a group tab\'s form', async () => {
    const said = { is_bill: true, total: '60', description: 'boat', account: '', category: 'Food', date: '', final_parts: false, tax_rate: '', tax_amount: '', tax_mentioned: false, tax_included: false, tip_amount: '', tip_percent: '', discount: '', fees: '', items: [], payments: [pay('cash', '20'), pay('amex', '', 'rest')] };
    ai.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(said) }] });
    const { bill, notes } = await (await call({ tab: 'ny', text: 'boat 60, 20 cash and the rest amex' })).json();
    expect(bill).toMatchObject({ amount: '60', account: '', payments: [{ account: 'wal', amount: '20' }, { account: '', amount: '' }] });
    expect(notes).toContainEqual({ code: 'account', params: { said: 'amex' } });
  });
});

describe('Smart Fill — small checks', () => {
  it('cleans amounts and dates', () => {
    expect(['$1,234.50', '5', 5, '0', '-5', '1e9', '99999999999', 'five', '1.239'].map((x) => m.lib.cleanAmount(x))).toEqual(['1234.5', '5', '5', '', '', '', '', '', '1.24']);
    expect(['2026-12-01', '2026-02-30', '26-1-1', ''].map(m.lib.cleanDate)).toEqual(['2026-12-01', '', '', '']);
  });

  it('merges a reading into the form without losing typed values or keeping old readings', () => {
    const form: QuickForm = { type: 'expense', amount: '7', description: 'typed', category: 'Food', account: '', toAccount: '', date: '2026-12-15' };
    const first = mergeFill(form, { type: 'expense', amount: '5', description: '', category: '', account: 'chk', toAccount: '', date: '2026-12-01' }, new Set(), '2026-12-15');
    expect(first.form).toMatchObject({ amount: '5', description: 'typed', category: 'Food', account: 'chk', date: '2026-12-01' });
    expect(clearFill(first.form, first.filled, '2026-12-15')).toMatchObject({ amount: '', description: 'typed', account: '', date: '2026-12-15' });
    const second = mergeFill(first.form, { type: 'expense', amount: '10', description: 'lunch', category: '', account: '', toAccount: '', date: '' }, first.filled, '2026-12-15');
    expect(second.form).toMatchObject({ amount: '10', description: 'lunch', category: 'Food', account: '', date: '2026-12-15' });
    expect(mergeFill(form, { type: 'income', amount: '1', description: '', category: '', account: '', toAccount: '', date: '' }, new Set(), '2026-12-15').form.category).toBe('');
  });
});
