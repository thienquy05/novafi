import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import type { Loan, Split, Transaction } from '@/types';

// What went wrong on 2026-12-04: many paybacks saved at the same time. Every save
// was "find the row number → delete that row → append a new one", so overlapping
// saves deleted each other's rows, duplicated accounts and dropped balance
// updates. These tests run the REAL sheets layer + routes against the in-memory
// mock and prove the three fixes: in-place upserts, the per-spreadsheet write
// lock, and the one-request bulk payback route.
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));

let sheets: typeof import('@/lib/sheets');
let mock: typeof import('@/lib/devMock');
let lock: typeof import('@/lib/writeLock');
let settle: typeof import('@/app/api/settle/route');
let loansRoute: typeof import('@/app/api/loans/route');
const SID = 'mock-extreme';

beforeAll(async () => {
  vi.stubEnv('NOVAFI_MOCK', '1');
  vi.stubEnv('NODE_ENV', 'test');
  mock = await import('@/lib/devMock');
  sheets = await import('@/lib/sheets');
  lock = await import('@/lib/writeLock');
  settle = await import('@/app/api/settle/route');
  loansRoute = await import('@/app/api/loans/route');
  const { auth } = await import('@/lib/auth');
  mock.resetMockBooks();
  (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ accessToken: 'mock', spreadsheetId: SID, user: {} });
});
// One book for the whole file (the sheets layer remembers which optional tabs it created).
beforeEach(async () => {
  (await import('@/lib/cache')).clearCache();
});

const loan = (id: string, o: Partial<Loan> = {}): Loan =>
  ({ id, direction: 'lent', contactId: 'c', contactName: 'Mom', account: 'chk', category: '', principal: 10, repaidAmount: 0, date: '2026-12-01', note: id, settled: false, settledDate: '', principalTxId: '', repaymentTxIds: [], ...o });
const split = (id: string, o: Partial<Split> = {}): Split =>
  ({ id, billId: 'b', billName: 'Bill', contactId: 'c', contactName: 'Ba', amount: 5, category: 'Bills', account: 'chk', date: '2026-12-01', settled: false, settledDate: '', repaidAmount: 0, repaymentTxIds: [], ...o });
const cashIn = (id: string, amount: number): Transaction =>
  ({ id, date: '2026-12-04', description: 'payback', amount, type: 'transfer', category: 'Loan', account: '', toAccount: 'chk', createdAt: '2026-12-04T00:00:00.000Z' });
const post = (handler: (r: never) => Promise<Response>, body: unknown) =>
  handler(new Request('http://test/api/x', { method: 'POST', body: JSON.stringify(body) }) as never);

describe('in-place upserts', () => {
  it('saving a record again updates its row where it is — no duplicate, no reordering', async () => {
    await sheets.upsertLoans('mock', SID, [loan('a'), loan('b'), loan('c')]);
    const before = (await sheets.getLoans('mock', SID)).map((l) => l.id);
    await sheets.upsertLoan('mock', SID, loan('b', { repaidAmount: 4 }));
    const after = await sheets.getLoans('mock', SID);
    expect(after.map((l) => l.id)).toEqual(before);
    expect(after.find((l) => l.id === 'b')!.repaidAmount).toBe(4);
  });

  it('many overlapping saves of different accounts all land (the old delete+append lost rows here)', async () => {
    const accounts = await sheets.getAccounts('mock', SID);
    await Promise.all(accounts.map((a, i) => sheets.upsertAccount('mock', SID, { ...a, balance: i + 0.5 })));
    const after = await sheets.getAccounts('mock', SID);
    expect(after.map((a) => a.id)).toEqual(accounts.map((a) => a.id));
    expect(after.map((a) => a.balance)).toEqual(accounts.map((_, i) => i + 0.5));
  });

  it('one call writes a mix of existing and new rows', async () => {
    await sheets.upsertSplits('mock', SID, [split('s1')]);
    await sheets.upsertSplits('mock', SID, [split('s1', { repaidAmount: 5, settled: true }), split('s2')]);
    const all = await sheets.getSplits('mock', SID);
    expect(all.filter((s) => s.id === 's1')).toEqual([expect.objectContaining({ settled: true, repaidAmount: 5 })]);
    expect(all.filter((s) => s.id === 's2')).toHaveLength(1);
  });
});

describe('write lock', () => {
  it('runs writes to one spreadsheet strictly one after another, and lets a nested write through', async () => {
    const log: string[] = [];
    const job = (name: string, ms: number) => lock.withWriteLock('k', async () => {
      log.push(`${name}+`);
      await new Promise((r) => setTimeout(r, ms));
      // Re-entrant: the action runner holds the lock and calls a write route that takes it again.
      await lock.withWriteLock('k', async () => { log.push(`${name}.inner`); });
      log.push(`${name}-`);
    });
    await Promise.all([job('a', 20), job('b', 1), job('c', 5)]);
    expect(log).toEqual(['a+', 'a.inner', 'a-', 'b+', 'b.inner', 'b-', 'c+', 'c.inner', 'c-']);
  });

  it('a failed write does not block the next one, and other spreadsheets never wait', async () => {
    await expect(lock.withWriteLock('k', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    let slowDone = false;
    const slow = lock.withWriteLock('k', async () => { await new Promise((r) => setTimeout(r, 20)); slowDone = true; });
    await lock.withWriteLock('other', async () => { expect(slowDone).toBe(false); });
    await slow;
  });

  it('paybacks fired at the same moment each keep their balance change (this used to lose money)', async () => {
    const start = (await sheets.getAccounts('mock', SID)).find((a) => a.id === 'chk')!.balance;
    await sheets.upsertLoans('mock', SID, Array.from({ length: 8 }, (_, i) => loan(`L${i}`)));
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) =>
      post(loansRoute.POST as never, { loan: loan(`L${i}`, { repaidAmount: 10, settled: true, repaymentTxIds: [`tx${i}`] }), tx: cashIn(`tx${i}`, 10) })));
    expect(results.every((r) => r.ok)).toBe(true);
    const accounts = await sheets.getAccounts('mock', SID);
    expect(accounts.find((a) => a.id === 'chk')!.balance).toBe(start + 80);
    expect(new Set(accounts.map((a) => a.id)).size).toBe(accounts.length); // no duplicated account rows
    expect((await sheets.getLoans('mock', SID)).filter((l) => l.id.startsWith('L') && l.settled)).toHaveLength(8);
  });
});

describe('POST /api/settle — bulk payback in one request', () => {
  it('settles many loans and splits, adds each cash row once and moves the balance by the total', async () => {
    await sheets.upsertLoans('mock', SID, [loan('l1'), loan('l2')]);
    await sheets.upsertSplits('mock', SID, [split('s1'), split('s2')]);
    const start = (await sheets.getAccounts('mock', SID)).find((a) => a.id === 'chk')!.balance;
    const txCount = (await sheets.getTransactions('mock', SID)).length;
    const res = await post(settle.POST as never, {
      loans: [{ loan: loan('l1', { repaidAmount: 10, settled: true, repaymentTxIds: ['p1'] }), tx: cashIn('p1', 10) }, { loan: loan('l2', { repaidAmount: 10, settled: true }) }],
      splits: [{ split: split('s1', { repaidAmount: 5, settled: true, repaymentTxIds: ['p2'] }), tx: cashIn('p2', 5) }, { split: split('s2', { repaidAmount: 5, settled: true, repaymentTxIds: ['p3'] }), tx: cashIn('p3', 5) }],
    });
    expect(await res.json()).toEqual({ ok: true, count: 4 });
    expect((await sheets.getAccounts('mock', SID)).find((a) => a.id === 'chk')!.balance).toBe(start + 20);
    const after = await sheets.getTransactions('mock', SID);
    expect(after).toHaveLength(txCount + 3);
    expect(['p1', 'p2', 'p3'].map((id) => after.filter((t) => t.id === id).length)).toEqual([1, 1, 1]);
    expect((await sheets.getLoans('mock', SID)).filter((l) => ['l1', 'l2'].includes(l.id)).every((l) => l.settled)).toBe(true);
    expect((await sheets.getSplits('mock', SID)).filter((s) => ['s1', 's2'].includes(s.id)).every((s) => s.settled)).toBe(true);
  });

  it('rejects an empty or oversized batch without writing', async () => {
    expect((await post(settle.POST as never, {})).status).toBe(400);
    expect((await post(settle.POST as never, { loans: Array.from({ length: 101 }, (_, i) => ({ loan: loan(`x${i}`) })) })).status).toBe(400);
  });
});
