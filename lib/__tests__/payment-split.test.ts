import { describe, expect, it } from 'vitest';
import { buildPaymentTxs, isPaymentSplit, mergePaymentSplits, paymentGroupOf, paymentsOf, resolvePayments, samePayments, spreadPayments } from '@/lib/paymentSplit';
import { detectSubscriptions } from '@/lib/calculations';
import { pastChoiceFor } from '@/lib/pastChoices';
import { findCategoryFixes, findPaidBills } from '@/lib/suggestions';
import type { Bill, Transaction } from '@/types';

const row = (account: string, amount = '') => ({ account, amount });
let n = 0;
const tx = (o: Partial<Transaction>): Transaction => ({ id: `t${n++}`, date: '2026-12-01', description: 'Dinner', amount: 10, type: 'expense', category: 'Food', account: 'cash', ...o });
const pair = (id: string, a: number, b: number, o: Partial<Transaction> = {}) => [tx({ ...o, amount: a, account: 'cash', splitGroupId: id }), tx({ ...o, amount: b, account: 'card', splitGroupId: id })];

describe('resolvePayments', () => {
  it('blank rows share the rest equally, odd cents first', () => {
    expect(resolvePayments(60, [row('cash'), row('card')])).toEqual({ parts: [{ account: 'cash', amount: 30 }, { account: 'card', amount: 30 }], left: 0, issue: null });
    expect(resolvePayments(10, [row('a'), row('b'), row('c')]).parts.map((p) => p.amount)).toEqual([3.34, 3.33, 3.33]);
    expect(resolvePayments(60, [row('cash', '20'), row('card')]).parts[1].amount).toBe(40);
  });

  it('typed amounts must add up to the total, to the cent', () => {
    expect(resolvePayments(0.3, [row('a', '0.1'), row('b', '0.2')]).issue).toBeNull();
    expect(resolvePayments(60, [row('a', '20'), row('b', '30')])).toMatchObject({ issue: 'sum', left: 10 });
    expect(resolvePayments(60, [row('a', '20'), row('b', '40.01')])).toMatchObject({ issue: 'sum', left: -0.01 });
    expect(resolvePayments(60, [row('a', '70'), row('b')])).toMatchObject({ issue: 'sum', left: -10 });
  });

  it('says what is missing', () => {
    expect(resolvePayments(NaN, [row('a'), row('b')]).issue).toBe('total');
    expect(resolvePayments(60, [row('a')]).issue).toBe('account');
    expect(resolvePayments(60, [row('a'), row('')]).issue).toBe('account');
    expect(resolvePayments(60, [row('a'), row('a')]).issue).toBe('same');
    expect(resolvePayments(60, [row('a', '60'), row('b')]).issue).toBe('zero');
    expect(resolvePayments(0.01, [row('a'), row('b')]).issue).toBe('zero');
  });
});

describe('spreadPayments', () => {
  it('uses the accounts up in order and never loses a cent', () => {
    expect(spreadPayments([30, 30], [{ account: 'cash', amount: 30 }, { account: 'card', amount: 30 }])).toEqual([[{ account: 'cash', amount: 30 }], [{ account: 'card', amount: 30 }]]);
    expect(spreadPayments([10.01, 0, 49.99], [{ account: 'cash', amount: 20 }, { account: 'card', amount: 40 }])).toEqual([
      [{ account: 'cash', amount: 10.01 }], [], [{ account: 'cash', amount: 9.99 }, { account: 'card', amount: 40 }],
    ]);
  });
});

describe('split payments in the ledger', () => {
  it('builds one ordinary row per account and reads them back', () => {
    let id = 0;
    const rows = buildPaymentTxs({ date: '2026-12-01', description: 'Dinner', type: 'expense', category: 'Food', tags: ['trip'], createdAt: 'x' }, [{ account: 'cash', amount: 20 }, { account: 'card', amount: 40 }], 'g', () => `n${id++}`);
    expect(rows).toEqual([
      { id: 'n0', date: '2026-12-01', description: 'Dinner', type: 'expense', category: 'Food', tags: ['trip'], createdAt: 'x', amount: 20, account: 'cash', splitGroupId: 'g' },
      { id: 'n1', date: '2026-12-01', description: 'Dinner', type: 'expense', category: 'Food', tags: ['trip'], createdAt: 'x', amount: 40, account: 'card', splitGroupId: 'g' },
    ]);
    expect(isPaymentSplit(rows)).toBe(true);
    expect(paymentGroupOf(rows[1], [...rows, tx({})])).toEqual(rows);
    expect(samePayments(paymentsOf(rows), [{ account: 'card', amount: 40 }, { account: 'cash', amount: 20 }])).toBe(true);
  });

  it('is not fooled by category splits, tab spendings or lone rows', () => {
    expect(isPaymentSplit([tx({ splitGroupId: 'g' }), tx({ splitGroupId: 'g', category: 'Home' })])).toBe(false);
    expect(isPaymentSplit([tx({ splitGroupId: 'g' }), tx({ splitGroupId: 'g', category: 'Home', account: 'card' })])).toBe(false);
    expect(isPaymentSplit(pair('tab:1', 5, 5))).toBe(false);
    expect(paymentGroupOf(tx({}), [])).toBeNull();
  });

  it('merges only split payments, keeping the order and the total', () => {
    const single = tx({ amount: 5 });
    const category = [tx({ splitGroupId: 'c' }), tx({ splitGroupId: 'c', category: 'Home' })];
    const [a, b] = pair('p', 0.1, 0.2);
    expect(mergePaymentSplits([a, single, b, ...category])).toEqual([{ ...a, amount: 0.3, account: '' }, single, ...category]);
    const plain = [single, ...category];
    expect(mergePaymentSplits(plain)).toBe(plain);
  });
});

describe('what the app learns from past purchases', () => {
  const months = ['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'];
  it('sees one subscription charge of the full amount', () => {
    const subs = detectSubscriptions(months.flatMap((date, i) => pair(`s${i}`, 5, 10.99, { date, description: 'Netflix' })), new Date(2026, 11, 10));
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({ monthlyAmount: 15.99 });
  });
  it('knows the usual amount, and no usual account', () => {
    expect(pastChoiceFor('gym', 'expense', months.flatMap((date, i) => pair(`g${i}`, 10, 30, { date, description: 'Gym', category: 'Health' })), ['Health'], ['cash', 'card'])).toEqual({ category: 'Health', account: '', amount: '40' });
  });
  it('matches a bill by the full amount', () => {
    const bill = { id: 'b', name: 'Internet', amount: 60, isActive: true, frequency: 'monthly', nextDue: '2026-12-03' } as Bill;
    expect(findPaidBills([bill], pair('i', 20, 40, { description: 'Internet' }), '2026-12-05')).toHaveLength(1);
  });
  it('counts purchases, not parts, before it suggests a category, and fixes every part', () => {
    const other = pair('o', 1, 2, { description: 'Cafe', category: 'Other' });
    const known = (k: number) => Array.from({ length: k }, (_, i) => pair(`k${i}`, 1, 2, { description: 'Cafe' })).flat();
    expect(findCategoryFixes([...other, ...known(2)], ['Food'])).toEqual([]);
    expect(findCategoryFixes([...other, ...known(3)], ['Food'])[0].ids).toEqual(other.map((x) => x.id));
  });
});
