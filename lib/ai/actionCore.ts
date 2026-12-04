import { roundCents } from '@/lib/calculations';
import { fold, nameMatches, type ToolEnv } from '@/lib/ai/tools';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '@/types';
import type { Account, Language } from '@/types';

// Shared pieces of Nova's action planners (lib/ai/actions.ts for money movements
// and group tabs, lib/ai/actions-records.ts for bills, budgets, goals, accounts…).

export type ActionEnv = ToolEnv & { lang: Language };
export type ActionPath =
  | '/api/transactions' | '/api/funding' | '/api/loans' | '/api/splits' | '/api/settle' | '/api/bills' | '/api/budgets'
  | '/api/goals' | '/api/accounts' | '/api/contacts' | '/api/subscriptions' | '/api/paychecks' | '/api/categories';
export type ActionRequest = { method: 'POST' | 'PUT' | 'DELETE'; path: ActionPath; body: unknown };
/** `requests` run in order through the write routes; `request` is the first one (most plans have exactly one). */
export type ActionPlan = { tool: string; title: string; lines: string[]; risky: boolean; request: ActionRequest; requests: ActionRequest[]; fp: string };
export type PlanResult = { ok: true; plan: ActionPlan } | { ok: false; error: string; options?: string[] };

export class PlanError extends Error {
  constructor(message: string, public options?: string[]) { super(message); }
}

export const CONFIRM_FIRST = {
  type: 'boolean',
  description: 'true when you had to assume something the user did not say (account, amount, person, date); say what you assumed in your reply. Every action waits for the user\'s OK anyway.',
} as const;
export const DATE = { type: 'string', description: 'YYYY-MM-DD; default today.' } as const;
export const TAB = { type: 'string', description: 'Group tab name (or its start), as listed by accounts_and_tabs.' } as const;
export const ACCOUNT = (what: string) => ({ type: 'string', description: `${what} — account name as listed by accounts_and_tabs.` }) as const;

export const str = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function amountOf(v: unknown, field = 'amount'): number {
  const n = roundCents(Number(v));
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) throw new PlanError(`${field} must be a positive number`);
  return n;
}

export function dateOf(v: unknown, env: ActionEnv): string {
  if (v == null || v === '') return ymd(env.now);
  const s = str(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new PlanError('date must be YYYY-MM-DD');
  return s;
}

/** Set when a name was matched loosely (word prefix, not the exact name): the plan then waits for the user's OK. */
export type Flags = { loose: boolean };

/** One match by exact (accent/case-folded) name, else a unique word-prefix match (flagged as loose); otherwise list the options. */
export function pickByName<T>(items: T[], name: (x: T) => string, query: string, what: string, flags: Flags): T {
  const q = fold(query);
  if (!q) throw new PlanError(`${what} is required`, items.map(name).slice(0, 30));
  const exact = items.filter((x) => fold(name(x)) === q);
  if (exact.length === 1) return exact[0];
  // Word-prefix only ("quy" ~ "Quý Phạm"); never a substring, so "An" can't land on "Lan".
  const loose = exact.length ? exact : items.filter((x) => nameMatches(name(x), query));
  if (loose.length === 1) {
    flags.loose = true;
    return loose[0];
  }
  throw new PlanError(loose.length ? `${what} "${query}" is ambiguous` : `no ${what} matching "${query}"`, (loose.length ? loose : items).map(name).slice(0, 30));
}

export function accountOf(c: Ctx, query: unknown, what = 'account'): Account {
  const usable = c.env.data.accounts.filter((a) => a.type !== 'pool');
  const q = str(query);
  const byId = usable.find((a) => a.id === q);
  // Not the exact name ("chase" → "Chase Checking")? The card shows what was found and waits for the user's OK.
  return byId ?? pickByName(usable, (a) => a.name, q, what, c.flags);
}

export function categoryOf(env: ActionEnv, type: 'expense' | 'income', query: unknown): string {
  const s = env.data.settings;
  const list = type === 'expense'
    ? [...EXPENSE_CATEGORIES, ...(s.customExpenseCategories ?? [])].filter((c) => !(s.hiddenExpenseCategories ?? []).includes(c))
    : [...INCOME_CATEGORIES, ...(s.customIncomeCategories ?? [])].filter((c) => !(s.hiddenIncomeCategories ?? []).includes(c));
  const q = str(query, 60);
  if (!q) return type === 'expense' ? 'Other' : 'Other Income';
  const hit = list.find((c) => fold(c) === fold(q));
  if (!hit) throw new PlanError(`unknown ${type} category "${q}"`, list);
  return hit;
}

/** What a planner returns: one `request`, or several `requests` that run in order. */
export type Draft = { title: string; lines: string[]; risky: boolean; guard?: unknown } & ({ request: ActionRequest; requests?: undefined } | { requests: ActionRequest[]; request?: undefined });
export type Ctx = { env: ActionEnv; flags: Flags; tr: (k: string, p?: Record<string, string | number>) => string; money: (n: number) => string; acct: (id: string) => string };
