import { describe, expect, it } from 'vitest';
import {
  groupFundingSpends, markReimbursed, needsReimbursement, owedBackParts, owedBackTotal, planSpendAdd, planSpendEdit, planSpendRemoval,
  repointRealPoolAccount, resplitOpenTab, spendReimbursements, undoReimbursement, type SpendInput,
} from '@/lib/funding';
import type { Funding, Transaction } from '@/types';

// A group tab spending paid with several accounts.
const base = { date: '2026-12-01', repayments: [], spent: 0, spendTxIds: [], closed: false, totalContributed: 0 };
const vault = { ...base, id: 'v', description: 'Trip', kind: 'real', account: 'pool', poolAccountId: 'pool', participants: [] } as unknown as Funding;
const tab = {
  ...base, id: 't', description: 'House', kind: 'virtual', account: '', autoSplit: true,
  participants: [{ id: 'me', name: 'Me', contributed: 0, isMe: true }, { id: 'a', name: 'An', contributed: 0 }, { id: 'b', name: 'Bo', contributed: 0 }],
} as unknown as Funding;
const spend = (o: Partial<SpendInput> = {}): SpendInput => ({
  amount: 60, mine: 20, account: 'cash', payments: [{ account: 'cash', amount: 30 }, { account: 'card', amount: 30 }], description: 'Dinner', date: '2026-12-02', category: 'Food', ...o,
});
const paid = (rows: Transaction[], account: string) => rows.filter((x) => x.account === account).reduce((s, x) => s + x.amount, 0);
const one = (f: Funding, rows: Transaction[]) => { const all = groupFundingSpends(f.spendTxIds, rows); expect(all).toHaveLength(1); return all[0]; };

describe('a tab spending paid with several accounts', () => {
  it('charges each account its part, and reads back as one spending', () => {
    const { funding, addTxs } = planSpendAdd(tab, spend());
    expect(addTxs.map((x) => [x.type, x.account, x.amount])).toEqual([['expense', 'cash', 20], ['transfer', 'cash', 10], ['transfer', 'card', 30]]);
    expect(new Set(addTxs.map((x) => x.splitGroupId)).size).toBe(1);
    expect(addTxs[0].splitGroupId).toMatch(/^tab:/);
    expect(one(funding, addTxs)).toMatchObject({ amount: 60, myShare: 20, chargedAccount: 'cash', payments: [{ account: 'cash', amount: 30 }, { account: 'card', amount: 30 }] });
    expect(funding.participants.map((p) => p.contributed)).toEqual([20, 20, 20]);
  });

  it('leaves a spending paid with one account exactly as it was', () => {
    const { funding, addTxs } = planSpendAdd(tab, spend({ payments: undefined }));
    expect(addTxs.map((x) => [x.type, x.account, x.amount, x.splitGroupId])).toEqual([['expense', 'cash', 20, undefined], ['transfer', 'cash', 40, undefined]]);
    expect(one(funding, addTxs)).not.toHaveProperty('payments');
  });

  it('edits between one and several accounts, keeping its place and the shares', () => {
    const start = planSpendAdd(tab, spend({ payments: undefined }));
    const several = planSpendEdit(start.funding, one(start.funding, start.addTxs), spend(), start.addTxs, 'x');
    expect(several.removeTxIds).toEqual(start.addTxs.map((x) => x.id));
    expect(new Set(several.addTxs.map((x) => x.id)).size).toBe(3);
    expect(several.addTxs[0].createdAt).toBe(start.addTxs[0].createdAt);
    const s = one(several.funding, several.addTxs);
    expect(s.payments).toHaveLength(2);
    const back = planSpendEdit(several.funding, s, spend({ payments: undefined, account: 'card' }), several.addTxs, 'x');
    expect(back.addTxs.map((x) => [x.account, x.amount, x.splitGroupId])).toEqual([['card', 20, undefined], ['card', 40, undefined]]);
    expect(back.funding.participants).toEqual(start.funding.participants);
    expect(planSpendRemoval(back.funding, one(back.funding, back.addTxs)).funding).toMatchObject({ spent: 0, spendTxIds: [], totalContributed: 0 });
  });

  it('re-splits over a new group without moving money between the accounts', () => {
    const { funding, addTxs } = planSpendAdd(tab, spend());
    const res = resplitOpenTab(funding, funding.participants, [45, 10, 5], addTxs);
    expect([paid(res.addTxs, 'cash'), paid(res.addTxs, 'card')]).toEqual([30, 30]);
    expect(one(res.funding, res.addTxs)).toMatchObject({ amount: 60, myShare: 45 });
  });
});

describe('a group vault pays back each account', () => {
  const { funding: f, addTxs } = planSpendAdd(vault, spend({ mine: 60, amount: 60 }));
  const s = one(f, addTxs);
  const opts = (moveMoney: boolean) => ({ moveMoney, date: '2026-12-05', describe: () => 'back' });

  it('owes only the parts that did not come from the vault itself', () => {
    expect(owedBackTotal(f, [s])).toBe(60);
    const half = planSpendAdd(vault, spend({ payments: [{ account: 'pool', amount: 45 }, { account: 'card', amount: 15 }], account: 'pool' }));
    const h = one(half.funding, half.addTxs);
    expect(owedBackParts(half.funding, h)).toEqual([{ account: 'card', amount: 15 }]);
    const done = markReimbursed(half.funding, [h], opts(true));
    expect(done.addTxs.map((x) => [x.account, x.toAccount, x.amount])).toEqual([['pool', 'card', 15]]);
    expect(needsReimbursement(done.funding, h)).toBe(false);
  });

  it('marks, undoes and deletes both paybacks together', () => {
    const done = markReimbursed(f, [s], opts(true));
    expect(done.marked.map((x) => [x.chargedAccount, x.amount])).toEqual([['cash', 30], ['card', 30]]);
    expect(owedBackTotal(done.funding, [s])).toBe(0);
    expect(markReimbursed(done.funding, [s], opts(true)).marked).toEqual([]);
    const undone = undoReimbursement(done.funding, ...spendReimbursements(done.funding, s.key));
    expect(undone.removeTxIds).toEqual(done.addTxs.map((x) => x.id));
    expect(owedBackTotal(undone.funding, [s])).toBe(60);
    const gone = planSpendRemoval(done.funding, s);
    expect(gone.removeTxIds).toEqual([...s.txIds, ...done.addTxs.map((x) => x.id)]);
    expect(gone.funding.reimbursements).toEqual([]);
  });

  it('keeps a paid-back spending paid back for its new amounts', () => {
    const done = markReimbursed(f, [s], opts(true));
    const edit = planSpendEdit(done.funding, s, spend({ mine: 60, amount: 80, payments: [{ account: 'cash', amount: 30 }, { account: 'card', amount: 50 }] }), addTxs, 'back');
    expect(edit.addTxs.filter((x) => x.account === 'pool').map((x) => [x.toAccount, x.amount])).toEqual([['cash', 30], ['card', 50]]);
    expect(edit.removeTxIds).toEqual(expect.arrayContaining(done.addTxs.map((x) => x.id)));
    const single = planSpendEdit(done.funding, s, spend({ mine: 60, payments: undefined, account: 'card' }), addTxs, 'back');
    expect(single.funding.reimbursements!.map((r) => [r.account, r.amount])).toEqual([['card', 60]]);
    // Only the text changed: the same accounts and amounts.
    expect(planSpendEdit(done.funding, s, spend({ mine: 60 }), addTxs, 'back').funding.reimbursements).toEqual(done.funding.reimbursements);
  });

  it('does not mark an account that was still owed when the spending is edited', () => {
    const done = markReimbursed(f, [s], opts(true)).funding;
    const partly = { ...done, reimbursements: done.reimbursements!.filter((r) => r.account === 'cash') };
    expect(owedBackTotal(partly, [s])).toBe(30);
    const edit = planSpendEdit(partly, s, spend({ mine: 60, amount: 80, payments: [{ account: 'cash', amount: 40 }, { account: 'card', amount: 40 }] }), addTxs, 'back');
    expect(owedBackTotal(edit.funding, groupFundingSpends(edit.funding.spendTxIds, edit.addTxs))).toBe(40);
  });

  it('moves only the vault part when the vault changes account', () => {
    const { funding, addTxs: rows } = planSpendAdd(vault, spend({ payments: [{ account: 'pool', amount: 45 }, { account: 'card', amount: 15 }] }));
    const moved = repointRealPoolAccount(funding, 'new', rows)!;
    const after = [...rows.filter((x) => !moved.removeTxIds.includes(x.id)), ...moved.addTxs];
    expect([paid(after, 'pool'), paid(after, 'new'), paid(after, 'card')]).toEqual([0, 45, 15]);
    expect(owedBackTotal(moved.funding, [one(moved.funding, after)])).toBe(15);
  });
});
