import { roundCents } from '@/lib/calculations';
import type { RawWrites } from '@/lib/sheets';

// Undo for Nova's actions. Each saved action keeps the raw sheet rows it changed,
// before and after; undo writes the "before" cells back in one atomic write. Pure
// logic only — reading and writing the sheet is in lib/ai/historyStore.ts.
//
// Undo never guesses: a row that is no longer exactly what the action left (edited
// or deleted since) stops the whole undo. Two exceptions, both safe:
//   • account balances move with every later transaction, so the action's own change
//     is taken back out of the current balance;
//   • an edit of labels only (category, description, tags) checks and restores just
//     those cells, so a later unrelated edit of the same row doesn't block it.

export type Cell = string | number | boolean;
export type RawTabs = Record<string, Cell[][]>;
/** b only = the row was deleted, a only = created, both = changed; c = changed cells [column, before, after]. */
export type RowChange = { t: string; id: string; b?: Cell[]; a?: Cell[]; c?: [number, Cell, Cell][] };
export type NovaAction = { id: string; at: string; tool: string; title: string; undoneAt: string; changes: RowChange[] };
export type UndoSource = { actions: NovaAction[]; raw: RawTabs };

export const HISTORY_KEEP = 30;
const CELL_CHARS = 45_000; // Sheets allows 50,000 characters per cell
const MAX_CHUNKS = 10;

const same = (x: Cell | undefined, y: Cell | undefined) => String(x ?? '') === String(y ?? '');
const width = (...rows: Cell[][]) => Math.max(...rows.map((r) => r.length));
const sameRow = (x: Cell[], y: Cell[]) => Array.from({ length: width(x, y) }).every((_, i) => same(x[i], y[i]));

const BALANCE = 4; // Accounts column E
/** Columns that are only labels: changing them moves no money and breaks no link. */
const LABELS: Record<string, number[]> = { Transactions: [2, 5, 10], Splits: [2, 6] };

/** What changed between two reads of the same tabs; null when it can't be told apart safely (duplicate ids). */
export function diffTabs(before: RawTabs, after: RawTabs): RowChange[] | null {
  const out: RowChange[] = [];
  for (const t of Object.keys(after)) {
    const was = byId(before[t] ?? []);
    const is = byId(after[t] ?? []);
    if (!was || !is) return null;
    for (const [id, b] of was) {
      const a = is.get(id);
      if (!a) { out.push({ t, id, b }); continue; }
      const cols = Array.from({ length: width(a, b) }, (_, i) => i).filter((i) => !same(a[i], b[i]));
      if (!cols.length) continue;
      if (t === 'Accounts' || cols.every((i) => LABELS[t]?.includes(i))) out.push({ t, id, c: cols.map((i) => [i, b[i] ?? '', a[i] ?? '']) });
      else out.push({ t, id, b, a });
    }
    for (const [id, a] of is) {
      if (was.has(id)) continue;
      // Settings rows sit at fixed positions, so a key written for the first time is emptied on undo, never removed.
      if (t !== 'Settings') out.push({ t, id, a });
      else if (/^custom_.*categories$/.test(id) && a[1]) out.push({ t, id, b: [id, ''], a });
    }
  }
  return out;
}

function byId(rows: Cell[][]): Map<string, Cell[]> | null {
  const m = new Map<string, Cell[]>();
  for (const r of rows) {
    const id = String(r?.[0] ?? '');
    if (!id) continue;
    if (m.has(id)) return null;
    m.set(id, r);
  }
  return m;
}

/** One history row; null when the change is too big to keep. */
export function toHistoryRow(a: Omit<NovaAction, 'undoneAt'>): string[] | null {
  const json = JSON.stringify(a.changes);
  if (json.length > CELL_CHARS * MAX_CHUNKS) return null;
  const chunks = Array.from({ length: Math.ceil(json.length / CELL_CHARS) }, (_, i) => json.slice(i * CELL_CHARS, (i + 1) * CELL_CHARS));
  return [a.id, a.at, a.tool, a.title, '', ...chunks];
}

export function parseHistory(rows: Cell[][]): NovaAction[] {
  return rows.flatMap((r) => {
    try {
      const changes = JSON.parse(r.slice(5).map(String).join('')) as RowChange[];
      return r[0] && Array.isArray(changes) ? [{ id: String(r[0]), at: String(r[1] ?? ''), tool: String(r[2] ?? ''), title: String(r[3] ?? ''), undoneAt: String(r[4] ?? ''), changes }] : [];
    } catch {
      return []; // edited by hand in the sheet: can't be undone, must not break the rest
    }
  });
}

/** The action to undo: the given id (its latest run), or the latest one still in effect. */
export function pickAction(actions: NovaAction[], id: string): NovaAction | { error: string } {
  const open = actions.filter((a) => !a.undoneAt);
  const hit = (id ? open.filter((a) => a.id === id) : open).at(-1);
  if (hit) return hit;
  if (id && actions.some((a) => a.id === id)) return { error: 'that action was already undone' };
  return { error: id ? `no saved action with id ${id}; see recent_actions (only the last ${HISTORY_KEEP} are kept)` : 'there is nothing to undo: no saved Nova action is still in effect' };
}

/** Tabs that may point at a record, checked before undoing its creation. */
const USED_BY: Record<string, string[]> = {
  Accounts: ['Transactions', 'Accounts', 'Bills', 'Goals', 'Subscriptions', 'Funding', 'Loans', 'Splits', 'Paychecks'],
  Contacts: ['Loans', 'Splits', 'Bills'],
  Settings: ['Transactions', 'Bills', 'Budgets', 'Subscriptions', 'Splits', 'Funding'],
};

/** Every tab planUndo has to see. */
export function tabsForUndo(a: NovaAction): string[] {
  const tabs = new Set(a.changes.map((x) => x.t));
  for (const x of a.changes) if (!x.b && USED_BY[x.t]) for (const t of USED_BY[x.t]) tabs.add(t);
  if (tabs.has('Settings')) for (const t of USED_BY.Settings) tabs.add(t);
  return [...tabs];
}

export type AccountUndo = { id: string; name: string; from: number; to: number };

/** The writes that put everything back, or why it can't be done. */
export function planUndo(action: NovaAction, raw: RawTabs): { writes: RawWrites; accounts: AccountUndo[] } | { conflict: string } {
  const writes: RawWrites = { cells: [], deletes: [], appends: [] };
  const accounts: AccountUndo[] = [];
  const gone = new Set(action.changes.filter((x) => x.a && !x.b).map((x) => `${x.t}:${x.id}`));
  const stale = (x: RowChange) => ({ conflict: `${describeRow(x)} has changed since, so this can't be undone safely. Nothing was changed; edit it directly instead` });

  for (const x of action.changes) {
    const at = (raw[x.t] ?? []).flatMap((r, i) => (String(r?.[0] ?? '') === x.id ? [i] : []));
    if (x.b && !x.a) {
      if (at.length) return stale(x);
      writes.appends.push({ tab: x.t, values: x.b });
      continue;
    }
    if (at.length !== 1) return stale(x);
    const row = raw[x.t][at[0]];
    if (x.c) {
      for (const [column, before, after] of x.c) {
        if (x.t === 'Accounts' && column === BALANCE) {
          const from = Number(row[BALANCE]) || 0;
          const to = roundCents(from - (Number(after) || 0) + (Number(before) || 0));
          accounts.push({ id: x.id, name: String(row[1] ?? ''), from, to });
          writes.cells.push({ tab: x.t, row: at[0], column, values: [to] });
        } else {
          if (!same(row[column], after)) return stale(x);
          writes.cells.push({ tab: x.t, row: at[0], column, values: [before] });
        }
      }
      continue;
    }
    if (!x.a || !sameRow(row, x.a)) return stale(x);
    if (x.b) {
      const { b } = x;
      const removed = x.t === 'Settings' ? removedCategories(x) : [];
      const used = removed.find((name) => USED_BY.Settings.some((t) => (raw[t] ?? []).some((r) => r.some((cell) => String(cell) === name))));
      if (used) return { conflict: `the category "${used}" is in use now; move those items to another category first` };
      writes.cells.push({ tab: x.t, row: at[0], column: 0, values: Array.from({ length: width(b, row) }, (_, i) => b[i] ?? '') });
    } else {
      const used = (USED_BY[x.t] ?? []).some((t) => (raw[t] ?? []).some((r) => !(t === x.t && String(r?.[0]) === x.id) && !gone.has(`${t}:${r?.[0]}`) && r.some((cell) => String(cell).includes(x.id))));
      if (used) return { conflict: `${describeRow(x)} is used by other records now, so it can't be removed` };
      writes.deletes.push({ tab: x.t, row: at[0] });
    }
  }
  return { writes, accounts };
}

/** Custom categories the action added (undoing it would remove them). */
function removedCategories(x: RowChange): string[] {
  if (!/categor/i.test(x.id)) return [];
  const before = new Set(String(x.b?.[1] ?? '').split('|'));
  return String(x.a?.[1] ?? '').split('|').filter((c) => c && !before.has(c));
}

/** Column holding a readable name, per tab. */
const NAME_COLUMN: Record<string, number> = { Transactions: 2, Accounts: 1, Funding: 1, Splits: 2, Loans: 3, Bills: 1, Budgets: 1, Goals: 1, Contacts: 1, Subscriptions: 1, Paychecks: 1, Settings: 0 };
export const rowName = (t: string, row: Cell[] | undefined) => String(row?.[NAME_COLUMN[t] ?? 0] ?? '');
const describeRow = (x: RowChange) => {
  const name = rowName(x.t, x.a ?? x.b);
  return `a row in ${x.t}${name ? ` ("${name}")` : ''}`;
};
