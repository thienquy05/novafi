import { groupFundingSpends, type FundingSpend } from '@/lib/funding';
import { isOneOffSplit, myShareRows } from '@/lib/splits';
import type { Funding, Loan, Split, Transaction } from '@/types';

// Which record owns a ledger row. A row created by a group tab, a split or a loan is
// only ever changed through that record, so its cached numbers never drift. Used by
// find_transactions (what is editable, and with which action) and by the planners.

export type RowLink =
  | { kind: 'tab_spend'; tab: Funding; spend: FundingSpend }
  | { kind: 'tab_cash'; tab: Funding } // paybacks, contributions, reimbursements
  | { kind: 'split'; split: Split; role: 'mine' | 'fronted' | 'payback' }
  | { kind: 'loan'; loan: Loan };

type Source = { fundings: Funding[]; loans: Loan[]; splits: Split[]; data: { transactions: Transaction[] } };

/** Categories the app itself puts on rows a record owns; ledger reconciliation finds rows by them. */
export const OWNED_CATEGORIES = new Set(['Funding', 'FundingRepay', 'FundingReimburse', 'Loan', 'Split']);

export function buildLinks(env: Source): Map<string, RowLink> {
  const links = new Map<string, RowLink>();
  const add = (id: string | undefined, link: RowLink) => { if (id && !links.has(id)) links.set(id, link); };
  for (const tab of env.fundings) {
    for (const spend of groupFundingSpends(tab.spendTxIds, env.data.transactions)) for (const id of spend.txIds) add(id, { kind: 'tab_spend', tab, spend });
    for (const id of [tab.contributionTxId, ...tab.repayments.map((r) => r.id), ...(tab.contributions ?? []).map((x) => x.id), ...(tab.reimbursements ?? []).map((r) => r.id)]) add(id, { kind: 'tab_cash', tab });
  }
  for (const loan of env.loans) for (const id of [loan.principalTxId, ...loan.repaymentTxIds]) add(id, { kind: 'loan', loan });
  // The user's own share is several rows when several accounts paid it.
  const shareRows = new Map([...new Set(env.splits.map((x) => x.myShareTxId))].filter((id) => !!id).map((id) => [id!, myShareRows([{ myShareTxId: id }], env.data.transactions).map((x) => x.id)]));
  for (const split of env.splits) {
    for (const id of [split.myShareTxId, ...(shareRows.get(split.myShareTxId ?? '') ?? [])]) add(id, { kind: 'split', split, role: 'mine' });
    add(split.frontedTxId, { kind: 'split', split, role: 'fronted' });
    for (const id of [split.settleTxId, ...split.repaymentTxIds]) add(id, { kind: 'split', split, role: 'payback' });
  }
  return links;
}

/** Everyone sharing the same expense (or the same payment of a shared bill) as `s`. */
export function splitGroupOf(splits: Split[], s: Split): Split[] {
  return s.billId ? splits.filter((x) => x.billId === s.billId && x.date === s.date) : [s];
}

/** The user's own expense row of a one-off split group, if they took a share (bill splits have none linked). */
export const myShareIdOf = (group: Split[]) => (group.some(isOneOffSplit) ? group.find((x) => x.myShareTxId)?.myShareTxId : undefined);
