import { NextResponse } from 'next/server';
import { RowsChangedError, readRawTabs, setCategories, type CategoryUpdate } from '@/lib/sheets';
import { invalidateMany, TX_CACHES } from '@/lib/cache';
import { withSession } from '@/lib/apiRoute';
import { OWNED_CATEGORIES } from '@/lib/ai/links';

// Change the category of many transactions and split records at once, all or nothing.
//
// Body: { transactions?: { id, from, to }[], splits?: { id, from, to }[] }. One atomic
// write that touches only category cells, so balances, shares and paybacks can't move.
//   409 changed    a row was edited or deleted since `from` was read; nothing written
//   503 not_saved  the write failed and a re-read shows nothing changed; safe to retry
//   502 failed     the write failed and its outcome could not be checked
//
// A group tab spending's or split's own cash rows are found by their category, so rows
// may never be moved into or out of those ('Funding', 'Split', …).

const MAX_ITEMS = 2000;

const valid = (u: unknown): u is CategoryUpdate => {
  const x = u as Partial<CategoryUpdate> | null;
  return !!x && typeof x.id === 'string' && !!x.id && typeof x.from === 'string' && typeof x.to === 'string' && !!x.to.trim()
    && !OWNED_CATEGORIES.has(x.from) && !OWNED_CATEGORIES.has(x.to);
};

export const POST = withSession(async ({ accessToken, spreadsheetId, req }) => {
  const body = (await req.json().catch(() => null)) as { transactions?: unknown; splits?: unknown } | null;
  const transactions = Array.isArray(body?.transactions) ? body.transactions : [];
  const splits = Array.isArray(body?.splits) ? body.splits : [];
  const all = [...transactions, ...splits];
  if (!all.length || all.length > MAX_ITEMS || !all.every(valid)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  try {
    await setCategories(accessToken, spreadsheetId, { transactions, splits });
  } catch (err) {
    if (err instanceof RowsChangedError) return NextResponse.json({ error: 'changed' }, { status: 409 });
    console.error('[recategorize]', err);
    // The response may have been lost after Google applied it: look before reporting.
    const saved = await outcome(accessToken, spreadsheetId, transactions, splits).catch(() => 'unknown' as const);
    if (saved !== 'all') {
      invalidateMany(spreadsheetId, [...TX_CACHES, 'splits']);
      return NextResponse.json({ error: saved === 'none' ? 'not_saved' : 'failed' }, { status: saved === 'none' ? 503 : 502 });
    }
  }
  invalidateMany(spreadsheetId, [...TX_CACHES, 'splits']);
  return NextResponse.json({ ok: true, count: transactions.length + splits.length });
});

async function outcome(accessToken: string, spreadsheetId: string, transactions: CategoryUpdate[], splits: CategoryUpdate[]): Promise<'all' | 'none' | 'unknown'> {
  const raw = await readRawTabs(accessToken, spreadsheetId, ['Transactions', 'Splits']);
  const tx = new Map(raw.Transactions.map((r) => [String(r[0]), String(r[5] ?? '')]));
  const sp = new Map(raw.Splits.map((r) => [String(r[0]), String(r[6] ?? '')]));
  const is = (want: 'from' | 'to') => transactions.every((u) => tx.get(u.id) === u[want]) && splits.every((u) => sp.get(u.id) === u[want]);
  return is('to') ? 'all' : is('from') ? 'none' : 'unknown';
}
