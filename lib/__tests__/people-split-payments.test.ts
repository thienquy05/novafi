import { describe, expect, it } from 'vitest';
import { PaidBackError, myShareRows, planSplitExpense, planSplitGroupEdit, splitPayments, type SplitGroupEdit, type SplitGroupRequest } from '@/lib/splits';
import { payShares, type PaymentPart } from '@/lib/paymentSplit';
import { applyTransactionToBalances, roundCents } from '@/lib/calculations';
import type { Account, Split, Transaction } from '@/types';

const pay = (cash: number, card: number): PaymentPart[] => [{ account: 'cash', amount: cash }, { account: 'card', amount: card }];
const lan = { contactId: 'c1', name: 'Lan' };
const an = { contactId: 'c2', name: 'An' };

/** What the server does with the requests, on two accounts that start at 0. */
class Book {
  txs: Transaction[] = [];
  splits: Split[] = [];
  accounts = ['cash', 'card', 'chk'].map((id) => ({ id, type: 'checking', balance: 0 }) as Account);
  private move(tx: Transaction, how: 'apply' | 'reverse') { this.accounts = applyTransactionToBalances(this.accounts, tx, how); }
  private put(tx?: Transaction) { if (tx) { this.txs.push(tx); this.move(tx, 'apply'); } }
  private drop(test: (t: Transaction) => boolean) { this.txs.filter(test).forEach((t) => this.move(t, 'reverse')); this.txs = this.txs.filter((t) => !test(t)); }
  private save(s: Split) { this.splits = [...this.splits.filter((x) => x.id !== s.id), s]; }
  run(requests: SplitGroupRequest[]) {
    for (const { method, path, body } of requests) {
      const b = body as Record<string, never>;
      if (path === '/api/transactions') {
        if (method === 'PUT') { this.drop((t) => t.id === (b.original as Transaction).id); this.put(b.updated); }
        else if (method === 'DELETE') this.drop((t) => (b.groupId ? t.splitGroupId === b.groupId : t.id === b.id));
        else if (b.splits) { this.drop((t) => (b.replaceGroupId ? t.splitGroupId === b.replaceGroupId : t.id === b.replaceId)); (b.splits as Transaction[]).forEach((t) => this.put(t)); }
        else this.put(body as Transaction);
      } else if (method === 'PUT') { this.drop((t) => t.id === b.removeTxId); this.put(b.newTx); this.save(b.updated); }
      else if (method === 'DELETE') {
        const s = this.splits.find((x) => x.id === b.id)!;
        this.drop((t) => [s.frontedTxId, ...s.repaymentTxIds].includes(t.id));
        this.splits = this.splits.filter((x) => x.id !== s.id);
      } else { this.put(b.tx); this.save(b.split ?? (body as Split)); }
    }
    return this;
  }
  get balances() { return Object.fromEntries(this.accounts.map((a) => [a.id, roundCents(a.balance)])); }
  owed(contactId: string) { return this.splits.filter((s) => s.contactId === contactId).map((s) => [s.account, s.amount]); }
  get mine() { return myShareRows(this.splits, this.txs).map((t) => [t.account, t.amount]); }
}
const front = (name: string) => `${name}'s share`;
const start = (myShare: number, people: { contactId: string; name: string; amount: number }[], payments: PaymentPart[]) =>
  new Book().run(planSplitExpense({ description: 'Dinner', date: '2026-12-01', category: 'Food', myShare, people, payments, frontedDescription: front }).requests);
const edit = (b: Book, over: Partial<SplitGroupEdit>) => b.run(planSplitGroupEdit({
  originals: b.splits, members: b.splits.map((s) => ({ contactId: s.contactId, name: s.contactName, amount: s.amount })), description: 'Dinner', date: '2026-12-01', category: 'Food', account: b.splits[0].account,
  myShare: roundCents(myShareRows(b.splits, b.txs).reduce((s, t) => s + t.amount, 0)), myRows: myShareRows(b.splits, b.txs), payments: splitPayments(b.splits, myShareRows(b.splits, b.txs)), frontedDescription: front, ...over,
}));
/** Someone paid part of a record back into `chk`. */
const payback = (b: Book, s: Split, amount: number) => b.run([{ method: 'POST', path: '/api/splits', body: {
  split: { ...s, repaidAmount: amount, settled: amount >= s.amount, repaymentTxIds: ['pb'] },
  tx: { id: 'pb', date: '2026-12-02', description: '', amount, type: 'transfer', category: 'Split', account: '', toAccount: 'chk', createdAt: '' },
} }]);

describe('payShares', () => {
  it('gives each person one account when it fits, and the user the rest', () => {
    expect(payShares(30, [30], pay(40, 20))).toEqual({ mine: pay(10, 20), others: [[{ account: 'cash', amount: 30 }]] });
    expect(payShares(30, [30], pay(30, 30)).mine).toHaveLength(1);
  });
  it('uses two accounts for a person only when neither has enough', () => {
    const r = payShares(0, [60], pay(20, 40));
    expect(r.mine).toEqual([]);
    expect(r.others[0]).toEqual([{ account: 'card', amount: 40 }, { account: 'cash', amount: 20 }]);
  });
  it('always adds up, per person and per account', () => {
    for (let n = 0; n < 300; n++) {
      const cents = (k: number) => Math.floor((Math.sin(n * 7 + k) + 1) * 3000) + 1;
      const others = [cents(1), cents(2), cents(3)].map((x) => x / 100);
      const mine = n % 3 ? cents(4) / 100 : 0;
      const total = roundCents(mine + others.reduce((a, b) => a + b, 0));
      const cash = roundCents(total * ((n % 9) + 1) / 10);
      const r = payShares(mine, others, pay(cash, roundCents(total - cash)));
      const sum = (ps: PaymentPart[]) => roundCents(ps.reduce((a, p) => a + p.amount, 0));
      expect(sum(r.mine)).toBe(mine);
      expect(r.others.map(sum)).toEqual(others);
      expect(sum([...r.mine, ...r.others.flat()].filter((p) => p.account === 'cash'))).toBe(cash);
    }
  });
});

describe('an expense split with people, paid with several accounts', () => {
  it('takes from each account exactly what it paid; only the user\'s share is an expense', () => {
    const b = start(40, [{ ...lan, amount: 20 }], pay(30, 30));
    expect(b.balances).toMatchObject({ cash: -30, card: -30 });
    expect(b.owed('c1')).toHaveLength(1);
    const own = b.txs.filter((t) => t.type === 'expense');
    expect(roundCents(own.reduce((s, t) => s + t.amount, 0))).toBe(40);
    expect(new Set(own.map((t) => t.splitGroupId)).size).toBe(1);
  });
  it('one account and note-only work as before', () => {
    expect(start(30, [{ ...lan, amount: 30 }], [{ account: 'cash', amount: 60 }]).balances.cash).toBe(-60);
    const note = start(30, [{ ...lan, amount: 30 }], [{ account: '', amount: 60 }]);
    expect(note.splits[0]).toMatchObject({ account: '', frontedTxId: '' });
    expect(note.txs).toHaveLength(1);
  });
});

describe('editing it', () => {
  it('writes nothing when nothing changed', () => {
    const b = start(40, [{ ...lan, amount: 20 }], pay(30, 30));
    const before = JSON.stringify(b.txs);
    expect(JSON.stringify(edit(b, {}).txs)).toBe(before);
  });
  it('changes the amounts, adds a person and moves between accounts', () => {
    const b = start(40, [{ ...lan, amount: 20 }], pay(30, 30));
    const id = b.splits[0].myShareTxId;
    edit(b, { members: [{ ...lan, amount: 20 }, { ...an, amount: 15 }], payments: pay(50, 25) });
    expect(b.balances).toEqual({ cash: -50, card: -25, chk: 0 });
    expect(b.splits.every((s) => s.myShareTxId === id)).toBe(true);
    expect(roundCents(b.mine.reduce((s, [, x]) => s + Number(x), 0))).toBe(40);
  });
  it('goes back to one account, even the first one, and on to several again', () => {
    const b = start(0, [{ ...lan, amount: 60 }], pay(20, 40));
    expect(b.owed('c1')).toHaveLength(2);
    edit(b, { account: b.splits[0].account, payments: [{ account: b.splits[0].account, amount: 60 }] });
    expect(b.owed('c1')).toHaveLength(1);
    expect(Object.values(b.balances).sort((x, y) => x - y)).toEqual([-60, 0, 0]);
    edit(b, { payments: pay(35, 25) });
    expect(b.balances).toMatchObject({ cash: -35, card: -25 });
  });
  it('drops the user\'s own share', () => {
    const b = start(40, [{ ...lan, amount: 20 }], pay(30, 30));
    edit(b, { myShare: 0, payments: [{ account: 'card', amount: 20 }] });
    expect(b.txs.filter((t) => t.type === 'expense')).toEqual([]);
    expect(b.balances).toMatchObject({ cash: 0, card: -20 });
  });
  it('keeps what was paid back, and what is still owed', () => {
    const b = start(0, [{ ...lan, amount: 60 }], pay(20, 40));
    payback(b, b.splits.find((s) => s.account === 'cash')!, 20);
    edit(b, { payments: [{ account: 'chk', amount: 60 }] });
    expect(b.splits).toHaveLength(1);
    expect(b.splits[0]).toMatchObject({ amount: 60, repaidAmount: 20, settled: false });
    expect(b.balances).toEqual({ cash: 0, card: 0, chk: -40 });
  });
  it('refuses accounts that would leave more paid back on a part than the part is', () => {
    const b = start(0, [{ ...lan, amount: 60 }], pay(20, 40));
    payback(b, b.splits.find((s) => s.account === 'card')!, 40);
    expect(() => edit(b, { payments: pay(50, 10) })).toThrow(PaidBackError);
  });
});
