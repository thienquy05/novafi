import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * One write at a time per spreadsheet (per server process).
 *
 * A write is several Sheets calls: append the ledger row, read the accounts,
 * save the new balances, save the loan/split record. Two writes interleaving
 * read the same starting balance and the later save silently drops the earlier
 * one — and row numbers resolved by one go stale under the other. Running them
 * one after another removes both. The browser also sends its writes one at a
 * time (lib/client/store.ts), which covers requests landing on different
 * serverless instances; this lock covers several tabs/devices on one instance.
 *
 * Re-entrant: /api/advisor/execute holds the lock and then calls another route
 * handler (itself wrapped in withSession) for the same spreadsheet.
 */
const held = new AsyncLocalStorage<Set<string>>();
const tails = new Map<string, Promise<void>>();

export function withWriteLock<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
  const mine = held.getStore();
  if (mine?.has(key)) return Promise.resolve().then(fn);

  const run = (tails.get(key) ?? Promise.resolve()).then(() => held.run(new Set([...(mine ?? []), key]), fn));
  const tail = run.then(() => undefined, () => undefined); // a failed write must not block the next one
  tails.set(key, tail);
  void tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
  return run;
}
