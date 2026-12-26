import { NextResponse } from 'next/server';
import { NOVA_ACTIONS_TAB, RowsChangedError, readRawTabs, writeRawRows } from '@/lib/sheets';
import { invalidateMany } from '@/lib/cache';
import { withSession } from '@/lib/apiRoute';
import { parseHistory, planUndo, tabsForUndo } from '@/lib/ai/history';

// Reverse one saved Nova action (lib/ai/history.ts), all or nothing: the rows go back
// and the action is marked undone in the same atomic write, so it can't run twice.
//   Body: { id, at } — the action id and when it ran.
//   409 changed · 503 not_saved · 502 failed, as in /api/recategorize.

const EVERYTHING = ['transactions', 'accounts', 'dashboard', 'badges', 'funding', 'loans', 'splits', 'bills', 'budgets', 'goals', 'contacts', 'subscriptions', 'paychecks', 'settings', 'categories'];
const UNDONE_COLUMN = 4;

export const POST = withSession(async ({ accessToken, spreadsheetId, req }) => {
  const body = (await req.json().catch(() => null)) as { id?: unknown; at?: unknown } | null;
  if (typeof body?.id !== 'string' || typeof body.at !== 'string') return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const { id, at } = body;

  const readLog = async () => (await readRawTabs(accessToken, spreadsheetId, [NOVA_ACTIONS_TAB]))[NOVA_ACTIONS_TAB];
  const log = await readLog();
  const row = log.findIndex((r) => String(r?.[0]) === id && String(r?.[1]) === at);
  const [action] = row === -1 ? [] : parseHistory([log[row]]);
  if (!action || action.undoneAt) return NextResponse.json({ error: 'changed' }, { status: 409 });

  const plan = planUndo(action, await readRawTabs(accessToken, spreadsheetId, tabsForUndo(action)));
  if ('conflict' in plan) return NextResponse.json({ error: 'changed', reason: plan.conflict }, { status: 409 });

  const undoneAt = new Date().toISOString();
  try {
    await writeRawRows(accessToken, spreadsheetId, {
      ...plan.writes,
      cells: [...plan.writes.cells, { tab: NOVA_ACTIONS_TAB, row, column: UNDONE_COLUMN, values: [undoneAt] }],
    });
  } catch (err) {
    if (err instanceof RowsChangedError) return NextResponse.json({ error: 'changed' }, { status: 409 });
    console.error('[undo]', err);
    // One atomic write, so the "undone" mark tells whether all of it was applied.
    const saved = await readLog().then((rows) => rows.some((r) => String(r?.[UNDONE_COLUMN]) === undoneAt), () => null);
    if (!saved) {
      invalidateMany(spreadsheetId, EVERYTHING);
      return NextResponse.json({ error: saved === false ? 'not_saved' : 'failed' }, { status: saved === false ? 503 : 502 });
    }
  }
  invalidateMany(spreadsheetId, EVERYTHING);
  return NextResponse.json({ ok: true });
});
