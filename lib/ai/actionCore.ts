import { t } from '@/lib/i18n';
import { roundCents } from '@/lib/calculations';
import { allocateCents } from '@/lib/funding';
import { resolvePayments, type PaymentPart } from '@/lib/paymentSplit';
import { formatCurrency, generateId } from '@/lib/utils';
import type { UndoSource } from '@/lib/ai/history';
import { fold, nameMatches, type ToolEnv } from '@/lib/ai/tools';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '@/types';
import type { Account, Contact, Funding, FundingParticipant, Language } from '@/types';

// Shared pieces of Nova's action planners (lib/ai/actions.ts for money movements
// and group tabs, lib/ai/actions-records.ts for bills, budgets, goals, accounts…).

export type ActionEnv = ToolEnv & {
  lang: Language;
  /** Saved Nova actions + the current rows they touched; loaded only when undo_action is called. */
  undo?: UndoSource;
};
export type ActionPath =
  | '/api/transactions' | '/api/funding' | '/api/loans' | '/api/splits' | '/api/settle' | '/api/bills' | '/api/budgets'
  | '/api/goals' | '/api/accounts' | '/api/contacts' | '/api/subscriptions' | '/api/paychecks' | '/api/categories'
  | '/api/recategorize' | '/api/undo';
export type ActionRequest = { method: 'POST' | 'PUT' | 'DELETE'; path: ActionPath; body: unknown };
/** `requests` run in order through the write routes; `request` is the first one (most plans have exactly one). */
export type ActionPlan = { tool: string; title: string; lines: string[]; risky: boolean; /** Something was matched only roughly. */ loose: boolean; request: ActionRequest; requests: ActionRequest[]; fp: string };
/** Why a plan was refused, for screens that explain it in the user's language (`error` itself is written for Nova). */
export type PlanProblem = { code: 'ambiguous' | 'unknown' | 'unavailable' | 'exists' | 'sharesOver' | 'sharesShort' | 'sharesTwice' | 'paymentsSum' | 'notInTab' | 'fixedTab'; params?: Record<string, string> };
export type PlanResult = { ok: true; plan: ActionPlan } | { ok: false; error: string; options?: string[]; problem?: PlanProblem };

export class PlanError extends Error {
  constructor(message: string, public options?: string[], public problem?: PlanProblem) { super(message); }
}

export const CONFIRM_FIRST = {
  type: 'boolean',
  description: 'true when you had to assume something the user did not say (account, amount, person, date); say what you assumed in your reply. Also true when the request is unclear, unusual, hypothetical, or might be a mistake or a duplicate. false only when every detail comes from the user\'s own words: a single clear expense, income, transfer or new subscription may then be saved right away. When in doubt, true.',
} as const;
export const DATE = { type: 'string', description: 'YYYY-MM-DD; default today.' } as const;
export const TAB = { type: 'string', description: 'Group tab name (or its start), as listed by accounts_and_tabs.' } as const;
export const ACCOUNT = (what: string) => ({ type: 'string', description: `${what} — account name as listed by accounts_and_tabs.` }) as const;

/** Several accounts paying one thing. */
export const PAYMENTS = {
  type: 'array',
  description: 'Only when SEVERAL accounts paid for this one thing ("half cash, half Chase"): every account that paid, instead of account. Leave amount out when the user gave none: accounts without one share the rest equally (none at all = equal parts). The parts must add up to the whole amount paid. Never make several transactions for one purchase.',
  items: { type: 'object', properties: { account: ACCOUNT('Account or card that paid this part'), amount: { type: 'number' } }, required: ['account'] },
} as const;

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
export type Flags = { loose: boolean; matches?: { said: string; found: string }[] };

export function flagLoose(flags: Flags, said: string, found: string) {
  flags.loose = true;
  (flags.matches ??= []).push({ said, found });
}

/** One match by exact (accent/case-folded) name, else a unique word-prefix match (flagged as loose); otherwise list the options. */
export function pickByName<T>(items: T[], name: (x: T) => string, query: string, what: string, flags: Flags): T {
  const q = fold(query);
  if (!q) throw new PlanError(`${what} is required`, items.map(name).slice(0, 30));
  const exact = items.filter((x) => fold(name(x)) === q);
  if (exact.length === 1) return exact[0];
  // Word-prefix only ("quy" ~ "Quý Phạm"); never a substring, so "An" can't land on "Lan".
  const loose = exact.length ? exact : items.filter((x) => nameMatches(name(x), query));
  if (loose.length === 1) {
    flagLoose(flags, str(query), name(loose[0]));
    return loose[0];
  }
  throw new PlanError(loose.length ? `${what} "${query}" is ambiguous` : `no ${what} matching "${query}"`, (loose.length ? loose : items).map(name).slice(0, 30), { code: loose.length ? 'ambiguous' : 'unknown' });
}

export function accountOf(c: Ctx, query: unknown, what = 'account'): Account {
  const usable = c.env.data.accounts.filter((a) => a.type !== 'pool');
  const q = str(query);
  const byId = usable.find((a) => a.id === q);
  // Not the exact name ("chase" → "Chase Checking")? The card shows what was found and waits for the user's OK.
  return byId ?? pickByName(usable, (a) => a.name, q, what, c.flags);
}

/** Categories the user can pick right now (archived ones left out). */
export function categoriesOf(env: ActionEnv, type: 'expense' | 'income'): string[] {
  const s = env.data.settings;
  return type === 'expense'
    ? [...EXPENSE_CATEGORIES, ...(s.customExpenseCategories ?? [])].filter((c) => !(s.hiddenExpenseCategories ?? []).includes(c))
    : [...INCOME_CATEGORIES, ...(s.customIncomeCategories ?? [])].filter((c) => !(s.hiddenIncomeCategories ?? []).includes(c));
}

export function categoryOf(env: ActionEnv, type: 'expense' | 'income', query: unknown): string {
  const list = categoriesOf(env, type);
  const q = str(query, 60);
  if (!q) return type === 'expense' ? 'Other' : 'Other Income';
  const hit = list.find((c) => fold(c) === fold(q));
  if (!hit) throw new PlanError(`unknown ${type} category "${q}"`, list, { code: 'unknown' });
  return hit;
}

/**
 * What a planner returns: one `request`, or several `requests` that run in order.
 *
 * `base` (single request only) = the current data in the shape of the request body, for a
 * body that carries a whole record other cards may change too (a group tab, an account).
 * Only the difference is then fingerprinted, so saving one card doesn't outdate the next.
 * Whatever else the card shows about the record must go in `guard`.
 */
export type Draft = { title: string; lines: string[]; risky: boolean; guard?: unknown; base?: unknown } & ({ request: ActionRequest; requests?: undefined } | { requests: ActionRequest[]; request?: undefined });
export type Ctx = { env: ActionEnv; flags: Flags; tr: (k: string, p?: Record<string, string | number>) => string; money: (n: number) => string; acct: (id: string) => string };

export function makeCtx(env: ActionEnv): Ctx {
  const accountName = new Map(env.data.accounts.map((a) => [a.id, a.name]));
  return {
    env,
    flags: { loose: false },
    tr: (k, p) => t(k, env.lang, p),
    money: (n) => formatCurrency(n),
    acct: (id) => accountName.get(id) ?? (id ? id : '—'),
  };
}

// ── Paid with several accounts ────────────────────────────────────────────────

/** The `payments` input as parts of `total`; null when it wasn't given. */
export function paymentsIn(c: Ctx, input: unknown, total: number): PaymentPart[] | null {
  if (!Array.isArray(input) || !input.length) return null;
  const given = (input as ({ account?: unknown; amount?: unknown } | null)[]).slice(0, 20);
  if (given.length < 2) throw new PlanError('payments is for two or more accounts; use account when only one paid');
  const rows = given.map((x) => ({ account: accountOf(c, x?.account).id, amount: x?.amount == null || x.amount === '' ? '' : String(amountOf(x.amount, 'payment amount')) }));
  const { parts, left, issue } = resolvePayments(total, rows);
  if (issue === 'same') throw new PlanError('the same account is listed twice in payments');
  if (issue === 'zero') throw new PlanError('an account in payments would pay nothing; leave it out');
  if (issue) {
    const params = { sum: formatCurrency(roundCents(total - left)), amount: formatCurrency(total) };
    throw new PlanError(`the payments add up to ${params.sum} but ${params.amount} was paid`, undefined, { code: 'paymentsSum', params });
  }
  return parts;
}

/** The same accounts paying a new total, each keeping its proportion. */
export const scalePayments = (parts: PaymentPart[], total: number): PaymentPart[] => {
  const amounts = allocateCents(total, parts.map((p) => p.amount));
  return parts.map((p, n) => ({ ...p, amount: amounts[n] })).filter((p) => p.amount > 0);
};

/** "Chase", or "Cash $30.00 + Chase $30.00" when several paid. */
export const paidText = (c: Ctx, parts: PaymentPart[]) => (parts.length === 1 ? c.acct(parts[0].account) : parts.map((p) => `${c.acct(p.account)} ${c.money(p.amount)}`).join(' + '));

// ── Shared by the planners ────────────────────────────────────────────────────

export const send = (method: ActionRequest['method'], path: ActionPath, body: unknown): ActionRequest => ({ method, path, body });
export const post = (path: ActionPath, body: unknown) => send('POST', path, body);
export const has = (v: unknown) => v != null && v !== '';

/** A number that may be 0 (and negative when `min` allows), e.g. a balance. */
export function numOf(v: unknown, field: string, min = 0): number {
  const n = roundCents(Number(v));
  if (!Number.isFinite(n) || n < min || Math.abs(n) > 100_000_000) throw new PlanError(`${field} is not a valid amount`);
  return n;
}

export function dayOf(v: unknown, field: string): string {
  const s = str(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new PlanError(`${field} must be YYYY-MM-DD`);
  return s;
}

export function needRead(c: Ctx, ...names: string[]) {
  const down = names.filter((n) => c.env.unavailable?.includes(n));
  if (down.length) throw new PlanError(`${down.join(', ')} could not be read right now; try again`, undefined, { code: 'unavailable' });
}

/** A person from the people list; an unknown name is only added when the caller allows it. */
export function personOf(c: Ctx, query: unknown, createIfMissing: boolean): { contact: Contact; create?: ActionRequest } {
  needRead(c, 'contacts');
  const q = str(query, 60);
  const names = c.env.contacts.map((x) => x.name).slice(0, 40);
  if (!q) throw new PlanError('person is required', names);
  const byId = c.env.contacts.find((x) => x.id === q);
  if (byId) return { contact: byId };
  const exact = c.env.contacts.filter((x) => fold(x.name) === fold(q));
  if (exact.length === 1) return { contact: exact[0] };
  const loose = exact.length ? exact : c.env.contacts.filter((x) => nameMatches(x.name, q));
  if (loose.length === 1) {
    flagLoose(c.flags, q, loose[0].name);
    return { contact: loose[0] };
  }
  if (loose.length > 1) throw new PlanError(`person "${q}" is ambiguous`, loose.map((x) => x.name), { code: 'ambiguous' });
  if (!createIfMissing) throw new PlanError(`"${q}" is not in the user's people list; ask the user whether to add them as a new person`, names, { code: 'unknown' });
  const contact: Contact = { id: generateId(), name: q, createdAt: new Date().toISOString() };
  return { contact, create: post('/api/contacts', contact) };
}

export function tabOf(c: Ctx, query: unknown): Funding {
  const { env } = c;
  needRead(c, 'group tabs');
  const q = str(query);
  const byId = env.fundings.find((f) => f.id === q);
  if (byId) return byId;
  // An exact name wins anywhere (archived too); a loose match only among open tabs, then all.
  const exact = env.fundings.filter((f) => fold(f.description) === fold(q));
  if (exact.length === 1) return exact[0];
  const open = env.fundings.filter((f) => !f.closed);
  try {
    return pickByName(open.length ? open : env.fundings, (f) => f.description, q, 'group tab', c.flags);
  } catch (e) {
    if (open.length === env.fundings.length) throw e;
    return pickByName(env.fundings, (f) => f.description, q, 'group tab', c.flags);
  }
}

/** Only the literal "me" means the user — Vietnamese pronouns like Minh / Anh / Em are also common names. */
export const isMeWord = (s: string) => fold(s) === 'me';

export function personIn(c: Ctx, f: Funding, query: unknown): FundingParticipant {
  return pickByName(f.participants.filter((p) => !p.isMe), (p) => p.name, str(query, 60), 'person in this tab', c.flags);
}
