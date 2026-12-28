import { expect, it } from 'vitest';
import { planSplitGroupEdit } from '@/lib/splits';
import type { Split } from '@/types';

// A shared bill paid with two accounts: Lan's share came half from each, so it is two records.
const record = (id: string, account: string): Split => ({ id, billId: 'b', billName: 'Rent', contactId: 'c1', contactName: 'Lan', amount: 20, category: 'Housing', account, date: '2026-11-10', settled: false, settledDate: '', repaidAmount: 0, repaymentTxIds: [], frontedTxId: `t-${id}`, settleTxId: '' });
const originals = [record('s1', 'cash'), record('s2', 'card')];
const edit = (over: object) => planSplitGroupEdit({
  originals, members: originals.map(() => ({ contactId: 'c1', name: 'Lan', amount: 25 })), description: 'Rent', date: '2026-11-10', category: 'Housing', account: 'cash', myShare: 0, frontedDescription: (n: string) => n, ...over,
} as Parameters<typeof planSplitGroupEdit>[0]);
const accounts = (rs: ReturnType<typeof edit>) => rs.map((r) => { const b = r.body as { updated: Split; newTx?: { account: string } }; return [b.updated.account, b.newTx?.account]; });

it('each record keeps the account it was paid from', () => {
  expect(accounts(edit({}))).toEqual([['cash', 'cash'], ['card', 'card']]);
});

it('choosing another account moves all of them to it', () => {
  expect(accounts(edit({ account: 'chk' }))).toEqual([['chk', 'chk'], ['chk', 'chk']]);
});
