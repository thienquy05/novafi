import type { ActionCard } from '@/lib/ai/shared';
import type { Bill, BillLine } from '@/lib/billSplit';

// Smart Fill types and pure helpers shared by /api/ai/fill and the screens (no server imports).

export const FILL_KINDS = ['expense', 'income', 'transfer', 'payback', 'tab_spend', 'split', 'loan', 'subscription', 'bill', 'other'] as const;
export type FillKind = (typeof FILL_KINDS)[number];
export const FILL_FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'once'] as const;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_FILL_TEXT = 1000;
export const MAX_FILL_ITEMS = 10;
/** Base64 characters. Hosts cap a request at about 4.5 MB; the browser shrinks photos far below this. */
export const MAX_PHOTO_CHARS = 3_000_000;

/**
 * One thing the user described. References (account, person, tab…) hold the user's own
 * words until our matching finds the record, then its id. '' = not said. Nothing in a
 * draft is trusted: the server checks all of it again each time.
 */
export type FillDraft = {
  kind: FillKind;
  /** Which way money moves for the user, for paybacks and loans. */
  direction: 'in' | 'out' | '';
  amount: string;
  description: string;
  account: string;
  to: string;
  category: string;
  categoryFrom: 'said' | 'ai' | 'set' | '';
  date: string;
  frequency: string;
  person: string;
  tab: string;
  /** What a payback pays off: "tab:<id>" or "item:<loan/split id>". */
  target: string;
  /** Who owes what ("me" = the user); amount '' = an equal part of what is left. */
  shares: { name: string; amount: string }[];
  /** Several accounts paid for one thing (else empty, and `account` is used). `part` = how much of it, as said ("half", "30%"). */
  payments: { account: string; amount: string; part: string }[];
  /** Names the user agreed to add to their people list. */
  newPeople: string[];
};

export type FillField = 'amount' | 'description' | 'account' | 'to' | 'category' | 'date' | 'frequency' | 'direction' | 'person' | 'tab' | 'target' | `share.${number}` | `payment.${number}`;
/** Something to double-check, worded by the screen (smartFill.note_<code>). */
export type FillNote = { code: 'match' | 'categoryPast' | 'categoryAi' | 'amount' | 'date' | 'photo' | 'who' | 'account' | 'newPerson' | 'unused' | 'payments' | 'onePayment'; params?: Record<string, string> };
/** What one account pays. account '' = not clear which one; amount '' = an equal part of what the others leave. */
export type FillPayment = { account: string; amount: string };
/** The one field that is still needed. */
export type FillAsk = {
  field: FillField;
  reason: 'missing' | 'ambiguous' | 'unknown' | 'same';
  said: string;
  options?: { value: string; label: string }[];
  /** `said` may be added as a new person. */
  canAdd?: boolean;
};
export type FillForm = { type: 'expense' | 'income' | 'transfer'; amount: string; description: string; category: string; account: string; toAccount: string; date: string; /** Set when several accounts paid; `account` is then ''. */ payments?: FillPayment[] };
export type FillCard = Pick<ActionCard, 'fp' | 'tool' | 'input' | 'title' | 'lines'>;
export type FillItem = { draft: FillDraft; notes: FillNote[] } & (
  | { status: 'form'; form: FillForm; asks: FillAsk[] }
  | { status: 'card'; card: FillCard; /** One clear everyday entry: saved without asking, with Undo. */ auto?: boolean }
  | { status: 'ask'; ask: FillAsk }
  | { status: 'problem'; code: string; params?: Record<string, string> }
);
export type FillResponse = { items: FillItem[]; /** The text held more than MAX_FILL_ITEMS things. */ more?: boolean };

/** A bill read for one open group tab's spending form. '' = not said: the form keeps what it has. */
export type BillFill = {
  amount: string; description: string; account: string; category: string; date: string;
  /** Set when several accounts paid; `account` is then ''. */
  payments?: FillPayment[];
  mode: 'equal' | 'amounts' | 'items';
  /** amounts mode: participant id → part, as typed. Someone missing gets an equal part of the rest. */
  amounts: Record<string, string>;
  /** items mode. An item with no people still has to be given to someone. */
  bill: Omit<Bill, 'lines'> & { lines: Omit<BillLine, 'id'>[] };
  /** Tax is mentioned but not how much: the form asks next to that field. */
  needsTax: boolean;
};
export type BillFillResponse = { bill: BillFill | null; notes: FillNote[] };

/** Prefix of an answer that adds a new person instead of picking an existing one. */
export const ADD_PERSON = 'new:';

/** The draft with the user's answer to an ask put in place. */
export function answerDraft(d: FillDraft, field: FillField, value: string): FillDraft {
  const adding = value.startsWith(ADD_PERSON);
  const v = adding ? value.slice(ADD_PERSON.length) : value;
  const next: FillDraft = adding ? { ...d, newPeople: [...d.newPeople, v] } : { ...d };
  if (field.startsWith('share.')) {
    const at = Number(field.slice(6));
    next.shares = d.shares.map((s, i) => (i === at ? { ...s, name: v } : s));
    return next;
  }
  if (field.startsWith('payment.')) {
    const at = Number(field.slice(8));
    next.payments = d.payments.map((p, i) => (i === at ? { ...p, account: v } : p));
    return next;
  }
  if (field === 'category') return { ...next, category: v, categoryFrom: 'set' };
  return { ...next, [field]: v };
}

export type QuickForm = { type: 'expense' | 'income' | 'transfer'; amount: string; description: string; category: string; account: string; toAccount: string; date: string };
const FILLABLE = ['amount', 'description', 'category', 'account', 'toAccount'] as const;

/** The form after a reading that was not for it (cards instead): earlier Smart Fill values go, typed ones stay. */
export function clearFill<F extends QuickForm>(form: F, filled: ReadonlySet<string>, today: string): F {
  return mergeFill(form, { type: form.type, amount: '', description: '', category: '', account: '', toAccount: '', date: '' }, filled, today).form;
}

/**
 * Put a reading into a form. What it found goes in; what it didn't find keeps what the
 * user typed, but a leftover from an EARLIER reading is cleared — "lunch 10" must not
 * silently keep the account of the sentence before it. `filled` = fields holding a
 * Smart Fill value the user hasn't touched since.
 */
export function mergeFill<F extends QuickForm>(form: F, fill: FillForm, filled: ReadonlySet<string>, today: string): { form: F; filled: Set<string> } {
  const next: F = { ...form, type: fill.type };
  const now = new Set<string>();
  for (const k of FILLABLE) {
    if (fill[k]) { next[k] = fill[k]; now.add(k); }
    else if (filled.has(k)) next[k] = '';
  }
  // A category belongs to its type: an expense category means nothing on an income.
  if (form.type !== fill.type && !fill.category) next.category = '';
  if (fill.type !== 'transfer') next.toAccount = '';
  if (fill.date) { next.date = fill.date; now.add('date'); }
  else if (filled.has('date')) next.date = today;
  return { form: next, filled: now };
}
