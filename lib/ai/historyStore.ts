import { NOVA_ACTIONS_TAB, appendNovaAction, readRawTabs } from '@/lib/sheets';
import { HISTORY_KEEP, diffTabs, parseHistory, pickAction, tabsForUndo, toHistoryRow, type NovaAction, type RawTabs, type UndoSource } from '@/lib/ai/history';
import type { ActionPath, ActionRequest } from '@/lib/ai/actionCore';

const CASH = ['Transactions', 'Accounts'];
/** Every tab a write route may change (lib/sheets.ts tab names). */
const TOUCHED: Record<Exclude<ActionPath, '/api/undo'>, string[]> = {
  '/api/transactions': [...CASH, 'Funding', 'Loans', 'Splits'],
  '/api/funding': [...CASH, 'Funding'],
  '/api/loans': [...CASH, 'Loans'],
  '/api/splits': [...CASH, 'Splits'],
  '/api/settle': [...CASH, 'Loans', 'Splits'],
  '/api/recategorize': ['Transactions', 'Splits'],
  '/api/paychecks': [...CASH, 'Paychecks'],
  '/api/bills': ['Bills'],
  '/api/budgets': ['Budgets'],
  '/api/goals': ['Goals'],
  '/api/accounts': ['Accounts'],
  '/api/contacts': ['Contacts'],
  '/api/subscriptions': ['Subscriptions'],
  '/api/categories': ['Settings'],
};

/** The tabs an action may change, as they are now. */
export function snapshotFor(accessToken: string, spreadsheetId: string, requests: ActionRequest[]): Promise<RawTabs> {
  const tabs = [...new Set(requests.flatMap((r) => (r.path === '/api/undo' ? [] : TOUCHED[r.path])))];
  return readRawTabs(accessToken, spreadsheetId, tabs);
}

/** Keep what an action changed, so it can be undone. Returns when (its id with this undoes it), or null when it wasn't kept. */
export async function saveHistory(accessToken: string, spreadsheetId: string, before: RawTabs, action: Pick<NovaAction, 'id' | 'tool' | 'title'>): Promise<string | null> {
  const changes = diffTabs(before, await readRawTabs(accessToken, spreadsheetId, Object.keys(before)));
  if (!changes?.length) return null;
  const at = new Date().toISOString();
  const row = toHistoryRow({ ...action, at, changes });
  if (!row) return null;
  await appendNovaAction(accessToken, spreadsheetId, row, HISTORY_KEEP);
  return at;
}

export async function loadActions(accessToken: string, spreadsheetId: string): Promise<NovaAction[]> {
  return parseHistory((await readRawTabs(accessToken, spreadsheetId, [NOVA_ACTIONS_TAB]))[NOVA_ACTIONS_TAB]);
}

/** Everything undo_action needs to plan: the saved actions, and the current rows the chosen one touched. */
export async function loadUndoSource(accessToken: string, spreadsheetId: string, actionId: string): Promise<UndoSource> {
  const actions = await loadActions(accessToken, spreadsheetId);
  const action = pickAction(actions, actionId);
  return { actions, raw: 'error' in action ? {} : await readRawTabs(accessToken, spreadsheetId, tabsForUndo(action)) };
}
