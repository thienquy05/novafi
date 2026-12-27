import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { onlyAmount, recentWords, saysDate } from '@/lib/ai/autoSave';
import { ACTION_END, ACTION_MARK, NOTE_MARK, type ActionCard, type UndoRef } from '@/lib/ai/shared';
import type { FillItem, FillResponse } from '@/lib/smartFill';
import type { Account, Funding, Transaction } from '@/types';

// Saving one clear everyday entry without a Confirm tap, in Quick Add and in Nova chat:
// the real routes against the in-memory Google Sheets mock, with a scripted AI.
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
const ai = vi.hoisted(() => ({ create: null as unknown as ReturnType<typeof vi.fn>, stream: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock('@/lib/ai/claude', async (original) => ({
  ...(await original<typeof import('@/lib/ai/claude')>()),
  getClaude: () => ({ models: { list: () => { throw new Error('offline'); } }, beta: { messages: { create: ai.create, stream: ai.stream } } }),
}));

type Post = { POST: (req: NextRequest) => Promise<Response> };
let m: { sheets: typeof import('@/lib/sheets'); cache: typeof import('@/lib/cache'); fill: Post; chat: Post; execute: Post; undo: Post };
let SID = '';
let book = 0;
const acct = (id: string, name: string, type: Account['type'], balance: number, over: Partial<Account> = {}): Account => ({ id, name, type, institution: '', balance, last4: '', color: '#000', createdAt: '2026-01-01', ...over });
const past = (id: string, description: string, category: string, over: Partial<Transaction> = {}): Transaction => ({ id, date: '2026-12-01', description, amount: 4, type: 'expense', category, account: 'chk', ...over });
const trip: Funding = {
  id: 'ny', description: 'New York', account: 'card', date: '2026-10-01', kind: 'virtual', autoSplit: true, totalContributed: 0, spent: 0, contributionTxId: '', spendTxIds: [], repayments: [], closed: false,
  participants: [{ id: 'me', name: 'Me', contributed: 0, isMe: true }, { id: 'bi', name: 'Bình', contributed: 0, isMe: false }],
};

beforeAll(async () => {
  vi.stubEnv('NOVAFI_MOCK', '1');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T12:00:00Z') });
  const { auth } = await import('@/lib/auth');
  vi.mocked(auth).mockImplementation((async () => ({ accessToken: 'mock', spreadsheetId: SID })) as never);
  const [sheets, cache, fill, chat, execute, undo] = await Promise.all([import('@/lib/sheets'), import('@/lib/cache'), import('@/app/api/ai/fill/route'), import('@/app/api/advisor/route'), import('@/app/api/advisor/execute/route'), import('@/app/api/undo/route')]);
  m = { sheets, cache, fill: fill as unknown as Post, chat: chat as unknown as Post, execute: execute as unknown as Post, undo: undo as unknown as Post };
});

beforeEach(async () => {
  SID = `auto-${++book}`;
  ai.create = vi.fn();
  ai.stream = vi.fn();
  const s = m.sheets;
  await s.deleteAllData('mock', SID);
  for (const a of [acct('chk', 'Chase Checking', 'checking', 1000), acct('sav', 'Ally', 'savings', 900), acct('amex', 'Amex Gold', 'credit', 77, { creditLimit: 500 })]) await s.upsertAccount('mock', SID, a);
  await s.upsertContact('mock', SID, { id: 'c-an', name: 'An', createdAt: '2026-01-01' });
  await s.upsertFunding('mock', SID, trip);
  await s.addTransactions('mock', SID, [past('p1', 'Coffee', 'Food'), past('p2', 'ăn trưa', 'Food'), past('p3', 'Netflix', 'Entertainment'), past('p4', 'Salary', 'Paycheck', { type: 'income' })]);
  m.cache.clearCache();
});

const post = (route: Post, body: unknown) => { m.cache.clearCache(); return route.POST(new NextRequest('http://test/api/x', { method: 'POST', body: JSON.stringify(body) })); };
const rows = async () => { m.cache.clearCache(); return m.sheets.getTransactions('mock', SID); };
const balance = async (id: string) => { m.cache.clearCache(); return (await m.sheets.getAccounts('mock', SID)).find((a) => a.id === id)!.balance; };

const blank = { review: false, kind: 'expense', direction: '', amount: '', description: '', account: '', to_account: '', category: '', date: '', frequency: '', person: '', tab: '', shares: [] };
type Said = Partial<Omit<typeof blank, 'review'>> & { review?: boolean };
async function read(text: string, items: Said[], body: object = { auto: true }): Promise<FillItem[]> {
  ai.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ items: items.map((x) => ({ ...blank, ...x })) }) }] });
  const res = await post(m.fill, { text, ...body });
  expect(res.status).toBe(200);
  return ((await res.json()) as FillResponse).items;
}
const isAuto = async (...args: Parameters<typeof read>) => { const [x] = await read(...args); return x.status === 'card' && !!x.auto; };
const coffee: Said = { amount: '5', description: 'coffee', account: 'chase' };
const savings: Said = { kind: 'transfer', amount: '200', account: 'chase', to_account: 'ally' };
const netflix: Said = { kind: 'subscription', amount: '15.99', description: 'Netflix', frequency: 'monthly' };

describe('Quick Add — one clear entry', () => {
  it('is saved through the normal route and can be undone completely', async () => {
    const [item] = await read('coffee 5 chase', [coffee]);
    if (item.status !== 'card') throw new Error(JSON.stringify(item));
    expect(item.auto).toBe(true);
    expect(await rows()).toHaveLength(4); // reading alone saves nothing
    const res = await post(m.execute, item.card);
    const { undo } = (await res.json()) as { undo: UndoRef };
    expect(res.status).toBe(200);
    expect((await rows()).find((t) => t.description === 'coffee')).toMatchObject({ amount: 5, category: 'Food', account: 'chk', date: '2026-12-15' });
    expect(await balance('chk')).toBe(995);

    expect((await post(m.undo, undo)).status).toBe(200);
    expect(await rows()).toHaveLength(4);
    expect(await balance('chk')).toBe(1000);
    expect((await post(m.undo, undo)).status).toBe(409); // only once
  });

  it.each<[string, Said]>([
    ['ăn trưa 12.50 chase hôm qua', { amount: '12.50', description: 'ăn trưa', account: 'chase', date: '2026-12-14' }],
    ['salary $900 to chase', { kind: 'income', amount: '900', description: 'salary', account: 'chase' }],
    ['taxi 20 chase Entertainment', { amount: '20', description: 'taxi', account: 'chase', category: 'Entertainment' }],
    ['200 from chase to ally', savings],
    ['move 200 to ally from chase', savings],
    ['Netflix 15.99 monthly', netflix],
  ])('saves right away: %s', async (text, said) => { expect(await isAuto(text, [said])).toBe(true); });

  it.each<[string, string, Said]>([
    ['the AI asks for a review', 'coffee 5 chase', { ...coffee, review: true }],
    ['the AI does not say', 'coffee 5 chase', { ...coffee, review: undefined }],
    ['the AI changed the amount', 'coffee 5 chase', { ...coffee, amount: '50' }],
    ['two numbers', '2 coffee 5 chase', coffee],
    ['thousands', 'coffee 5k chase', coffee],
    ['Vietnamese money', 'coffee 5 đồng chase', coffee],
    ['a category only the AI chose', 'taxi 5 chase', { ...coffee, description: 'taxi', category: 'Entertainment' }],
    ['a description the user did not type', 'coffee 5 chase', { ...coffee, description: 'coffee beans' }],
    ['no account said', 'coffee 5', { ...coffee, account: '' }],
    ['a day the AI worked out', 'coffee 5 chase last friday', { ...coffee, date: '2026-12-11' }],
    ['a day still to come', 'coffee 5 chase 2026-12-20', { ...coffee, date: '2026-12-20' }],
    ['a friend is named', 'coffee 5 chase with An', coffee],
    ['a group tab is named', 'coffee 5 chase new york', coffee],
    ['it would overdraw the account', 'coffee 5000 chase', { ...coffee, amount: '5000' }],
    ['it would go over the card limit', 'coffee 450 amex', { ...coffee, amount: '450', account: 'amex' }],
    ['a transfer the wrong way round', '200 to chase from ally', savings],
    ['a cash advance', '200 from amex to ally', { ...savings, account: 'amex' }],
    ['paying a card more than is owed', '200 from chase to amex', { ...savings, to_account: 'amex' }],
    ['a frequency nobody said', 'Netflix 15.99', netflix],
    ['another frequency', 'Netflix 15.99 yearly', netflix],
    ['a loan', 'lent An 5 chase', { ...coffee, kind: 'loan', direction: 'out', person: 'An' }],
    ['a payback', 'An paid 5 chase', { ...coffee, kind: 'payback', direction: 'in', person: 'An' }],
    ['a bill', 'rent 5 monthly chase', { ...coffee, kind: 'bill', description: 'rent', frequency: 'monthly', date: '2026-12-15' }],
  ])('still asks: %s', async (_why, text, said) => { expect(await isAuto(text, [said])).toBe(false); });

  it('still asks for several entries, a photo, or a form the user already typed in', async () => {
    expect((await read('coffee 5 chase', [coffee, coffee])).some((x) => x.status === 'card' && x.auto)).toBe(false);
    const jpeg = { type: 'image/jpeg', data: Buffer.from('ffd8ffe000104a46494600010100000100010000', 'hex').toString('base64') };
    expect(await isAuto('coffee 5 chase', [coffee], { auto: true, photo: jpeg })).toBe(false);
    expect((await read('coffee 5 chase', [coffee], {}))[0].status).toBe('form');
  });

  it('asks when the same entry is already there today', async () => {
    const [first] = await read('coffee 5 chase', [coffee]);
    if (first.status !== 'card') throw new Error('no card');
    expect((await post(m.execute, first.card)).status).toBe(200);
    expect(await isAuto('coffee 5 chase', [coffee])).toBe(false);
  });
});

describe('Nova chat — one clear entry', () => {
  type Use = { name: string; input: Record<string, unknown> };
  /** Each round: the tools Nova calls; the last round only talks. */
  async function chat(messages: { role: string; content: string }[], ...rounds: Use[][]) {
    let n = 0;
    ai.stream.mockImplementation(() => {
      const uses = rounds[n++] ?? [];
      return { aborted: false, abort() {}, async *[Symbol.asyncIterator]() {}, finalMessage: async () => ({ stop_reason: uses.length ? 'tool_use' : 'end_turn', content: uses.map((u, i) => ({ type: 'tool_use', id: `t${n}-${i}`, ...u })) }) };
    });
    const res = await post(m.chat, { messages });
    expect(res.status).toBe(200);
    const text = await res.text();
    return text.split(ACTION_MARK).slice(1).map((x) => JSON.parse(x.split(ACTION_END)[0]) as ActionCard);
  }
  const add = (input: object = {}): Use => ({ name: 'add_transaction', input: { type: 'expense', amount: 5, description: 'coffee', account: 'Chase Checking', category: 'Food', confirm_first: false, ...input } });
  const user = (content: string) => ({ role: 'user', content });
  const nova = (content: string) => ({ role: 'assistant', content });

  it('needs no Confirm; the route itself saves nothing', async () => {
    const [card] = await chat([user('coffee 5 chase')], [add()]);
    expect(card.needsConfirm).toBe(false);
    expect(await rows()).toHaveLength(4);
    expect((await post(m.execute, card)).status).toBe(200);
    expect(await balance('chk')).toBe(995);
  });

  it('counts the answer to a question Nova just asked', async () => {
    expect((await chat([user('coffee 5'), nova('Which account?'), user('chase')], [add()]))[0].needsConfirm).toBe(false);
  });

  it.each<[string, { role: string; content: string }[], Use[]]>([
    ['Nova flags it', [user('coffee 5 chase')], [add({ confirm_first: true })]],
    ['Nova does not say', [user('coffee 5 chase')], [add({ confirm_first: undefined })]],
    ['the account came from an earlier question', [user('how much is in chase'), nova('$1,000.'), user('coffee 5')], [add()]],
    ['the account came from an earlier card', [user('tea 4 chase'), nova(`Which one?\n${NOTE_MARK}[action aaaaaaaaaaaa done] x?`), user('coffee 5')], [add()]],
    ['several at once', [user('coffee 5 chase')], [add(), add({ description: 'Coffee' })]],
    ['a tag nobody typed', [user('coffee 5 chase')], [add({ tags: ['work'] })]],
    ['deleting', [user('delete coffee 4 chase')], [{ name: 'delete_transaction', input: { id: 'p1', confirm_first: false } }]],
    ['editing', [user('coffee 5 chase')], [{ name: 'edit_transaction', input: { id: 'p1', amount: 5, confirm_first: false } }]],
  ])('still asks: %s', async (_why, messages, uses) => {
    const cards = await chat(messages, uses);
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((x) => x.needsConfirm)).toBe(true);
  });

  it('starts a new paragraph for what it says after a lookup, and only then', async () => {
    const says = [['Checking ', 'first.'], [], ["Kyle's payback", ' is here.']];
    let n = 0;
    ai.stream.mockImplementation(() => {
      const text = says[n++];
      const more = n < says.length;
      return {
        aborted: false, abort() {},
        async *[Symbol.asyncIterator]() { for (const x of text) yield { type: 'content_block_delta', delta: { type: 'text_delta', text: x } }; },
        finalMessage: async () => ({ stop_reason: more ? 'tool_use' : 'end_turn', content: more ? [{ type: 'tool_use', id: `t${n}`, name: 'accounts_and_tabs', input: {} }] : [] }),
      };
    });
    expect(await (await post(m.chat, { messages: [user('retry it')] })).text()).toBe("Checking first.\n\nKyle's payback is here.");
  });

  it('saves at most one by itself, also over several rounds', async () => {
    expect((await chat([user('coffee 5 chase')], [add()], [add({ description: 'Coffee' })])).map((x) => x.needsConfirm)).toEqual([false, true]);
  });
});

describe('reading the user\'s own words', () => {
  it.each<[string, number | null]>([
    ['coffee $1,234.50 chase', 1234.5], ['5.', 5], ['coffee', null], ['5 or 6', null], ['1.500', null], ['4,50', null], ['5 triệu', null],
    ['€5', null], ['-5', null], ['3/14', null], ['5usd', null], ['5%', null], ['Chase360 5', null],
  ])('amount in %s', (text, n) => { expect(onlyAmount(text)).toBe(n); });

  it('knows today and yesterday only when it is said or is today', () => {
    const now = new Date(2026, 11, 15, 9);
    expect(saysDate('coffee', '2026-12-15', now)).toBe(true);
    expect(saysDate('coffee', '2026-12-14', now)).toBe(false);
    expect(saysDate('coffee yesterday', '2026-12-14', now)).toBe(true);
  });

  it('joins only answers to a question', () => {
    expect(recentWords([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b?' }, { role: 'user', content: 'c' }])).toBe('a\nc');
    expect(recentWords([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b.' }, { role: 'user', content: 'c' }])).toBe('c');
  });
});
