import type { FillNote, FillPayment } from '@/lib/smartFill';
import type { Account } from '@/types';

// Smart Fill for the page forms (loan, bill, budget…): what each form can be filled with,
// and how a reading is put into it. No server imports: the forms use this too.
// Field keys are the forms' own state keys. The AI only copies words into them
// (lib/ai/fillForm.ts checks and matches); the user always presses Save.

export const FORM_KINDS = ['transaction', 'category_split', 'people_split', 'loan', 'bill', 'subscription', 'paycheck', 'budget', 'goal', 'account'] as const;
export type FormKind = (typeof FORM_KINDS)[number];

export type FieldSpec = {
  type: 'money' | 'percent' | 'term' | 'text' | 'date' | 'account' | 'category' | 'choice' | 'flag';
  /** What the AI is told about it. '' = never asked of the AI (read in code). */
  ai: string;
  choices?: readonly string[];
  /** On a new record: say so when it wasn't mentioned, instead of silently keeping the form's default. */
  need?: true;
  /** The form opens with a value nobody chose (such as "Food"), so it counts as not given. */
  preset?: true;
  /** 0 is a real value here. */
  zero?: true;
  /** Only these kinds of account fit. */
  accounts?: readonly Account['type'][];
  /** Read to work something out in code; the form has no such field. */
  hidden?: true;
};
type FormSpec = {
  about: string;
  /** Holds the name that the user's past category is looked up by. */
  name?: string;
  fields: Record<string, FieldSpec>;
  people?: string;
  lines?: true;
  /** Several accounts can pay for it. */
  payments?: true;
  /** No photos (a picture of a card would show its number). */
  noPhoto?: true;
};

const OFTEN = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'] as const;
const ANY = ['checking', 'savings', 'credit', 'investment', 'loan', 'cash'] as const;
const PAID_FROM = 'Words the note uses for the account or card that pays.';
const CATEGORY = 'Exact name from the expense category list, only when it clearly fits.';

export const FORMS: Record<FormKind, FormSpec> = {
  transaction: {
    about: 'one expense, income, or transfer between the user\'s own accounts (also paying a credit card)',
    name: 'description',
    payments: true,
    fields: {
      type: { type: 'choice', choices: ['expense', 'income', 'transfer'], ai: 'What it is.' },
      amount: { type: 'money', need: true, ai: 'The amount. For a receipt, its final total.' },
      date: { type: 'date', ai: 'The day it happened.' },
      description: { type: 'text', ai: 'Short: the merchant or what it was for.' },
      category: { type: 'category', preset: true, need: true, ai: 'Exact name from the category list that belongs to the type, only when it clearly fits. "" for a transfer.' },
      account: { type: 'account', need: true, accounts: ANY, ai: 'Words the note uses for the account or card it was paid from (or received into).' },
      toAccount: { type: 'account', accounts: ANY, ai: 'Transfer only: words the note uses for the account that receives the money.' },
      tags: { type: 'text', ai: 'Only when the note asks for tags or labels: the tags, separated by commas.' },
    },
  },
  category_split: {
    about: 'one purchase divided over several expense categories',
    fields: {
      date: { type: 'date', ai: 'The day it happened.' },
      description: { type: 'text', ai: 'Short: the merchant or what it was for.' },
      account: { type: 'account', need: true, accounts: ANY, ai: PAID_FROM },
      total: { type: 'money', hidden: true, ai: 'The total of the whole purchase, only when stated.' },
    },
    lines: true,
  },
  people_split: {
    about: 'one expense the user paid that is shared with other people, who owe their parts',
    name: 'description',
    fields: {
      description: { type: 'text', need: true, ai: 'Short: the merchant or what it was for.' },
      total: { type: 'money', ai: 'The whole bill, only when stated.' },
      date: { type: 'date', ai: 'The day it happened.' },
      account: { type: 'account', accounts: ANY, ai: PAID_FROM },
      category: { type: 'category', preset: true, need: true, ai: CATEGORY },
      includeMe: { type: 'flag', preset: true, need: true, ai: '"yes" when the user shares the cost too ("split with Lan", "between us", "me and An"); "no" only when the note says the others pay all of it.' },
      myShare: { type: 'money', zero: true, ai: 'The user\'s own part, only when stated.' },
    },
    people: 'The OTHER people who share it (never the user).',
    payments: true,
  },
  loan: {
    about: 'money lent to or borrowed from someone',
    fields: {
      direction: { type: 'choice', preset: true, choices: ['lent', 'borrowed'], need: true, ai: '"lent" when the user gave the money, "borrowed" when the user received it.' },
      amount: { type: 'money', ai: 'The whole amount, only when stated.' },
      date: { type: 'date', ai: 'The day it happened.' },
      account: { type: 'account', accounts: ANY, ai: 'Words the note uses for the user\'s account the money left or entered.' },
      category: { type: 'category', ai: 'Exact name from the expense category list, only when the note gives one.' },
      note: { type: 'text', ai: 'What the money was for, only when stated.' },
    },
    people: 'Who the user lent to or borrowed from.',
  },
  bill: {
    about: 'a recurring or one-time bill to pay, such as rent or electricity',
    name: 'name',
    fields: {
      name: { type: 'text', need: true, ai: 'Name of the bill.' },
      amount: { type: 'money', ai: 'The whole bill, only when stated.' },
      frequency: { type: 'choice', preset: true, choices: [...OFTEN, 'once'], need: true, ai: 'How often it is due.' },
      nextDue: { type: 'date', preset: true, need: true, ai: 'The next day it is due, today or later. "on the 5th" = the next 5th.' },
      category: { type: 'category', ai: CATEGORY },
      account: { type: 'account', accounts: ANY, ai: PAID_FROM },
      variable: { type: 'flag', ai: '"yes" when the note says the amount changes each time or is an estimate, "no" when it says it is now fixed.' },
      loanAccountId: { type: 'account', accounts: ['loan'], ai: 'Words the note uses for the user\'s loan account that this bill pays down.' },
      myShare: { type: 'money', zero: true, ai: 'The user\'s own part of a shared bill, only when stated.' },
    },
    people: 'The OTHER people who share the bill (never the user).',
  },
  subscription: {
    about: 'a service charged repeatedly, such as Netflix',
    name: 'merchant',
    fields: {
      merchant: { type: 'text', need: true, ai: 'Name of the service.' },
      amount: { type: 'money', need: true, ai: 'Price of each charge.' },
      frequency: { type: 'choice', preset: true, choices: OFTEN, need: true, ai: 'How often it is charged.' },
      startDate: { type: 'date', ai: 'The day it started.' },
      category: { type: 'category', preset: true, need: true, ai: CATEGORY },
      account: { type: 'account', preset: true, need: true, accounts: ANY, ai: PAID_FROM },
      notes: { type: 'text', ai: 'Anything the note asks to write down about it.' },
      isActive: { type: 'flag', ai: '"no" when the note says it was cancelled or paused, "yes" when it says it is active again.' },
    },
  },
  paycheck: {
    about: 'one paycheck the user received',
    fields: {
      date: { type: 'date', ai: 'The pay day.' },
      totalAmount: { type: 'money', need: true, ai: 'The whole paycheck, tips included. "" when wages and tips are given separately, or when both a before-tax and an after-tax amount are shown and the note doesn\'t say which.' },
      gratuityAmount: { type: 'money', zero: true, ai: 'The part that is tips, only when stated.' },
      wages: { type: 'money', hidden: true, ai: 'The wages without the tips, only when given separately from the tips ("3000 plus 150 tips").' },
      checkingAccountId: { type: 'account', preset: true, need: true, accounts: ['checking'], ai: 'Words the note uses for the account it was paid into.' },
    },
  },
  budget: {
    about: 'a spending limit for one expense category',
    fields: {
      category: { type: 'category', preset: true, need: true, ai: CATEGORY },
      amount: { type: 'money', need: true, ai: 'The limit.' },
      period: { type: 'choice', preset: true, choices: ['weekly', 'monthly', 'yearly'], need: true, ai: 'The period the limit is for.' },
    },
  },
  goal: {
    about: 'a savings goal',
    fields: {
      name: { type: 'text', need: true, ai: 'What the user is saving for.' },
      targetAmount: { type: 'money', need: true, ai: 'The amount to reach.' },
      currentAmount: { type: 'money', zero: true, ai: 'What is already saved, only when stated.' },
      deadline: { type: 'date', need: true, ai: 'The day to reach it by. For a month without a day, its last day.' },
      linkedAccountId: { type: 'account', accounts: ['savings'], ai: 'Words the note uses for the savings account it is kept in.' },
    },
  },
  account: {
    about: 'one of the user\'s own accounts, cards or loans',
    noPhoto: true,
    fields: {
      type: { type: 'choice', preset: true, choices: ANY, need: true, ai: 'What kind of account. A credit card is credit; a mortgage or car loan is loan.' },
      name: { type: 'text', need: true, ai: 'Name of the account.' },
      institution: { type: 'text', ai: 'The bank or company, only when the note names it.' },
      balance: { type: 'money', zero: true, need: true, ai: 'What is in it now, or what is owed on a card or loan.' },
      creditLimit: { type: 'money', ai: 'Credit card only: its limit.' },
      apr: { type: 'percent', ai: 'Interest rate (APR or APY), number only.' },
      monthlyPayment: { type: 'money', ai: 'Loan only: the payment each month.' },
      termMonths: { type: 'term', ai: 'Loan only: its whole length as written, such as "60 months" or "5 years".' },
      paymentAccountId: { type: 'account', accounts: ['checking', 'savings', 'credit', 'investment', 'cash'], ai: 'Loan only: words the note uses for the account that pays it.' },
      minBalance: { type: 'money', zero: true, ai: 'The least the user wants to keep in it.' },
      last4: { type: 'text', ai: '' },
    },
  },
};

export type Values = Record<string, string>;
/** What the browser says about the open form. `current` holds only its dates and type (and a split's fixed total, which stays on our server). */
export type FormRequest = { kind: FormKind; editing: boolean; current: Values };
/** Someone in a reading. id '' = not in the people list (name = as written), or unclear (name ''). */
export type FillPerson = { id: string; name: string; amount: string; remove: boolean };
export type FillLine = { category: string; amount: string; remove: boolean };
export type FormFill = {
  values: Values;
  /** Mentioned, but it doesn't match anything or isn't readable. */
  unclear: string[];
  /** Not mentioned, though this form needs it. */
  missing: string[];
  people: FillPerson[];
  lines: FillLine[];
  /** Set when several accounts paid; `values.account` is then not. */
  payments?: FillPayment[];
  notes: FillNote[];
};
export type FormFillResponse = { fill: FormFill | null };

export type Change = { key: string; from: string; to: string };

/**
 * Put a reading into a form. `base` = the form as it was opened, `filled` = what earlier
 * readings put in. Editing: only what was said changes, one reading after another. A new
 * record: a new reading replaces the previous one, and an account or category nobody
 * mentioned is emptied when it is only the form's default. Values typed by hand stay
 * unless the text says otherwise.
 */
export function mergeForm(kind: FormKind, form: Values, base: Values, filled: Values, fill: FormFill, { editing, locked = [] }: { editing: boolean; locked?: readonly string[] }) {
  const { fields } = FORMS[kind];
  const next = { ...form };
  if (!editing) for (const [k, v] of Object.entries(filled)) if (form[k] === v && base[k] !== undefined) next[k] = base[k];
  const now: Values = editing ? { ...filled } : {};
  const refused: string[] = [];
  for (const [k, v] of Object.entries(fill.values)) {
    if (!(k in form)) continue;
    if (locked.includes(k)) {
      if (v !== form[k]) refused.push(k);
      continue;
    }
    next[k] = v;
    now[k] = v;
  }
  const blank = (k: string) => {
    if (!editing && fields[k].preset && next[k] === base[k] && !(k in now) && (fields[k].type === 'account' || fields[k].type === 'category')) next[k] = '';
  };
  const check = new Set(fill.unclear.filter((k) => !(k in fields) || !fields[k].hidden));
  for (const k of fill.unclear) if (k in form) blank(k);
  for (const k of fill.missing) {
    if (!(k in form) || locked.includes(k)) continue;
    // Chosen or typed by hand already: nothing is missing.
    if (next[k] && (editing || !fields[k].preset || next[k] !== base[k])) continue;
    blank(k);
    check.add(k);
  }
  // A category belongs to its type.
  if ('category' in form && next.type !== form.type && !fill.values.category) { next.category = ''; check.add('category'); }
  if (next.toAccount && next.toAccount === next.account) { next.toAccount = ''; check.add('toAccount'); }
  const patch: Values = {};
  const changed: Change[] = [];
  for (const k of Object.keys(form)) {
    if (next[k] === form[k]) continue;
    patch[k] = next[k];
    // Shown when something the user had is replaced; filling an empty or default field speaks for itself.
    if (editing || (form[k] && form[k] !== base[k] && form[k] !== filled[k])) changed.push({ key: k, from: form[k], to: next[k] });
  }
  return { patch, filled: now, changed, check: [...check], refused };
}

export type PersonRow = { key: string; contactId: string; amount: string; newName: string };
/** `contactId` of a row that is adding someone new (the forms' own marker). */
export const NEW_PERSON = '__new__';

/** Someone was named but not added yet: saving now would leave them out. */
export const hasUnadded = (rows: { contactId: string; newName: string }[]) => rows.some((r) => r.contactId === NEW_PERSON && !!r.newName.trim());

/** The people rows after a reading: replaced on a new record; when editing only the named ones change. */
export function mergePeople(rows: PersonRow[], people: FillPerson[], editing: boolean, newKey: () => string): PersonRow[] {
  const row = (p: FillPerson): PersonRow => ({ key: newKey(), contactId: p.id || (p.name ? NEW_PERSON : ''), amount: p.amount, newName: p.id ? '' : p.name });
  if (!people.length) return rows;
  if (!editing) return people.filter((p) => !p.remove).map(row);
  let out = rows;
  for (const p of people) {
    const has = !!p.id && out.some((r) => r.contactId === p.id);
    if (p.remove) out = p.id ? out.filter((r) => r.contactId !== p.id) : out;
    else if (has) out = out.map((r) => (r.contactId === p.id && p.amount ? { ...r, amount: p.amount } : r));
    else out = [...out.filter((r) => r.contactId || r.amount), row(p)];
  }
  return out.length ? out : [{ key: newKey(), contactId: '', amount: '', newName: '' }];
}

/** The category lines after a reading, always at least two (the form's minimum). */
export function mergeLines<L extends { id: string; category: string; amount: string }>(rows: L[], lines: FillLine[], editing: boolean, make: (category: string, amount: string) => L): L[] {
  if (!lines.length) return rows;
  let out = editing ? rows : [];
  for (const l of lines) {
    const has = editing && !!l.category && out.some((r) => r.category === l.category);
    if (l.remove) out = has ? out.filter((r) => r.category !== l.category) : out;
    else if (has) out = out.map((r) => (r.category === l.category && l.amount ? { ...r, amount: l.amount } : r));
    else out = [...out, make(l.category, l.amount)];
  }
  while (out.length < 2) out = [...out, make('', '')];
  return out;
}
