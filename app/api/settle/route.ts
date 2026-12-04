import { NextResponse } from 'next/server';
import { addTransactions, getAccounts, persistChangedAccounts, upsertLoans, upsertSplits } from '@/lib/sheets';
import { invalidateMany, TX_CACHES } from '@/lib/cache';
import { withSession } from '@/lib/apiRoute';
import { applyTransactionToBalances } from '@/lib/calculations';
import type { Account, Loan, Split, Transaction } from '@/types';

// Bulk payback: mark MANY loans / splits (partly) paid in one request.
//
// Recording 15 paybacks through /api/loans + /api/splits is 15 requests of ~8
// Sheets calls each — more than Google's per-minute quota, so some fail halfway
// and leave a cash row without its record (or the reverse). Here the whole batch
// is ONE append for every cash row, ONE balance pass over the accounts and ONE
// in-place write per sheet: about 8 Sheets calls however many items there are.
//
// Body: { loans?: { loan, tx? }[], splits?: { split, tx? }[] } — each `loan` /
// `split` is the record AFTER the payback, `tx` its cash row (absent for
// note-only items with no account). Same shapes as POST /api/loans and
// /api/splits, so the caller builds them exactly as for a single payback.

const MAX_ITEMS = 100;

type Body = { loans?: { loan: Loan; tx?: Transaction }[]; splits?: { split: Split; tx?: Transaction }[] };

export const POST = withSession(async ({ accessToken, spreadsheetId, req }) => {
  const body = (await req.json().catch(() => null)) as Body | null;
  const loans = Array.isArray(body?.loans) ? body.loans : [];
  const splits = Array.isArray(body?.splits) ? body.splits : [];
  const count = loans.length + splits.length;
  if (count === 0 || count > MAX_ITEMS || loans.some((x) => !x?.loan?.id) || splits.some((x) => !x?.split?.id)) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const txs = [...loans, ...splits].map((x) => x.tx).filter((tx): tx is Transaction => !!tx);
  if (txs.length) {
    // Ledger rows first (source of truth), then every balance in one pass.
    await addTransactions(accessToken, spreadsheetId, txs);
    const accounts = await getAccounts(accessToken, spreadsheetId);
    const updated = txs.reduce<Account[]>((acc, tx) => applyTransactionToBalances(acc, tx, 'apply'), accounts);
    await persistChangedAccounts(accessToken, spreadsheetId, accounts, updated);
    invalidateMany(spreadsheetId, TX_CACHES);
  }

  await upsertLoans(accessToken, spreadsheetId, loans.map((x) => x.loan));
  await upsertSplits(accessToken, spreadsheetId, splits.map((x) => x.split));
  invalidateMany(spreadsheetId, ['loans', 'splits']);
  return NextResponse.json({ ok: true, count });
});
