import { evaluatePaymentSafety, isOverdraftAssessable } from '@/lib/calculations';
import { pastCategoryFor } from '@/lib/pastChoices';
import { PlanError, accountOf, categoriesOf, makeCtx, ymd, type ActionEnv, type ActionPlan } from '@/lib/ai/actionCore';
import { NOTE_MARK } from '@/lib/ai/shared';
import { fold } from '@/lib/ai/tools';
import type { TrackedSubscription as Subscription, Transaction } from '@/types';

// Which planned actions are saved without a Confirm tap (the user can still undo them):
// one everyday entry — an expense, income, transfer or new subscription — that is
// completely clear. The AI must say it needs no review, and everything here can only make
// it stricter: it never turns a flagged entry into an automatic one. Group tabs, paybacks,
// loans, splits, photos, edits and deletions always ask.

const EVERYDAY = new Set(['add_transaction', 'transfer_money', 'save_subscription']);

const words = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The phrase stands in the text as whole words, accents and case ignored. */
export const saysPhrase = (source: string, phrase: string) => !!words(phrase) && ` ${words(source)} `.includes(` ${words(phrase)} `);

/** The day is written in the text, or named by "today" / "yesterday". */
export function saysDate(text: string, date: string, now: Date): boolean {
  if (text.includes(date)) return true;
  const day = (back: number) => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - back));
  if (date === day(0)) return true;
  return date === day(1) && ['yesterday', 'last night', 'hom qua', 'toi qua'].some((w) => saysPhrase(text, w));
}

/** Our own checks on the plan itself. False = show the card and wait for the user. */
export function mayAutoSave(plan: ActionPlan, input: unknown, env: ActionEnv): boolean {
  if (!EVERYDAY.has(plan.tool) || plan.loose || plan.requests.length !== 1 || plan.request.method !== 'POST') return false;
  if (plan.tool === 'save_subscription') {
    const s = plan.request.body as Subscription;
    const i = input as { subscription?: unknown };
    return !i.subscription && s.amount > 0;
  }
  if (!('id' in (plan.request.body as object))) return false; // paid with several accounts
  const tx = plan.request.body as Transaction;
  if (tx.date > ymd(env.now)) return false;
  // Looks like the same thing entered twice.
  if (env.data.transactions.some((x) => x.type === tx.type && x.date === tx.date && x.amount === tx.amount && x.account === tx.account && (x.toAccount || '') === (tx.toAccount || '') && fold(x.description) === fold(tx.description))) return false;
  const from = env.data.accounts.find((a) => a.id === tx.account);
  if (!from) return false;
  if (tx.type === 'transfer' && (from.type === 'credit' || from.type === 'loan')) return false; // a cash advance is never everyday
  // The same warning Quick Add shows: overdraft, below the kept buffer, or over the card's limit.
  if (tx.type !== 'income' && isOverdraftAssessable(from) && evaluatePaymentSafety({ account: from, amount: tx.amount, bills: env.data.bills }).status !== 'ok') return false;
  if (tx.type === 'transfer') {
    const to = env.data.accounts.find((a) => a.id === tx.toAccount);
    if (!to || ((to.type === 'credit' || to.type === 'loan') && tx.amount > to.balance)) return false; // pays more than is owed
  }
  return true;
}

/**
 * What the user typed about the thing being asked for now: the latest message, plus the
 * ones before it only while Nova was asking back ("which account?"). Never across a card,
 * so an earlier entry's account is not reused.
 */
export function recentWords(messages: { role: string; content?: unknown }[]): string {
  const out: string[] = [];
  for (let i = messages.length - 1; i >= 0 && out.length < 3; i--) {
    const { role, content } = messages[i];
    if (typeof content !== 'string') break;
    if (role === 'user') out.unshift(content);
    else if (content.includes(NOTE_MARK) || !content.trim().endsWith('?')) break;
  }
  return out.join('\n');
}

const NOT_DOLLARS = new Set(['k', 'm', 'tr', 'trieu', 'nghin', 'ngan', 'tram', 'ty', 'cu', 'hundred', 'thousand', 'million', 'grand', 'd', 'dong', 'vnd', 'euro', 'euros', 'eur', 'pounds', 'gbp', 'yen', 'cents', 'percent']);
/** The single amount in the text, or null when there is none, several, or it may not be plain dollars. */
export function onlyAmount(text: string): number | null {
  if (/[€£¥₫%]|-\s*\$?\d/.test(text)) return null;
  const hits = [...text.matchAll(/\d[\d,.]*/g)];
  if (hits.length !== 1) return null;
  const said = hits[0][0].replace(/[.,]+$/, '');
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(said)) return null;
  const before = text[hits[0].index - 1] ?? ' ';
  const after = text.slice(hits[0].index + hits[0][0].length);
  if (/[\p{L}/]/u.test(before) || /^[\p{L}/]/u.test(after) || NOT_DOLLARS.has(words(after).split(' ')[0])) return null;
  return Number(said.replace(/,/g, ''));
}

const OFTEN: Record<string, string[]> = {
  weekly: ['weekly', 'week', 'hang tuan', 'moi tuan'],
  biweekly: ['biweekly'],
  monthly: ['monthly', 'month', 'hang thang', 'moi thang'],
  quarterly: ['quarterly', 'quarter', 'hang quy', 'moi quy'],
  yearly: ['yearly', 'year', 'annual', 'annually', 'hang nam', 'moi nam'],
};
const says = (text: string, list: string[]) => list.some((w) => saysPhrase(text, w));

/** Someone the user shares money with, or a group tab, is mentioned: maybe not a plain entry. */
function namesOthers(text: string, env: ActionEnv): boolean {
  const said = text.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const people = [...env.contacts.map((x) => x.name), ...env.fundings.flatMap((f) => f.participants.filter((p) => !p.isMe).map((p) => p.name))].flatMap((n) => n.split(/\s+/)).filter((w) => w.length > 1);
  const tabs = env.fundings.filter((f) => !f.closed).flatMap((f) => f.description.split(/\s+/)).filter((w) => w.length > 3);
  // Accents count here: "ăn" (eat) is not the friend "An", while "binh" is Bình.
  return [...people, ...tabs].some((w) => said.includes(w.toLowerCase()) || said.includes(fold(w)));
}

/** Every detail of the plan was really typed by the user (or is their usual category), not filled in by the AI. */
export function saidByUser(plan: ActionPlan, text: string, env: ActionEnv): boolean {
  const body = plan.request.body as Transaction & Subscription;
  /** The words that name this account, and only this one. */
  const nameSaid = (id: string | undefined): string | null => {
    const name = env.data.accounts.find((a) => a.id === id)?.name;
    if (!name) return null;
    return [name, ...name.split(/\s+/)].find((w) => {
      if (words(w).length < 3 || !saysPhrase(text, w)) return false;
      try { return accountOf(makeCtx(env), w).id === id; } catch (e) { if (e instanceof PlanError) return false; throw e; }
    }) ?? null;
  };
  if (onlyAmount(text) !== body.amount || namesOthers(text, env)) return false;
  const account = nameSaid(body.account);

  if (plan.tool === 'transfer_money') {
    const to = nameSaid(body.toAccount);
    if (!account || !to || !saysDate(text, body.date, env.now)) return false;
    // Which way: "from A to B", "B from A" or "A … B" — never against a from / to that was said.
    const t = ` ${words(text)} `;
    const after = (name: string, list: string[]) => list.some((w) => t.includes(` ${w} ${words(name)} `) || t.includes(` ${w} my ${words(name)} `));
    const into = ['to', 'into', 'sang', 'qua', 'vao', 'den'], out = ['from', 'tu'];
    if (after(account, into) || after(to, out)) return false;
    return after(account, out) || t.indexOf(` ${words(account)} `) < t.indexOf(` ${words(to)} `);
  }

  const sub = plan.tool === 'save_subscription';
  if (sub ? !!body.account && !account : !account) return false;
  if (sub) {
    const often = Object.keys(OFTEN).filter((f) => says(text, OFTEN[f]));
    if (often.length !== 1 || often[0] !== body.frequency || says(text, ['every other', 'every two', 'every three', 'every six', 'trial']) || body.notes || !body.isActive) return false;
  }
  if (body.tags?.some((x) => !saysPhrase(text, x))) return false;
  const label = sub ? body.merchant : body.description;
  if (!words(label).split(' ').every((w) => saysPhrase(text, w))) return false;
  const type = body.type === 'income' ? 'income' : 'expense';
  if (!saysPhrase(text, body.category) && pastCategoryFor(label, type, env.data.transactions, categoriesOf(env, type)) !== body.category) return false;
  return saysDate(text, sub ? body.startDate : body.date, env.now);
}
