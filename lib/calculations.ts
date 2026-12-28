import type {
  Account, Transaction, Bill, Budget, Loan, Split, Goal, PaycheckEntry, TaxSettings,
  BudgetBucket, CategoryBucketMap, NetWorthSnapshot, Funding,
} from '@/types';
import { mergePaymentSplits } from './paymentSplit';
import { BUDGET_BUCKETS, DEFAULT_CATEGORY_BUCKETS, DEFAULT_BUCKET_TARGETS } from '@/types';

// ── Net Worth ─────────────────────────────────────────────────────────────────

export function calcTraditionalNetWorth(accounts: Account[]): number {
  return accounts.reduce(
    (sum, a) => sum + (a.type === 'credit' || a.type === 'loan' ? -a.balance : a.balance),
    0
  );
}

export function calcLiquidNetWorth(accounts: Account[]): number {
  return accounts.reduce(
    (sum, a) => sum + (a.type === 'credit' ? -a.balance : a.type === 'loan' ? 0 : a.balance),
    0
  );
}

export function calcTotalAssets(accounts: Account[]): number {
  return accounts
    .filter((a) => a.type !== 'credit' && a.type !== 'loan')
    .reduce((s, a) => s + a.balance, 0);
}

export function calcTotalDebt(accounts: Account[]): number {
  return accounts
    .filter((a) => (a.type === 'credit' || a.type === 'loan') && a.balance > 0)
    .reduce((s, a) => s + a.balance, 0);
}

export function calcLiquidSavings(accounts: Account[]): number {
  return accounts
    .filter((a) => a.type === 'checking' || a.type === 'savings' || a.type === 'cash')
    .reduce((s, a) => s + a.balance, 0);
}

// ── Funding pools held for others ───────────────────────────────────────────────
// Cash a Funding pool holds on behalf of OTHER people sits in one of the user's
// accounts but isn't theirs, so it's subtracted from net worth / assets / savings.
// It's read from each OPEN pool's own figures, not re-derived from ledger rows
// (rows booked against a different account, or a re-pointed holding account,
// made that drift): what's left in the pool (contributed − spent, floored at 0)
// split in proportion to who put it in, so others own others ÷ total of it.
// A closed pool is settled — any leftover counts as the user's.
// Real pools hold it in `poolAccountId`; a legacy virtual pool with an upfront
// others'-contribution row (`contributionTxId`) holds it in `account`. Other
// virtual pools are just a budget — no cash is held, so nothing is subtracted.
export function calcFundingHeldByAccount(fundings: Funding[]): Record<string, number> {
  const held: Record<string, number> = {};
  for (const f of fundings) {
    if (f.closed) continue;
    const account = f.kind === 'real' ? f.poolAccountId : f.contributionTxId ? f.account : '';
    if (!account) continue;
    const total = f.totalContributed;
    const others = (f.participants ?? []).filter((p) => !p.isMe).reduce((s, p) => s + (p.contributed || 0), 0);
    const remaining = total - f.spent;
    if (!(total > 0) || !(others > 0) || !(remaining > 0)) continue;
    const share = roundCents(remaining * Math.min(1, others / total));
    if (share > 0) held[account] = roundCents((held[account] ?? 0) + share);
  }
  return held;
}

export function calcFundingHeld(fundings: Funding[]): number {
  return roundCents(Object.values(calcFundingHeldByAccount(fundings)).reduce((s, n) => s + n, 0));
}

// ── Net worth: one definition, history and forecast ──────────────────────────
// 'total' = every account (loans count as debt); 'liquid' = the "exclude loans"
// setting. Both net out cash held for others in funding pools.
export type NetWorthBasis = 'total' | 'liquid';

/** The headline net worth. Home (hero, chart, forecast) and Accounts all use this. */
export function calcNetWorth(accounts: Account[], fundings: Funding[], basis: NetWorthBasis): number {
  const raw = basis === 'liquid' ? calcLiquidNetWorth(accounts) : calcTraditionalNetWorth(accounts);
  return roundCents(raw - calcFundingHeld(fundings));
}

/**
 * How one ledger row moves net worth. Income/expense move it on both bases.
 * Transfers are internal (checking → card, checking → savings) EXCEPT on the
 * liquid basis, where loans are invisible: paying principal into a loan account
 * lowers liquid net worth, and money drawn out of a loan raises it. (Loan
 * payments are an interest `expense` + a principal `transfer` — lib/loanPayments.)
 */
function netWorthEffect(tx: Transaction, loanIds: Set<string>, basis: NetWorthBasis): number {
  if (tx.type === 'income') return tx.amount;
  if (tx.type === 'expense') return -tx.amount;
  if (basis === 'liquid' && tx.type === 'transfer') {
    const intoLoan = !!tx.toAccount && loanIds.has(tx.toAccount);
    const fromLoan = !!tx.account && loanIds.has(tx.account);
    if (intoLoan && !fromLoan) return -tx.amount;
    if (fromLoan && !intoLoan) return tx.amount;
  }
  return 0;
}

function loanIdSet(accounts: Account[]): Set<string> {
  return new Set(accounts.filter((a) => a.type === 'loan').map((a) => a.id));
}

/** Net-worth change per YYYY-MM caused by recorded transactions. */
export function calcMonthlyNetWorthFlows(
  transactions: Transaction[],
  accounts: Account[],
  basis: NetWorthBasis,
): Map<string, number> {
  const loanIds = loanIdSet(accounts);
  const flows = new Map<string, number>();
  for (const tx of transactions) {
    if (!tx.date) continue;
    const effect = netWorthEffect(tx, loanIds, basis);
    if (effect === 0) continue;
    const key = tx.date.slice(0, 7);
    flows.set(key, (flows.get(key) ?? 0) + effect);
  }
  return flows;
}

function shiftMonthKey(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** A saved snapshot's value on `basis`. Rows saved before both values were stored
 *  only carry the headline figure, which is assumed to be on the current basis. */
export function snapshotValue(s: NetWorthSnapshot, basis: NetWorthBasis): number {
  const v = basis === 'liquid' ? s.liquid : s.total;
  return typeof v === 'number' ? v : s.netWorth;
}

export type NetWorthPointKind = 'actual' | 'estimated' | 'live';
export type NetWorthSeriesPoint = { month: string; netWorth: number; kind: NetWorthPointKind };

/**
 * Month-by-month net worth ending at TODAY's live value (so the chart always
 * agrees with the headline). A month with a saved snapshot is 'actual'; a month
 * without one is 'estimated' by walking recorded transactions back from the next
 * known point. Estimates can't see manual balance edits or investment price moves,
 * which is why each walk re-anchors on the nearest real snapshot.
 */
export function buildNetWorthSeries(opts: {
  liveNetWorth: number;
  transactions: Transaction[];
  accounts: Account[];
  snapshots: NetWorthSnapshot[];
  basis: NetWorthBasis;
  now: Date;
  monthsBack?: number;
}): NetWorthSeriesPoint[] {
  const { liveNetWorth, transactions, accounts, snapshots, basis, now, monthsBack = 12 } = opts;
  const current = monthKeyOf(now);
  const byMonth = new Map<string, NetWorthSnapshot>();
  for (const s of snapshots) if (s.month) byMonth.set(s.month, s); // later rows win (dup appends)

  let earliest = current;
  for (const tx of transactions) if (tx.date && tx.date.slice(0, 7) < earliest) earliest = tx.date.slice(0, 7);
  for (const m of byMonth.keys()) if (m < earliest) earliest = m;
  const oldestShown = shiftMonthKey(current, -(monthsBack - 1));
  const start = earliest > oldestShown ? earliest : oldestShown;

  const flows = calcMonthlyNetWorthFlows(transactions, accounts, basis);
  const points: NetWorthSeriesPoint[] = [{ month: current, netWorth: roundCents(liveNetWorth), kind: 'live' }];
  let running = liveNetWorth;
  for (let m = shiftMonthKey(current, -1); m >= start; m = shiftMonthKey(m, -1)) {
    // Net worth at the end of m = (end of m+1) − what m+1's transactions changed.
    running -= flows.get(shiftMonthKey(m, 1)) ?? 0;
    const snap = byMonth.get(m);
    if (snap) {
      running = snapshotValue(snap, basis);
      points.push({ month: m, netWorth: roundCents(running), kind: 'actual' });
    } else {
      points.push({ month: m, netWorth: roundCents(running), kind: 'estimated' });
    }
  }
  return points.reverse();
}

export type NetWorthForecast = {
  /** Projected net worth at the end of each of the next N months. */
  values: number[];
  /** Typical monthly change before any loan payoff cap. */
  monthlyChange: number;
  /** Complete months of activity the average is built from. */
  basedOnMonths: number;
};

/**
 * Cash-flow forecast: today's net worth plus your typical monthly net flow
 * (income − expenses, averaged over recent complete months that had activity).
 * On the liquid basis the average principal you pay into loans is also deducted,
 * but only until the loans are paid off. Linear in dollars, so it behaves the same
 * whether net worth is positive, tiny or negative — unlike the old compounding of
 * an average % change. Returns null with fewer than 2 active months.
 */
export function calcCashFlowProjection(opts: {
  liveNetWorth: number;
  transactions: Transaction[];
  accounts: Account[];
  basis: NetWorthBasis;
  now: Date;
  months?: number;
  windowMonths?: number;
}): NetWorthForecast | null {
  const { liveNetWorth, transactions, accounts, basis, now, months = 6, windowMonths = 6 } = opts;
  const current = monthKeyOf(now);
  const window = new Set(Array.from({ length: windowMonths }, (_, i) => shiftMonthKey(current, -(i + 1))));
  const loanIds = loanIdSet(accounts);

  const savings = new Map<string, number>();   // income − expense
  const principal = new Map<string, number>(); // net paid into loans (liquid basis only)
  for (const tx of transactions) {
    const m = tx.date?.slice(0, 7);
    if (!m || !window.has(m)) continue;
    if (tx.type === 'income' || tx.type === 'expense') {
      savings.set(m, (savings.get(m) ?? 0) + netWorthEffect(tx, loanIds, 'total'));
    } else if (basis === 'liquid') {
      const effect = netWorthEffect(tx, loanIds, 'liquid');
      if (effect !== 0) principal.set(m, (principal.get(m) ?? 0) - effect);
    }
  }
  const active = [...savings.keys()];
  if (active.length < 2) return null;
  const avgSavings = active.reduce((s, m) => s + (savings.get(m) ?? 0), 0) / active.length;
  const avgPrincipal = Math.max(0, active.reduce((s, m) => s + (principal.get(m) ?? 0), 0) / active.length);

  let remainingLoans = basis === 'liquid'
    ? accounts.filter((a) => a.type === 'loan' && a.balance > 0).reduce((s, a) => s + a.balance, 0)
    : 0;
  let value = liveNetWorth;
  const values: number[] = [];
  for (let i = 0; i < months; i++) {
    const paid = Math.min(avgPrincipal, remainingLoans);
    remainingLoans -= paid;
    value += avgSavings - paid;
    values.push(roundCents(value));
  }
  return { values, monthlyChange: roundCents(avgSavings - (basis === 'liquid' ? avgPrincipal : 0)), basedOnMonths: active.length };
}

// ── Cash Flow ─────────────────────────────────────────────────────────────────

export function calcMonthIncome(transactions: Transaction[], monthKey: string): number {
  return transactions
    .filter((t) => t.type === 'income' && t.date.startsWith(monthKey))
    .reduce((s, t) => s + t.amount, 0);
}

export function calcMonthExpense(transactions: Transaction[], monthKey: string): number {
  return transactions
    .filter((t) => t.type === 'expense' && t.date.startsWith(monthKey))
    .reduce((s, t) => s + t.amount, 0);
}

export function calcSavingsRate(income: number, spending: number): number {
  if (income <= 0) return 0;
  return Math.max(0, ((income - spending) / income) * 100);
}

// Spendable cash on hand RIGHT NOW: the liquid balance you can actually draw on
// today. Only deposit accounts that hold spendable money count (checking). Savings
// is treated as money set aside, and credit/loan/investment are never spendable
// cash. Because account balances already reflect every deposit and withdrawal,
// this is the correct, point-in-time basis for "safe to spend" — it doesn't matter
// whether your paycheck landed yet or how much carried over from last month.
export function calcSpendableCash(accounts: Account[]): number {
  return accounts
    .filter((a) => a.type === 'checking')
    .reduce((s, a) => s + a.balance, 0);
}

// Money left to spend for the REST of the month: the spendable cash you have on
// hand minus the bills still due before month-end. Basing this on the real
// account balance (not just this month's income) fixes the old model, which read
// near-zero early in the month before payday and ignored carried-over cash. Can
// go negative when bills exceed your cash — we surface that shortfall instead of
// flooring at 0. Pair with `calcSafeToSpendDaily` to turn it into a daily allowance.
export function calcSafeToSpend(spendableCash: number, billsDue: number): number {
  return roundCents(spendableCash - billsDue);
}

// Forward-looking daily allowance: spread the money left to spend evenly across
// the days remaining in the month (today included, so `daysRemaining` is never
// 0). This is what makes "safe to spend" actionable — it answers "how much can I
// spend today and still cover the rest of the month" rather than restating
// income − spending (which savings rate and net cash flow already cover). When
// already overspent (leftToSpend < 0) there's no allowance to give, so we return
// the shortfall unchanged for the caller to surface as-is.
export function calcSafeToSpendDaily(leftToSpend: number, daysRemaining: number): number {
  if (leftToSpend < 0) return leftToSpend;
  if (daysRemaining <= 0) return roundCents(leftToSpend);
  return roundCents(leftToSpend / daysRemaining);
}

// Cash-basis spending for "safe to spend": the real money that left (or is
// leaving) your bank this month. Two kinds count:
//   1. Expenses paid from a cash/deposit account (checking, savings, cash, etc.)
//   2. Payments toward debt — transfers INTO a credit or loan account.
// Purchases CHARGED to a card are deliberately NOT counted here: no cash has
// left yet, so they only reduce safe-to-spend when you actually pay the card.
// This is what keeps a card purchase and its later payoff from being counted
// twice. (Accrual-style metrics like savings rate still use calcMonthExpense,
// which counts the charge when it's incurred — that's a separate concept.)
export function calcMonthCashSpending(
  transactions: Transaction[],
  accounts: Account[],
  monthKey: string,
): number {
  const debtIds = new Set(
    accounts.filter((a) => a.type === 'credit' || a.type === 'loan').map((a) => a.id),
  );
  return transactions.reduce((sum, t) => {
    if (!t.date.startsWith(monthKey)) return sum;
    if (t.type === 'expense' && !debtIds.has(t.account)) return roundCents(sum + t.amount);
    if (t.type === 'transfer' && t.toAccount && debtIds.has(t.toAccount)) return roundCents(sum + t.amount);
    return sum;
  }, 0);
}

export function pctChange(current: number, prev: number): number | null {
  if (prev === 0) return null;
  // Divide by |prev| so the sign is the real direction even from a negative base
  // (net worth −60k → −100M used to read "+166,000%", i.e. an improvement).
  return ((current - prev) / Math.abs(prev)) * 100;
}

// ── Prediction readiness ───────────────────────────────────────────────────────
// Forward-looking features (net-worth projection, projected month-end spend,
// budget reallocation) are only trustworthy once there's enough history — a
// run-rate or trend built on 1–2 months is mostly noise. We gate those behind a
// minimum number of DISTINCT calendar months that have real income/expense
// activity, and surface a "gathering data" state until then.
export const MIN_PREDICTION_MONTHS = 3;

// Distinct YYYY-MM that have at least one income or expense transaction. Transfers
// don't count (they move money around, they aren't earning/spending activity).
export function calcActivityMonths(transactions: Transaction[]): number {
  const months = new Set<string>();
  for (const t of transactions) {
    if ((t.type === 'income' || t.type === 'expense') && t.date) months.add(t.date.slice(0, 7));
  }
  return months.size;
}

export interface PredictionReadiness {
  months: number;       // distinct active months of history so far
  ready: boolean;       // months >= the required minimum
  monthsNeeded: number; // months still needed before predictions unlock (0 when ready)
  required: number;     // the threshold used
}

export function calcPredictionReadiness(
  transactions: Transaction[],
  minMonths: number = MIN_PREDICTION_MONTHS,
): PredictionReadiness {
  const months = calcActivityMonths(transactions);
  return { months, ready: months >= minMonths, monthsNeeded: Math.max(0, minMonths - months), required: minMonths };
}

// ── Budget ────────────────────────────────────────────────────────────────────

export function normalizeMonthlyBudget(amount: number, period: 'monthly' | 'weekly' | 'yearly'): number {
  if (period === 'monthly') return amount;
  if (period === 'weekly') return amount * 4.33;
  return amount / 12;
}

// ── Budget Rollover ───────────────────────────────────────────────────────────
// The budget cap stays FIXED. Only last month's OVERSPEND carries forward, and
// it adds to this month's usage (the "used" side of the bar) — never to the cap.
//   rolledOverDeficit = max(0, prevMonthSpend − baseBudget)
//
//   • Underspending (a surplus) does NOT roll over — a new month starts at 0 used.
//   • A category with no prior-month spend (e.g. a brand-new budget) carries
//     nothing, since prevMonthSpend ≤ baseBudget ⇒ deficit = 0.
export function calcRolloverDeficit(baseBudget: number, prevMonthSpend: number): number {
  return Math.max(0, prevMonthSpend - baseBudget);
}

// Effective usage this month = actual spend + deficit carried over from last
// month. The cap is unchanged; only the "used" side grows by the overspend.
export function calcEffectiveSpent(spent: number, rolledOverDeficit: number): number {
  return spent + rolledOverDeficit;
}

// ── Stale Savings ─────────────────────────────────────────────────────────────
// Finds the savings account that has gone longest without a deposit (money coming
// IN). A "deposit" is an income transaction posted to the account, or a transfer
// whose destination is the account. An account that has never received a deposit
// falls back to its creation date, so a long-dormant account still surfaces. The
// most stale account is returned so the dashboard can nudge "this hasn't grown in
// a while". Returns null when there are no savings accounts.
export interface StaleSavings {
  account: Account;
  lastDeposit: string | null; // YYYY-MM-DD of the last money-in, or null if never
  daysSince: number;          // days since last deposit (or since account creation)
}

export function calcLongestUntouchedSavings(
  accounts: Account[],
  transactions: Transaction[],
  today: Date = new Date(),
): StaleSavings | null {
  const savings = accounts.filter((a) => a.type === 'savings');
  if (savings.length === 0) return null;

  const lastDepositByAccount = new Map<string, string>();
  for (const t of transactions) {
    const into =
      t.type === 'income' ? t.account :
      t.type === 'transfer' && t.toAccount ? t.toAccount :
      null;
    if (!into) continue;
    const prev = lastDepositByAccount.get(into);
    if (!prev || t.date > prev) lastDepositByAccount.set(into, t.date);
  }

  const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  let worst: StaleSavings | null = null;
  for (const account of savings) {
    const lastDeposit = lastDepositByAccount.get(account.id) ?? null;
    const since = lastDeposit ?? account.createdAt?.slice(0, 10) ?? null;
    const daysSince = since
      ? Math.max(0, Math.round((todayMid - new Date(since + 'T00:00:00').getTime()) / 86400000))
      : 0;
    if (!worst || daysSince > worst.daysSince) {
      worst = { account, lastDeposit, daysSince };
    }
  }
  return worst;
}

// ── Loan amortization / payoff ────────────────────────────────────────────────
// Standard fixed-payment amortization. Given the current balance, APR and the
// scheduled monthly payment, derive how long until the loan is paid off and how
// much interest that costs from today forward. The monthly rate is APR/12. A
// payment that doesn't even cover the first month's interest never amortizes
// (`amortizes=false`, `months=null`) — we surface that instead of pretending.
export interface LoanPayoff {
  /** Whole months until paid off, or null when the payment can't amortize it. */
  months: number | null;
  /** Total interest paid from now until payoff (estimate; 0 at 0% APR). */
  totalInterest: number;
  /** First-month interest = balance × monthly rate. The payment floor to amortize. */
  monthlyInterest: number;
  /** True when the scheduled payment is large enough to eventually clear the loan. */
  amortizes: boolean;
  /** Months added to `today` for the payoff month (YYYY-MM), or null. */
  payoffMonth: string | null;
}

export function calcLoanPayoff(
  balance: number,
  apr: number,
  monthlyPayment: number,
  today: Date = new Date(),
): LoanPayoff {
  const owed = Math.max(0, balance);
  const empty: LoanPayoff = { months: null, totalInterest: 0, monthlyInterest: 0, amortizes: false, payoffMonth: null };
  if (owed === 0) return { months: 0, totalInterest: 0, monthlyInterest: 0, amortizes: true, payoffMonth: null };
  if (!(monthlyPayment > 0)) return empty;

  const r = (apr || 0) / 100 / 12;
  if (r <= 0) {
    const months = Math.ceil(owed / monthlyPayment);
    return { months, totalInterest: 0, monthlyInterest: 0, amortizes: true, payoffMonth: addMonthsKey(today, months) };
  }

  const monthlyInterest = roundCents(owed * r);
  if (monthlyPayment <= monthlyInterest) {
    // Payment never dents principal — interest-only or worse.
    return { ...empty, monthlyInterest };
  }

  const months = Math.ceil(-Math.log(1 - (owed * r) / monthlyPayment) / Math.log(1 + r));
  // Interest = sum of payments − principal. The final payment is usually smaller,
  // so this slightly over-estimates; close enough for guidance.
  const totalInterest = roundCents(monthlyPayment * months - owed);
  return { months, totalInterest, monthlyInterest, amortizes: true, payoffMonth: addMonthsKey(today, months) };
}

// Impact of paying `extra` more each month: how many months sooner the loan is
// cleared and how much interest that saves vs the scheduled payment. Returns null
// when there's nothing to compare (no balance, base payment can't amortize, or no
// extra). Powers the "pay extra when…" advisor.
export interface LoanExtraImpact {
  monthsSaved: number;
  interestSaved: number;
  newMonths: number;
}

export function calcLoanExtraPaymentImpact(
  balance: number,
  apr: number,
  monthlyPayment: number,
  extra: number,
  today: Date = new Date(),
): LoanExtraImpact | null {
  if (!(balance > 0) || !(extra > 0)) return null;
  const base = calcLoanPayoff(balance, apr, monthlyPayment, today);
  const boosted = calcLoanPayoff(balance, apr, monthlyPayment + extra, today);
  if (!base.amortizes || base.months === null || !boosted.amortizes || boosted.months === null) return null;
  return {
    monthsSaved: base.months - boosted.months,
    interestSaved: roundCents(base.totalInterest - boosted.totalInterest),
    newMonths: boosted.months,
  };
}

// Helper: YYYY-MM `months` after `from`.
function addMonthsKey(from: Date, months: number): string {
  const d = new Date(from.getFullYear(), from.getMonth() + months, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Split a single loan payment into its interest and principal parts. Interest is
// the real cost (this month's balance × monthly rate); the rest pays down the
// balance. This is what lets a loan payment be booked as interest = expense +
// principal = balance reduction. A payment that can't even cover the interest is
// all interest (no principal). Principal never exceeds the remaining balance.
export interface LoanPaymentSplit {
  interest: number;
  principal: number;
}

export function calcLoanPaymentSplit(balance: number, apr: number, payment: number): LoanPaymentSplit {
  const owed = Math.max(0, balance);
  const pay = roundCents(Math.max(0, payment));
  if (pay === 0 || owed === 0) return { interest: 0, principal: roundCents(Math.min(pay, owed)) };
  const r = (apr || 0) / 100 / 12;
  const interest = r > 0 ? roundCents(owed * r) : 0;
  if (interest >= pay) return { interest: pay, principal: 0 };
  const principal = roundCents(Math.min(pay - interest, owed));
  return { interest, principal };
}

// ── Spending Pace / Velocity ──────────────────────────────────────────────────
// Extrapolates current spending rate to project end-of-month total.
// Formula: projected = (spent / daysElapsed) × daysInMonth
export function calcProjectedSpend(spent: number, daysElapsed: number, daysInMonth: number): number {
  if (daysElapsed <= 0) return 0;
  return (spent / daysElapsed) * daysInMonth;
}

export type SpendingPaceItem = {
  category: string;
  budget: number;
  spent: number;
  projected: number;
  pace: number;          // daily spend rate
  status: 'over' | 'atRisk' | 'onTrack';
  overshootAmt: number;  // projected - budget (0 if onTrack/over)
};

// `rolloverDeficit` carries last month's overspend per category (pass {} or omit
// when budget rollover is off). It adds to BOTH the effective "used" amount and
// the projection as a FLAT carryover — it is not part of this month's daily rate,
// so `pace` and the rate-based extrapolation stay derived from the actual spend.
// Without this a rolled-over category already over budget would wrongly report
// `onTrack` because the carried deficit was ignored entirely.
export function calcSpendingPace(
  budgets: Budget[],
  categorySpend: Record<string, number>,
  daysElapsed: number,
  daysInMonth: number,
  rolloverDeficit: Record<string, number> = {},
): SpendingPaceItem[] {
  return budgets.map((b) => {
    const budget = normalizeMonthlyBudget(b.amount, b.period);
    const rawSpent = categorySpend[b.category] ?? 0;
    const deficit = rolloverDeficit[b.category] ?? 0;
    const spent = calcEffectiveSpent(rawSpent, deficit);
    const projected = calcProjectedSpend(rawSpent, daysElapsed, daysInMonth) + deficit;
    const pace = daysElapsed > 0 ? rawSpent / daysElapsed : 0;
    const status: SpendingPaceItem['status'] =
      spent > budget ? 'over' :
      projected > budget ? 'atRisk' :
      'onTrack';
    const overshootAmt = status === 'atRisk' ? projected - budget : 0;
    return { category: b.category, budget, spent, projected, pace, status, overshootAmt };
  });
}

// ── Emergency Fund ────────────────────────────────────────────────────────────

export function calcAvgMonthlyExpense(monthlySums: number[]): number {
  if (monthlySums.length === 0) return 0;
  return monthlySums.reduce((s, v) => s + v, 0) / monthlySums.length;
}

export function calcEmergencyFundMonths(liquidSavings: number, avgMonthlyExpense: number): number {
  if (avgMonthlyExpense <= 0) return 0;
  return liquidSavings / avgMonthlyExpense;
}

// ── Health Score Components ───────────────────────────────────────────────────
// 6-factor weighted composite (total 100 pts):
//   Savings Rate           25
//   Emergency Fund         20
//   Budget Adherence       15
//   Debt-to-Income         20
//   Net Worth Trend        10
//   Spending Volatility    10

export function calcSavingsRateScore(savingsRate: number): number {
  if (savingsRate >= 25) return 25;
  if (savingsRate >= 20) return 22;
  if (savingsRate >= 15) return 18;
  if (savingsRate >= 10) return 14;
  if (savingsRate >= 5)  return 9;
  if (savingsRate > 0)   return 4;
  return 0;
}

export function calcEmergencyScore(months: number): number {
  if (months >= 6)   return 20;
  if (months >= 4)   return 16;
  if (months >= 3)   return 13;
  if (months >= 2)   return 9;
  if (months >= 1)   return 6;
  if (months >= 0.5) return 3;
  return 0;
}

export function calcBudgetScore(budgetCount: number, overBudgetCount: number): number {
  if (budgetCount === 0) return 7; // neutral mid-score when user has no budgets defined
  const adherence = (budgetCount - overBudgetCount) / budgetCount;
  if (adherence >= 1)    return 15;
  if (adherence >= 0.8)  return 12;
  if (adherence >= 0.6)  return 9;
  if (adherence >= 0.4)  return 6;
  if (adherence >= 0.2)  return 3;
  return 0;
}

/**
 * Debt-to-Income ratio: total outstanding debt ÷ annualized monthly income.
 * Replaces debt-to-asset (which exploded to absurd values when assets ≈ 0).
 *
 *   dti = totalDebt / (avgMonthlyIncome * 12)
 *
 *   0     → no debt, full credit
 *   ≤0.36 → healthy (mortgage-rule threshold)
 *   ≤1.0  → moderate
 *   ≤2.0  → stretched
 *   ≤3.0  → high stress
 *   >3.0  → critical
 */
export function calcDebtToIncomeScore(dti: number): number {
  if (dti <= 0)    return 20;
  if (dti <= 0.36) return 18;
  if (dti <= 0.6)  return 15;
  if (dti <= 1.0)  return 12;
  if (dti <= 1.5)  return 9;
  if (dti <= 2.0)  return 6;
  if (dti <= 3.0)  return 3;
  return 0;
}

/**
 * Net Worth Trend: average month-over-month % growth across the last 3 snapshots.
 * Pass `null` when there isn't enough history — returns the neutral midpoint.
 */
export function calcNetWorthTrendScore(avgMomPct: number | null): number {
  if (avgMomPct === null) return 5; // neutral when not enough history
  if (avgMomPct >= 3)    return 10;
  if (avgMomPct >= 1.5)  return 8;
  if (avgMomPct >= 0.5)  return 6;
  if (avgMomPct >= 0)    return 5;
  if (avgMomPct >= -1)   return 3;
  if (avgMomPct >= -3)   return 1;
  return 0;
}

/**
 * Spending Volatility: coefficient of variation (stddev / mean) over last 3 months.
 * Low CV = predictable spending = better budgeting capacity.
 * Pass `null` when mean ≤ 0 or insufficient data.
 */
export function calcSpendingVolatilityScore(cv: number | null): number {
  if (cv === null) return 5; // neutral
  if (cv <= 0.1)   return 10;
  if (cv <= 0.2)   return 8;
  if (cv <= 0.3)   return 6;
  if (cv <= 0.5)   return 4;
  if (cv <= 0.75)  return 2;
  return 0;
}

export function calcDebtToIncomeRatio(totalDebt: number, avgMonthlyIncome: number): number {
  if (avgMonthlyIncome <= 0) return totalDebt > 0 ? Infinity : 0;
  return totalDebt / (avgMonthlyIncome * 12);
}

export function calcAvgMomPct(values: number[]): number | null {
  // values: chronological net worth snapshots. Need ≥2 to compute one MoM change.
  if (values.length < 2) return null;
  const pcts: number[] = [];
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1];
    if (prev === 0) continue; // skip undefined-growth points
    pcts.push(((values[i] - prev) / Math.abs(prev)) * 100);
  }
  if (pcts.length === 0) return null;
  return pcts.reduce((s, v) => s + v, 0) / pcts.length;
}

export function calcCoefficientOfVariation(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  if (mean <= 0) return null;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance) / mean;
}

export function calcHealthGrade(score: number): string {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

/**
 * Credit Utilization factor (max 15 pts) — added as the 7th health-score factor.
 * Utilization is a top real-world score driver, so it earns its own weight here.
 * `null` (no card has a limit set / no revolving debt to manage) returns a
 * neutral-good 12, matching the "no data" convention of the other factors —
 * never penalizing a user who simply doesn't carry cards.
 */
export function calcCreditUtilizationScore(util: number | null): number {
  if (util === null) return 12;
  if (util <= 10)  return 15;
  if (util <= 20)  return 13;
  if (util <= 30)  return 11;
  if (util <= 50)  return 7;
  if (util <= 75)  return 4;
  if (util <= 90)  return 2;
  if (util <= 100) return 1;
  return 0;
}

// 7-factor weights, summing to 100. Credit Utilization now shares the "amounts
// owed" picture with Debt-to-Income (both trimmed from their old standalone
// weights to make room without inflating the debt emphasis).
export const HEALTH_WEIGHTS = {
  savings: 22, emergency: 18, credit: 15, dti: 15, budget: 12, trend: 9, volatility: 9,
} as const;

export type HealthScoreBreakdown = {
  savings: number; emergency: number; credit: number; dti: number; budget: number; trend: number; volatility: number;
};

/**
 * Composes the final 0–100 health score from the six existing sub-scores (each
 * passed in at its original max) plus credit utilization. The six are rescaled
 * from their old maxes to the new HEALTH_WEIGHTS via their quality ratio, credit
 * uses calcCreditUtilizationScore directly (its max already equals its weight).
 * The breakdown values are integers that sum EXACTLY to `score`, so the card can
 * show per-factor contributions that add up.
 */
export function composeHealthScore(parts: {
  savingsScore: number;     // 0..25
  emergencyScore: number;   // 0..20
  budgetScore: number;      // 0..15
  dtiScore: number;         // 0..20
  trendScore: number;       // 0..10
  volatilityScore: number;  // 0..10
  creditUtil: number | null;
}): { score: number; breakdown: HealthScoreBreakdown } {
  const w = HEALTH_WEIGHTS;
  const breakdown: HealthScoreBreakdown = {
    savings: Math.round((parts.savingsScore / 25) * w.savings),
    emergency: Math.round((parts.emergencyScore / 20) * w.emergency),
    credit: calcCreditUtilizationScore(parts.creditUtil),
    dti: Math.round((parts.dtiScore / 20) * w.dti),
    budget: Math.round((parts.budgetScore / 15) * w.budget),
    trend: Math.round((parts.trendScore / 10) * w.trend),
    volatility: Math.round((parts.volatilityScore / 10) * w.volatility),
  };
  const score =
    breakdown.savings + breakdown.emergency + breakdown.credit + breakdown.dti +
    breakdown.budget + breakdown.trend + breakdown.volatility;
  return { score, breakdown };
}

// ── Credit Utilization (Smart Credit Report) ──────────────────────────────────
// Credit utilization = balance owed ÷ credit limit. It's the heart of the
// "amounts owed" factor (~30% of a FICO score) and the single fastest lever a
// user controls. The widely-cited guidance: keep BOTH each card's utilization
// AND your overall (aggregate) utilization under 30%, with the best scores
// coming from under ~10%.
//
// A credit account's `balance` is what you OWE (positive). A negative balance
// means the bank owes you (you overpaid) → treated as 0% used. A missing/zero
// `creditLimit` means utilization is UNKNOWN (returns null) — we never invent a
// denominator, so the UI can prompt for the limit instead of charting a fake 0%.

export const CREDIT_UTIL_TARGET = 30; // classic "keep it under 30%" cap
export const CREDIT_UTIL_IDEAL = 10;  // best-score target

export type CreditUtilStatus = 'excellent' | 'good' | 'fair' | 'high' | 'maxed' | 'over';

// Utilization as a percentage (0 = nothing owed). `null` when the limit is
// unknown (≤ 0) so callers can prompt for it.
export function creditUtilization(balance: number, limit: number): number | null {
  if (!limit || limit <= 0) return null;
  const owed = Math.max(0, balance); // a credit (negative) balance is 0% used
  return roundCents((owed / limit) * 100);
}

// Maps a utilization % to a status band:
//   ≤10 excellent · ≤30 good (the classic cap) · ≤50 fair · <90 high · <100 maxed · >100 over
export function creditUtilStatus(util: number): CreditUtilStatus {
  if (util > 100) return 'over';
  if (util >= 90) return 'maxed';
  if (util > 50) return 'high';
  if (util > CREDIT_UTIL_TARGET) return 'fair';
  if (util > CREDIT_UTIL_IDEAL) return 'good';
  return 'excellent';
}

// True when utilization exceeds the recommended 30% cap — the "notice" trigger.
export function isOverCreditTarget(util: number): boolean {
  return util > CREDIT_UTIL_TARGET;
}

// Spending room left on a card = limit − owed (a credit balance counts as 0 owed).
// Can go negative if the balance is somehow over the limit.
export function availableCredit(balance: number, limit: number): number {
  return roundCents(limit - Math.max(0, balance));
}

// How much to pay down to bring a card's utilization to `targetPct`. 0 when
// already at/under the target (or when no limit is set).
export function calcPaydownToTarget(balance: number, limit: number, targetPct: number): number {
  if (!limit || limit <= 0) return 0;
  const owed = Math.max(0, balance);
  const targetBalance = (limit * targetPct) / 100;
  return Math.max(0, roundCents(owed - targetBalance));
}

export type CreditCardReport = {
  account: Account;
  util: number | null;          // null when no limit is set
  status: CreditUtilStatus | null;
  available: number | null;
  paydownToTarget: number;      // pay this much to reach 30%
  paydownToIdeal: number;       // pay this much to reach 10%
};

export type CreditReport = {
  cards: CreditCardReport[];
  totalBalance: number;         // owed across cards that HAVE a known limit
  totalLimit: number;
  totalAvailable: number;
  overallUtil: number | null;   // aggregate utilization; null when no limits set
  overallStatus: CreditUtilStatus | null;
  cardsOverTarget: number;      // cards above the 30% cap (incl. over limit)
  hasLimits: boolean;           // at least one card has a limit set
};

// Builds the full Smart Credit Report from the account list. Only credit-type
// accounts are considered. Aggregate utilization sums balances and limits across
// the cards that have a KNOWN limit (cards without one are excluded from the
// aggregate so they can't distort the denominator).
export function buildCreditReport(accounts: Account[]): CreditReport {
  let totalBalance = 0, totalLimit = 0, totalAvailable = 0, cardsOverTarget = 0;
  let hasLimits = false;

  const cards: CreditCardReport[] = accounts
    .filter((a) => a.type === 'credit')
    .map((account) => {
      const limit = account.creditLimit ?? 0;
      const util = creditUtilization(account.balance, limit);
      if (util !== null) {
        hasLimits = true;
        totalBalance = roundCents(totalBalance + Math.max(0, account.balance));
        totalLimit = roundCents(totalLimit + limit);
        totalAvailable = roundCents(totalAvailable + availableCredit(account.balance, limit));
        if (isOverCreditTarget(util)) cardsOverTarget++;
      }
      return {
        account,
        util,
        status: util === null ? null : creditUtilStatus(util),
        available: util === null ? null : availableCredit(account.balance, limit),
        paydownToTarget: calcPaydownToTarget(account.balance, limit, CREDIT_UTIL_TARGET),
        paydownToIdeal: calcPaydownToTarget(account.balance, limit, CREDIT_UTIL_IDEAL),
      };
    });

  const overallUtil = totalLimit > 0 ? roundCents((totalBalance / totalLimit) * 100) : null;
  return {
    cards,
    totalBalance,
    totalLimit,
    totalAvailable,
    overallUtil,
    overallStatus: overallUtil === null ? null : creditUtilStatus(overallUtil),
    cardsOverTarget,
    hasLimits,
  };
}

// Badge count: how many credit cards are above the recommended 30% cap (the
// "notice when over" signal surfaced on the Credit nav item).
export function calcCreditAlerts(accounts: Account[]): number {
  return buildCreditReport(accounts).cardsOverTarget;
}

// ── Smart Payment Allocation ──────────────────────────────────────────────────
// Given a fixed payment budget, distribute it across cards to maximize the
// immediate credit-score win rather than just chipping at one balance. Score
// damage is dominated by individual cards sitting above the 30% cap, so the
// allocation greedily ELIMINATES the most >30% spikes first (cheapest-to-fix
// first → most spikes cleared per dollar), then pushes cards toward the <10%
// "ideal" band, then applies any remainder to the largest remaining balance.

export type PaymentAllocation = {
  account: Account;
  owed: number;        // current balance owed (≥ 0)
  limit: number;
  payment: number;     // recommended payment toward this card
  utilBefore: number;  // % utilization now
  utilAfter: number;   // % utilization after the payment
  statusBefore: CreditUtilStatus;
  statusAfter: CreditUtilStatus;
};

export type PaymentPlan = {
  budget: number;
  allocations: PaymentAllocation[]; // cards receiving a payment, biggest first
  allCards: PaymentAllocation[];    // every eligible card (incl. zero-payment)
  totalPaid: number;                // sum of payments (≤ budget)
  leftover: number;                 // budget − totalPaid (when budget > total owed)
  spikesBefore: number;             // cards over the 30% cap before
  spikesAfter: number;              // cards over the 30% cap after
  overallUtilBefore: number | null;
  overallUtilAfter: number | null;
};

type Bucket = { account: Account; limit: number; owed: number; payment: number };

// Paydown still needed on a bucket to reach `pct`, accounting for any payment
// already allocated to it this pass.
function remainingPaydown(b: Bucket, pct: number): number {
  return calcPaydownToTarget(b.owed - b.payment, b.limit, pct);
}

export function allocateSmartPayment(accounts: Account[], budget: number): PaymentPlan {
  // Denominator for the aggregate mirrors buildCreditReport: every card with a
  // known limit counts toward total limit, even those carrying no balance.
  const limited = accounts.filter((a) => a.type === 'credit' && (a.creditLimit ?? 0) > 0);
  const totalLimit = limited.reduce((s, a) => roundCents(s + (a.creditLimit ?? 0)), 0);
  const totalOwedBefore = limited.reduce((s, a) => roundCents(s + Math.max(0, a.balance)), 0);

  // Only cards actually carrying a balance can receive a payment.
  const buckets: Bucket[] = limited
    .map((account) => ({ account, limit: account.creditLimit ?? 0, owed: Math.max(0, account.balance), payment: 0 }))
    .filter((b) => b.owed > 0);

  let remaining = Math.max(0, roundCents(budget));

  // Phase 1 — clear >30% spikes, cheapest fix first (maximize spikes eliminated).
  for (const b of [...buckets]
    .filter((b) => creditUtilization(b.owed, b.limit)! > CREDIT_UTIL_TARGET)
    .sort((a, b) => remainingPaydown(a, CREDIT_UTIL_TARGET) - remainingPaydown(b, CREDIT_UTIL_TARGET))) {
    if (remaining <= 0) break;
    const pay = Math.min(remainingPaydown(b, CREDIT_UTIL_TARGET), remaining);
    b.payment = roundCents(b.payment + pay);
    remaining = roundCents(remaining - pay);
  }

  // Phase 2 — push toward the <10% ideal, cheapest first (maximize cards reaching it).
  for (const b of [...buckets]
    .filter((b) => remainingPaydown(b, CREDIT_UTIL_IDEAL) > 0)
    .sort((a, b) => remainingPaydown(a, CREDIT_UTIL_IDEAL) - remainingPaydown(b, CREDIT_UTIL_IDEAL))) {
    if (remaining <= 0) break;
    const pay = Math.min(remainingPaydown(b, CREDIT_UTIL_IDEAL), remaining);
    b.payment = roundCents(b.payment + pay);
    remaining = roundCents(remaining - pay);
  }

  // Phase 3 — any leftover goes to the largest remaining balance (general paydown),
  // never exceeding what's actually owed on a card.
  for (const b of [...buckets].sort((a, b) => (b.owed - b.payment) - (a.owed - a.payment))) {
    if (remaining <= 0) break;
    const pay = Math.min(roundCents(b.owed - b.payment), remaining);
    b.payment = roundCents(b.payment + pay);
    remaining = roundCents(remaining - pay);
  }

  const toAllocation = (b: Bucket): PaymentAllocation => {
    const utilBefore = creditUtilization(b.owed, b.limit) ?? 0;
    const utilAfter = creditUtilization(b.owed - b.payment, b.limit) ?? 0;
    return {
      account: b.account, owed: b.owed, limit: b.limit, payment: b.payment,
      utilBefore, utilAfter,
      statusBefore: creditUtilStatus(utilBefore),
      statusAfter: creditUtilStatus(utilAfter),
    };
  };

  const allCards = buckets.map(toAllocation);
  const totalPaid = roundCents(buckets.reduce((s, b) => s + b.payment, 0));
  const totalOwedAfter = roundCents(totalOwedBefore - totalPaid);

  return {
    budget: roundCents(Math.max(0, budget)),
    allocations: allCards.filter((a) => a.payment > 0).sort((x, y) => y.payment - x.payment),
    allCards,
    totalPaid,
    leftover: Math.max(0, roundCents(Math.max(0, budget) - totalPaid)),
    spikesBefore: allCards.filter((a) => a.utilBefore > CREDIT_UTIL_TARGET).length,
    spikesAfter: allCards.filter((a) => a.utilAfter > CREDIT_UTIL_TARGET).length,
    overallUtilBefore: totalLimit > 0 ? roundCents((totalOwedBefore / totalLimit) * 100) : null,
    overallUtilAfter: totalLimit > 0 ? roundCents((totalOwedAfter / totalLimit) * 100) : null,
  };
}

// ── Predicted Income ──────────────────────────────────────────────────────────
// Forecast a normal month's income from the ledger so features can answer "how
// much can I afford?" without the user typing a number. Preference order:
//   1. Recurring paychecks — income rows that repeat (same source, steady amount,
//      regular cadence). Each source's monthly contribution is its average amount
//      scaled by how often it lands (≈30.44 ÷ median gap in days), so weekly,
//      biweekly, semimonthly and monthly paychecks all normalize to a month.
//   2. Average of the last 3 COMPLETE months (months with income only, so a gap
//      month doesn't drag the mean down).
//   3. The current partial month's income so far — last resort with sparse history.

export const INCOME_RECUR_MIN_OCCURRENCES = 3; // need ≥ this many deposits …
export const INCOME_RECUR_MIN_MONTHS = 2;      // … across ≥ this many distinct months …
export const INCOME_RECUR_AMOUNT_TOLERANCE = 1.5; // … with amounts this consistent (max/min) …
export const INCOME_RECUR_ACTIVE_DAYS = 45;    // … and the latest deposit within this window.
const DAYS_PER_MONTH = 30.44;

export type IncomeMethod = 'recurring' | 'average' | 'current' | 'none';

export type IncomeSource = {
  name: string;          // most common description for the recurring deposit
  monthlyAmount: number; // average deposit scaled to a month by its cadence
  cadenceDays: number;   // median days between deposits (≈7 weekly, ≈14 biweekly…)
  occurrences: number;   // how many deposits backed this estimate
};

export type PredictedIncome = {
  amount: number;        // forecast income for a normal month
  method: IncomeMethod;
  sources: IncomeSource[]; // populated only for the 'recurring' method
};

// Absolute whole-day distance between two YYYY-MM-DD dates (order-independent).
function daysBetween(a: string, b: string): number | null {
  const da = daysSinceDate(a, new Date(0));
  const db = daysSinceDate(b, new Date(0));
  if (da === null || db === null) return null;
  return Math.abs(da - db);
}

export function predictMonthlyIncome(
  transactions: Transaction[],
  today: Date = new Date(),
): PredictedIncome {
  // 1 — recurring paycheck detection (mirrors detectSubscriptions for income).
  const groups = new Map<string, Transaction[]>();
  for (const t of transactions) {
    if (t.type !== 'income' || t.amount <= 0) continue;
    const key = normalizeMerchant(t.description);
    if (!key) continue;
    let arr = groups.get(key);
    if (!arr) { arr = []; groups.set(key, arr); }
    arr.push(t);
  }

  const sources: IncomeSource[] = [];
  for (const txs of groups.values()) {
    if (txs.length < INCOME_RECUR_MIN_OCCURRENCES) continue;
    const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date));
    const months = new Set(sorted.map((t) => t.date.slice(0, 7)));
    if (months.size < INCOME_RECUR_MIN_MONTHS) continue;
    const amounts = sorted.map((t) => t.amount);
    const min = Math.min(...amounts), max = Math.max(...amounts);
    if (min <= 0 || max / min > INCOME_RECUR_AMOUNT_TOLERANCE) continue; // erratic → not a steady paycheck
    const lastDays = daysSinceDate(sorted[sorted.length - 1].date, today);
    if (lastDays === null || lastDays > INCOME_RECUR_ACTIVE_DAYS) continue; // stopped → don't project it forward

    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const g = daysBetween(sorted[i - 1].date, sorted[i].date);
      if (g !== null && g > 0) gaps.push(g);
    }
    if (gaps.length === 0) continue;
    gaps.sort((a, b) => a - b);
    const cadence = gaps[Math.floor(gaps.length / 2)]; // median gap → cadence
    const avgAmount = roundCents(amounts.reduce((s, x) => s + x, 0) / amounts.length);
    const perMonth = DAYS_PER_MONTH / Math.max(1, cadence);
    sources.push({
      name: mostCommonDescription(sorted),
      monthlyAmount: roundCents(avgAmount * perMonth),
      cadenceDays: cadence,
      occurrences: sorted.length,
    });
  }

  if (sources.length > 0) {
    sources.sort((a, b) => b.monthlyAmount - a.monthlyAmount);
    return {
      amount: roundCents(sources.reduce((s, x) => s + x.monthlyAmount, 0)),
      method: 'recurring',
      sources,
    };
  }

  // 2 — average of the last 3 complete months (ignoring zero-income months).
  const monthly = monthKeysBefore(today, 3).map((mk) => calcMonthIncome(transactions, mk));
  const withIncome = monthly.filter((m) => m > 0);
  if (withIncome.length > 0) {
    return {
      amount: roundCents(withIncome.reduce((s, x) => s + x, 0) / withIncome.length),
      method: 'average',
      sources: [],
    };
  }

  // 3 — current partial month so far.
  const curKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const cur = calcMonthIncome(transactions, curKey);
  if (cur > 0) return { amount: roundCents(cur), method: 'current', sources: [] };

  return { amount: 0, method: 'none', sources: [] };
}

// ── Suggested Credit-Card Payment Budget ──────────────────────────────────────
// Answers "how much should I throw at my cards this month?" from your actual
// money picture instead of a typed guess. The disposable cash for debt paydown is:
//
//   predicted income
//     − bills due this month (your share after splits)
//     − budgeted discretionary spending (monthly-normalized caps)
//     − outstanding 'borrowed' loans you owe back
//     + money owed TO you (unsettled 'lent' loans + split receivables)
//
// floored at 0, then capped at what you actually owe across cards (never suggest
// paying more than the balance). Feed the result into allocateSmartPayment to get
// the per-card split. Obligations tied to a specific credit card (a bill auto-
// charged to it, a loan drawn on it, a split fronted from it) are tracked in
// `cardLinked` so the UI can show that the card itself is the reason — that's the
// "include loans/splits related to the card" accuracy the estimate leans on.

export type CardPaymentBreakdown = {
  predictedIncome: number;
  incomeMethod: IncomeMethod;
  incomeSources: IncomeSource[];
  bills: number;          // your share of bills due this calendar month (subtracted)
  budgets: number;        // monthly-normalized budget caps (subtracted)
  loanRepayments: number; // outstanding 'borrowed' loans you owe (subtracted)
  incomingOwed: number;   // unsettled 'lent' loans + split receivables (added back)
  cardLinked: {           // the slice of the above that is tied to a credit card
    bills: number;
    loans: number;
    splits: number;
  };
  freeCash: number;       // income − bills − budgets − loans + incoming, floored at 0
  cardBalance: number;    // total currently owed across all credit cards
  suggested: number;      // min(freeCash, cardBalance) — what to hand the planner
};

// Active bills whose nextDue lands in the given month (overdue-earlier-this-month
// included). 'once' bills count only while still active.
function billsDueInMonth(bills: Bill[], monthKey: string, cardIds: Set<string>) {
  let total = 0;
  let cardLinked = 0;
  for (const b of bills) {
    if (!b.isActive) continue;
    if (!b.nextDue.startsWith(monthKey)) continue;
    const share = myBillShare(b);
    total = roundCents(total + share);
    if (cardIds.has(b.account)) cardLinked = roundCents(cardLinked + share);
  }
  return { total, cardLinked };
}

export function suggestCardPaymentBudget(input: {
  accounts: Account[];
  transactions: Transaction[];
  bills: Bill[];
  budgets: Budget[];
  loans: Loan[];
  splits: Split[];
  today?: Date;
}): CardPaymentBreakdown {
  const today = input.today ?? new Date();
  const monthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

  const cardIds = new Set(input.accounts.filter((a) => a.type === 'credit').map((a) => a.id));
  const cardBalance = roundCents(
    input.accounts
      .filter((a) => a.type === 'credit')
      .reduce((s, a) => s + Math.max(0, a.balance), 0),
  );

  const predicted = predictMonthlyIncome(input.transactions, today);

  const billsDue = billsDueInMonth(input.bills, monthKey, cardIds);

  const budgets = roundCents(
    input.budgets.reduce((s, b) => s + normalizeMonthlyBudget(b.amount, b.period), 0),
  );

  let loanRepayments = 0;
  let cardLinkedLoans = 0;
  for (const l of input.loans) {
    if (l.direction !== 'borrowed' || l.settled) continue;
    const owed = calcLoanRemaining(l.principal, l.repaidAmount);
    loanRepayments = roundCents(loanRepayments + owed);
    if (cardIds.has(l.account)) cardLinkedLoans = roundCents(cardLinkedLoans + owed);
  }

  let incomingOwed = 0;
  let cardLinkedSplits = 0;
  for (const l of input.loans) {
    if (l.direction !== 'lent' || l.settled) continue;
    incomingOwed = roundCents(incomingOwed + calcLoanRemaining(l.principal, l.repaidAmount));
  }
  for (const s of input.splits) {
    if (s.settled) continue;
    const owed = Math.max(0, roundCents(s.amount - (s.repaidAmount || 0)));
    incomingOwed = roundCents(incomingOwed + owed);
    if (cardIds.has(s.account)) cardLinkedSplits = roundCents(cardLinkedSplits + owed);
  }

  const freeCash = Math.max(
    0,
    roundCents(predicted.amount - billsDue.total - budgets - loanRepayments + incomingOwed),
  );
  const suggested = roundCents(Math.min(freeCash, cardBalance));

  return {
    predictedIncome: predicted.amount,
    incomeMethod: predicted.method,
    incomeSources: predicted.sources,
    bills: billsDue.total,
    budgets,
    loanRepayments,
    incomingOwed,
    cardLinked: { bills: billsDue.cardLinked, loans: cardLinkedLoans, splits: cardLinkedSplits },
    freeCash,
    cardBalance,
    suggested,
  };
}

// ── Automated Limit Increase Advisor ──────────────────────────────────────────
// A credit-limit increase dilutes utilization without spending a dollar — but
// only worth requesting on a card you've shown you can manage. We infer a "solid
// payment history" from the ledger (consistent payments toward the card) and, for
// high-utilization cards that pass, compute the limit to request to drop
// utilization to a healthy 15%.

export const LIMIT_ADVISOR_TARGET = 15; // healthy band to dilute utilization to

const SOLID_MIN_PAYMENTS = 3;        // ≥ this many payments toward the card …
const SOLID_MIN_MONTHS = 3;          // … spread across ≥ this many distinct months …
const HISTORY_WINDOW_MONTHS = 12;    // … within this lookback.

// A card payment in this app is a transfer INTO the card (toAccount === card.id),
// which reduces the owed balance. Charges (expenses on the card) are not payments.
export type CardPaymentHistory = {
  payments: number;          // payments toward the card within the window
  monthsWithPayment: number; // distinct YYYY-MM with at least one payment
  solid: boolean;            // consistent enough to justify asking for a bump
};

function isoDaysAgo(today: Date, months: number): string {
  const d = new Date(today.getFullYear(), today.getMonth() - months, today.getDate());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function assessCardPaymentHistory(
  card: Account,
  transactions: Transaction[],
  today: Date = new Date(),
): CardPaymentHistory {
  const cutoff = isoDaysAgo(today, HISTORY_WINDOW_MONTHS);
  const pays = transactions.filter(
    (t) => t.type === 'transfer' && t.toAccount === card.id && t.amount > 0 && t.date >= cutoff,
  );
  const months = new Set(pays.map((t) => t.date.slice(0, 7)));
  return {
    payments: pays.length,
    monthsWithPayment: months.size,
    solid: pays.length >= SOLID_MIN_PAYMENTS && months.size >= SOLID_MIN_MONTHS,
  };
}

export type LimitIncreaseAdvice = {
  account: Account;
  owed: number;
  currentLimit: number;
  currentUtil: number;       // % now (always > 30 for an advisory)
  recommendedLimit: number;  // bank-friendly round limit that dilutes util to ≤ 15%
  increase: number;          // recommendedLimit − currentLimit (> 0)
  resultingUtil: number;     // % after the bump (≤ 15)
  history: CardPaymentHistory;
};

// Advisories for every high-utilization card with a solid payment record. Cards
// without a limit, at/under the 30% cap, or without the history are skipped.
export function buildLimitIncreaseAdvisories(
  accounts: Account[],
  transactions: Transaction[],
  today: Date = new Date(),
): LimitIncreaseAdvice[] {
  const out: LimitIncreaseAdvice[] = [];
  for (const account of accounts) {
    if (account.type !== 'credit') continue;
    const currentLimit = account.creditLimit ?? 0;
    if (currentLimit <= 0) continue;
    const owed = Math.max(0, account.balance);
    const currentUtil = creditUtilization(owed, currentLimit);
    if (currentUtil === null || currentUtil <= CREDIT_UTIL_TARGET) continue; // only high-util cards
    const history = assessCardPaymentHistory(account, transactions, today);
    if (!history.solid) continue;
    // Smallest limit that dilutes utilization to ≤15%, rounded up to a $100 that
    // a bank would actually grant.
    const raw = owed / (LIMIT_ADVISOR_TARGET / 100);
    const recommendedLimit = Math.max(currentLimit, Math.ceil(raw / 100) * 100);
    const increase = roundCents(recommendedLimit - currentLimit);
    if (increase <= 0) continue;
    out.push({
      account, owed, currentLimit, currentUtil, recommendedLimit, increase,
      resultingUtil: creditUtilization(owed, recommendedLimit) ?? 0,
      history,
    });
  }
  return out;
}

// ── Statement Date Arbitrage ──────────────────────────────────────────────────
// Bureaus report the balance on the STATEMENT closing date, not the due date, so
// paying a card down in the few days before it closes lowers reported utilization
// for that whole cycle. Flag cards closing soon that still carry a balance worth
// paying down, with the single most useful amount to pay (under the 30% cap when
// over it, otherwise toward the 10% ideal).

export type StatementArbitrageItem = {
  account: Account;
  daysUntil: number;          // days until the statement closes (0 = today)
  util: number;               // current utilization %
  recommendedPayment: number; // pay this before close to hit targetPct
  targetPct: number;          // 30 when over the cap, else 10
};

export function buildStatementArbitrage(
  accounts: Account[],
  today: Date = new Date(),
  withinDays = 5,
): StatementArbitrageItem[] {
  const out: StatementArbitrageItem[] = [];
  for (const account of accounts) {
    if (account.type !== 'credit') continue;
    const limit = account.creditLimit ?? 0;
    if (limit <= 0) continue;
    const daysUntil = daysUntilStatement(account.statementDay, today);
    if (daysUntil === null || daysUntil > withinDays) continue;
    const util = creditUtilization(account.balance, limit);
    if (util === null) continue;
    const over = util > CREDIT_UTIL_TARGET;
    const targetPct = over ? CREDIT_UTIL_TARGET : CREDIT_UTIL_IDEAL;
    const recommendedPayment = calcPaydownToTarget(account.balance, limit, targetPct);
    if (recommendedPayment <= 0) continue; // already at/under the relevant target
    out.push({ account, daysUntil, util, recommendedPayment, targetPct });
  }
  return out.sort((a, b) => a.daysUntil - b.daysUntil);
}

// ── Balance-Transfer / APR Optimizer ──────────────────────────────────────────
// Debt on a high-APR card quietly bleeds interest. If the user has a low/0%-APR
// card with available room, moving the balance there saves that interest for the
// intro window. Needs the optional `apr` field on the account.

export const HIGH_APR_THRESHOLD = 15;    // APR above this is "high interest"
export const LOW_APR_DEST_THRESHOLD = 5; // a card at/under this is a transfer destination

export type BalanceTransferAdvice = {
  account: Account;            // the high-APR card carrying the balance
  apr: number;
  balance: number;
  monthlyInterest: number;     // interest accruing per month at this APR
  annualInterest: number;      // interest over a year if left in place
  transferable: number;        // amount that fits real low-APR room (0 when none)
  destinationName: string | null; // best low-APR destination card, or null (hypothetical 0% card)
  introMonths: number;
  savings: number;             // interest avoided over introMonths on the moved amount
};

export function buildBalanceTransferAdvice(
  accounts: Account[],
  introMonths = 12,
): BalanceTransferAdvice[] {
  const cards = accounts.filter((a) => a.type === 'credit');

  // Destination pool: available room on low/0%-APR cards, best (most room) first.
  const destinations = cards
    .filter((a) => a.apr !== undefined && a.apr <= LOW_APR_DEST_THRESHOLD && (a.creditLimit ?? 0) > 0)
    .map((a) => ({ name: a.name, room: Math.max(0, availableCredit(a.balance, a.creditLimit ?? 0)) }))
    .filter((d) => d.room > 0)
    .sort((x, y) => y.room - x.room);
  let pool = roundCents(destinations.reduce((s, d) => s + d.room, 0));
  const bestDest = destinations.length > 0 ? destinations[0].name : null;

  // Sources: high-APR cards carrying a balance, worst APR first (move those first).
  const sources = cards
    .filter((a) => a.apr !== undefined && a.apr > HIGH_APR_THRESHOLD && Math.max(0, a.balance) > 0)
    .sort((a, b) => (b.apr ?? 0) - (a.apr ?? 0));

  const out: BalanceTransferAdvice[] = [];
  for (const account of sources) {
    const apr = account.apr ?? 0;
    const balance = Math.max(0, account.balance);
    let transferable = 0;
    let destinationName: string | null = null;
    if (pool > 0) {
      transferable = Math.min(balance, pool);
      pool = roundCents(pool - transferable);
      destinationName = bestDest;
    }
    // Savings = interest avoided on the moved amount over the intro window. With no
    // real destination, show the potential on the full balance vs a 0% card.
    const movable = transferable > 0 ? transferable : balance;
    out.push({
      account, apr, balance,
      monthlyInterest: roundCents((balance * apr) / 100 / 12),
      annualInterest: roundCents((balance * apr) / 100),
      transferable, destinationName, introMonths,
      savings: roundCents((movable * apr) / 100 * (introMonths / 12)),
    });
  }
  return out;
}

// Days until a card's next statement closing date (0 = closes today). Returns
// null when no statement day is set. Bureaus report the STATEMENT balance, so
// paying down before this date is what actually lowers reported utilization.
// `statementDay` is a day-of-month (1–31), clamped to the month's length.
export function daysUntilStatement(statementDay: number | undefined, today: Date): number | null {
  if (!statementDay || statementDay < 1 || statementDay > 31) return null;
  const y = today.getFullYear(), m = today.getMonth(), d = today.getDate();
  const clampDay = (year: number, month: number) =>
    Math.min(statementDay, new Date(year, month + 1, 0).getDate()); // last day of that month
  let sy = y, sm = m;
  let day = clampDay(sy, sm);
  if (day < d) { // this month's close already passed → roll to next month
    sm += 1;
    if (sm > 11) { sm = 0; sy += 1; }
    day = clampDay(sy, sm);
  }
  const stmt = new Date(sy, sm, day);
  const todayMid = new Date(y, m, d);
  return Math.round((stmt.getTime() - todayMid.getTime()) / 86400000);
}

// ── Card payment due status ───────────────────────────────────────────────────
// "Is this card's payment handled?" — minimum due, its due date, and whether the
// payments made since the last statement closed already cover it. Needs the
// card's due day (Account.dueDay); minimum (Account.minPayment) is optional.

export type CardPaymentStatus = {
  status: 'paid' | 'due' | 'overdue';
  dueDate: string;          // YYYY-MM-DD this cycle's due date
  daysUntilDue: number;     // negative once overdue
  minDue: number;           // min(minPayment, balance); 0 when not set
  paidThisCycle: number;    // transfers into the card since the statement closed
};

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dayInMonth(year: number, month: number, day: number): Date {
  return new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
}

export function cardPaymentStatus(account: Account, transactions: Transaction[], today: Date): CardPaymentStatus | null {
  if (account.type !== 'credit' || !account.dueDay || account.dueDay < 1 || account.dueDay > 31) return null;
  const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  // Last statement close on/before today; without a statement day, assume the
  // cycle closed one month before the next due date.
  let lastClose: Date;
  if (account.statementDay && account.statementDay >= 1 && account.statementDay <= 31) {
    lastClose = dayInMonth(todayMid.getFullYear(), todayMid.getMonth(), account.statementDay);
    if (lastClose > todayMid) lastClose = dayInMonth(todayMid.getFullYear(), todayMid.getMonth() - 1, account.statementDay);
  } else {
    let next = dayInMonth(todayMid.getFullYear(), todayMid.getMonth(), account.dueDay);
    if (next < todayMid) next = dayInMonth(todayMid.getFullYear(), todayMid.getMonth() + 1, account.dueDay);
    lastClose = dayInMonth(next.getFullYear(), next.getMonth() - 1, account.dueDay);
  }
  // This cycle's due date = the first due day strictly after the close.
  let due = dayInMonth(lastClose.getFullYear(), lastClose.getMonth(), account.dueDay);
  if (due <= lastClose) due = dayInMonth(lastClose.getFullYear(), lastClose.getMonth() + 1, account.dueDay);

  const closeIso = isoDate(lastClose), todayIso = isoDate(todayMid);
  const paidThisCycle = roundCents(transactions
    .filter((tx) => tx.type === 'transfer' && tx.toAccount === account.id && tx.date > closeIso && tx.date <= todayIso)
    .reduce((s, tx) => s + tx.amount, 0));
  const owed = Math.max(0, account.balance);
  const minDue = roundCents(Math.min(account.minPayment ?? 0, owed));
  const daysUntilDue = Math.round((due.getTime() - todayMid.getTime()) / 86400000);

  const covered = owed <= 0 || (minDue > 0 ? paidThisCycle >= minDue : paidThisCycle > 0);
  const status = covered ? 'paid' : daysUntilDue < 0 ? 'overdue' : 'due';
  return { status, dueDate: isoDate(due), daysUntilDue, minDue, paidThisCycle };
}

// ── Transaction Balance Effects ───────────────────────────────────────────────

export function roundCents(n: number): number {
  // `|| 0` turns -0 into 0: e.g. 0.30 − (0.10 + 0.20) rounds to -0, which
  // formatCurrency would show as "-$0.00".
  return Math.round(n * 100) / 100 || 0;
}

// ── Savings interest ──────────────────────────────────────────────────────────
// Interest a savings account earns over ONE crediting period, given its APY
// (annual percentage yield, as a percent — e.g. 3 for a 3.00% APY account like
// 360 Performance Savings). APY is the *effective* annual return after
// compounding, so the per-period rate that compounds up to it is
// (1 + APY)^(1/periods) − 1 — not a naïve APY/periods. The interest the bank
// credits on the current balance for one period is therefore balance × that
// rate. `periodsPerYear` defaults to 12 (interest credited monthly, the model
// most high-yield savings accounts — including 360 Performance Savings — use).
// Returns 0 for a non-positive balance or rate so callers can prefill safely.
export function calcSavingsInterest(balance: number, apyPct: number, periodsPerYear = 12): number {
  if (!(balance > 0) || !(apyPct > 0) || !(periodsPerYear > 0)) return 0;
  const periodicRate = Math.pow(1 + apyPct / 100, 1 / periodsPerYear) - 1;
  return roundCents(balance * periodicRate);
}

export function applyExpenseBalance(balance: number, amount: number, isDebt: boolean): number {
  return roundCents(isDebt ? balance + amount : balance - amount);
}

export function applyIncomeBalance(balance: number, amount: number, isDebt: boolean = false): number {
  return roundCents(isDebt ? balance - amount : balance + amount);
}

export function applyTransferFromBalance(balance: number, amount: number, isDebt: boolean): number {
  // Cash leaving an asset account lowers its balance. Moving money OUT of a debt
  // account (a cash advance, or lending money charged to a credit card) is a new
  // charge — it INCREASES what you owe. Treating a debt account's "from" side
  // like an asset wrongly looked like a payoff: lending on a credit card cut the
  // owed balance instead of growing it. The loan stays a `transfer` so it never
  // counts as real income/expense — only the account balance moves.
  return roundCents(isDebt ? balance + amount : balance - amount);
}

export function applyTransferToBalance(balance: number, amount: number, isDebt: boolean): number {
  // A transfer INTO a debt account is a payment → it reduces the owed balance.
  // We intentionally do NOT clamp at zero: overpaying a card leaves a legitimate
  // credit balance (the bank owes you), and clamping silently discards money.
  // Crucially, the clamp also broke reconciliation — it made apply/reverse
  // non-inverse, so a chronological replay that applied a payment before the
  // charge it covers (e.g. a backdated payment, or an opening balance set to the
  // current owed amount while history exists) would clamp the payment away and
  // inflate the result. Subtracting unconditionally keeps it symmetric with
  // reverseTransferToBalance.
  return roundCents(isDebt ? balance - amount : balance + amount);
}

export function reverseExpenseBalance(balance: number, amount: number, isDebt: boolean): number {
  return roundCents(isDebt ? balance - amount : balance + amount);
}

export function reverseIncomeBalance(balance: number, amount: number, isDebt: boolean = false): number {
  return roundCents(isDebt ? balance + amount : balance - amount);
}

export function reverseTransferFromBalance(balance: number, amount: number, isDebt: boolean): number {
  // Exact inverse of applyTransferFromBalance: an asset gets the cash back, a
  // debt account's charge is undone (owed goes back down).
  return roundCents(isDebt ? balance - amount : balance + amount);
}

export function reverseTransferToBalance(balance: number, amount: number, isDebt: boolean): number {
  return roundCents(isDebt ? balance + amount : balance - amount);
}

// ── Unified ledger application ────────────────────────────────────────────────
// Single source of truth for how one transaction affects account balances.
// Previously this logic was duplicated across the POST/PUT/DELETE handlers in
// the transactions API route (8 call sites), which made balance drift easy to
// introduce. The route's apply/reverse paths all go through here.

export type LedgerMode = 'apply' | 'reverse';

// Resulting balance for a SINGLE account after `tx` is applied or reversed.
// If the account is unrelated to the transaction, the balance is unchanged.
export function nextBalanceForAccount(
  account: Account,
  tx: Transaction,
  mode: LedgerMode,
): number {
  const isDebt = account.type === 'credit' || account.type === 'loan';
  const isPrimary = tx.account === account.id;
  const isTransferTarget = tx.type === 'transfer' && tx.toAccount === account.id;

  if (mode === 'apply') {
    if (tx.type === 'expense' && isPrimary) return applyExpenseBalance(account.balance, tx.amount, isDebt);
    if (tx.type === 'income' && isPrimary) return applyIncomeBalance(account.balance, tx.amount, isDebt);
    if (tx.type === 'transfer' && isPrimary) return applyTransferFromBalance(account.balance, tx.amount, isDebt);
    if (isTransferTarget) return applyTransferToBalance(account.balance, tx.amount, isDebt);
  } else {
    if (tx.type === 'expense' && isPrimary) return reverseExpenseBalance(account.balance, tx.amount, isDebt);
    if (tx.type === 'income' && isPrimary) return reverseIncomeBalance(account.balance, tx.amount, isDebt);
    if (tx.type === 'transfer' && isPrimary) return reverseTransferFromBalance(account.balance, tx.amount, isDebt);
    if (isTransferTarget) return reverseTransferToBalance(account.balance, tx.amount, isDebt);
  }
  return account.balance;
}

// Applies/reverses a transaction across all accounts, returning a NEW array.
// Accounts untouched by the transaction keep their original reference.
export function applyTransactionToBalances(
  accounts: Account[],
  tx: Transaction,
  mode: LedgerMode,
): Account[] {
  return accounts.map((acc) => {
    const balance = nextBalanceForAccount(acc, tx, mode);
    return balance === acc.balance ? acc : { ...acc, balance };
  });
}

// ── Transaction querying (pure) ───────────────────────────────────────────────
// Server-side filtering/pagination so views don't ship and re-scan the entire
// ledger on every navigation.

export type TxFilter = {
  search?: string;                       // matches description or category (case-insensitive)
  type?: Transaction['type'] | 'all';
  category?: string;                     // exact category match
  account?: string;                      // matches account or toAccount
  from?: string;                         // inclusive lower bound (YYYY-MM-DD)
  to?: string;                           // inclusive upper bound (YYYY-MM-DD)
  monthKey?: string;                     // 'YYYY-MM' shorthand; overrides from/to when set
};

export function filterTransactions(transactions: Transaction[], f: TxFilter): Transaction[] {
  const q = f.search?.toLowerCase().trim();
  return transactions.filter((t) => {
    if (f.type && f.type !== 'all' && t.type !== f.type) return false;
    if (f.category && t.category !== f.category) return false;
    if (f.account && t.account !== f.account && t.toAccount !== f.account) return false;
    if (f.monthKey) {
      if (!t.date.startsWith(f.monthKey)) return false;
    } else {
      if (f.from && t.date < f.from) return false;
      if (f.to && t.date > f.to) return false;
    }
    if (q && !(t.description.toLowerCase().includes(q) || t.category.toLowerCase().includes(q))) return false;
    return true;
  });
}

export type Page<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export function paginate<T>(items: T[], page: number, pageSize: number): Page<T> {
  const total = items.length;
  const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  const safePage = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const start = (safePage - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), page: safePage, pageSize, total, totalPages };
}

// ── Aggregation (pure) ────────────────────────────────────────────────────────
// Pre-aggregate the ledger once so dashboards/reports read compact summaries
// instead of rescanning every row per metric. History is never mutated.

export type MonthlyTotal = { monthKey: string; income: number; expense: number; net: number };

export function aggregateMonthlyTotals(transactions: Transaction[]): MonthlyTotal[] {
  const map = new Map<string, MonthlyTotal>();
  for (const t of transactions) {
    if (t.type === 'transfer') continue;       // transfers move money, not income/expense
    const monthKey = t.date.slice(0, 7);
    if (monthKey.length !== 7) continue;
    const row = map.get(monthKey) ?? { monthKey, income: 0, expense: 0, net: 0 };
    if (t.type === 'income') row.income = roundCents(row.income + t.amount);
    else row.expense = roundCents(row.expense + t.amount);
    row.net = roundCents(row.income - row.expense);
    map.set(monthKey, row);
  }
  return [...map.values()].sort((a, b) => (a.monthKey < b.monthKey ? -1 : 1));
}

export function aggregateCategoryTotals(
  transactions: Transaction[],
  monthKey?: string,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of transactions) {
    if (t.type !== 'expense') continue;
    if (monthKey && !t.date.startsWith(monthKey)) continue;
    out[t.category] = roundCents((out[t.category] ?? 0) + t.amount);
  }
  return out;
}

// ── Ghost Subscription & Price-Creep Detection ────────────────────────────────
// Scans the expense ledger for real subscriptions: the same merchant charging on
// a steady RHYTHM (weekly … yearly) at a near-FIXED price. "Same merchant in two
// different months" alone is not enough — a restaurant you visit monthly
// (Chick-fil-A in March, April, May) repeats at random dates and amounts, so it
// fails both tests. Everyday-spending categories are skipped unless the merchant
// is a known subscription service, and the user can dismiss any wrong guess
// (settings.dismissedSubscriptions, keyed by merchantKey).

type SubFrequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

const SUB_CADENCES: { frequency: SubFrequency; days: number; tol: number; minCharges: number }[] = [
  { frequency: 'weekly',    days: 7,      tol: 2,  minCharges: 4 },
  { frequency: 'biweekly',  days: 14,     tol: 3,  minCharges: 3 },
  { frequency: 'monthly',   days: 30.44,  tol: 5,  minCharges: 3 },
  { frequency: 'quarterly', days: 91.31,  tol: 10, minCharges: 2 },
  { frequency: 'yearly',    days: 365.25, tol: 15, minCharges: 2 },
];
const SUB_PRICE_TOLERANCE = 0.03;  // ≤3% between charges = same price (tax/FX wiggle)
const SUB_PRICE_STEP_MAX = 0.5;    // a single change above 50% = not a fixed-price plan
const SUB_MAX_PRICE_STEPS = 2;     // allow up to two price changes (hikes, plan switch)
const SUB_CREEP_MIN = 0.01;        // a price increase above this counts as creep.

/** Categories where repeat purchases are normal spending, not subscriptions. */
const SUB_EVERYDAY_CATEGORIES = new Set(['Food', 'Grocery', 'Transportation', 'Shopping', 'Transfer', 'Funding', 'Loan', 'Split']);

/** Merchant-name tokens of well-known subscription services (match whole words). */
const KNOWN_SUBSCRIPTION_SERVICES = [
  'netflix', 'spotify', 'hulu', 'disney', 'hbo', 'paramount', 'peacock', 'crunchyroll', 'youtube',
  'apple', 'icloud', 'itunes', 'google', 'amazon prime', 'prime video', 'audible', 'kindle',
  'adobe', 'microsoft', 'xbox', 'playstation', 'nintendo', 'steam',
  'openai', 'chatgpt', 'anthropic', 'claude', 'github', 'notion', 'dropbox', 'canva', 'grammarly', 'evernote',
  'duolingo', 'patreon', 'onlyfans', 'substack', 'medium', 'nytimes', 'nyt', 'wsj', 'washington post',
  'siriusxm', 'pandora', 'tidal', 'deezer',
  'peloton', 'planet fitness', 'la fitness', 'equinox', 'crunch fitness', 'gym', 'classpass', 'strava',
  'dashpass', 'uber one', 'instacart', 'walmart', 'costco', 'sams club', 'grubhub',
  'verizon', 't mobile', 'tmobile', 'at t', 'mint mobile', 'visible', 'xfinity', 'comcast', 'spectrum',
  'norton', 'mcafee', 'nordvpn', 'expressvpn', '1password', 'lastpass',
];

export type Subscription = {
  merchant: string;            // display label (most frequent original description)
  /** Normalized merchant key — what a "Not a subscription" dismissal stores. */
  key: string;
  category: string;
  frequency: SubFrequency;
  amount: number;              // most recent charge
  monthlyAmount: number;       // `amount` normalized to a monthly cost
  firstAmount: number;         // earliest charge
  occurrences: number;
  months: number;              // distinct YYYY-MM with a charge
  firstDate: string;
  lastDate: string;
  priceIncrease: number;       // amount − firstAmount (may be negative)
  priceIncreasePct: number | null;
  hasPriceCreep: boolean;      // price rose meaningfully since the first charge
  isActive: boolean;           // charged within ~1.5 cycles
  /** 'likely' = known service or a perfectly steady pattern; 'possible' otherwise. */
  confidence: 'likely' | 'possible';
};

// Collapse merchant noise (trailing card digits, dates, punctuation) so
// "NETFLIX 1234" and "Netflix.com" group together.
export function normalizeMerchant(desc: string): string {
  return desc
    .toLowerCase()
    .replace(/[0-9#*/.,_|&'-]+/g, ' ')  // card digits, dates, punctuation
    .replace(/\b(com|www)\b/g, ' ')    // domain noise ("netflix.com" → "netflix")
    .replace(/\s+/g, ' ')
    .trim();
}

const MERCHANT_NOISE_WORDS = new Set([
  'the', 'and', 'inc', 'llc', 'ltd', 'corp', 'co', 'com', 'www', 'payment', 'autopay', 'auto', 'pay',
  'subscription', 'sub', 'monthly', 'annual', 'yearly', 'bill', 'online', 'store', 'purchase', 'debit', 'pos',
]);
function merchantWords(name: string): string[] {
  return normalizeMerchant(name).split(' ').filter((w) => w.length > 1 && !MERCHANT_NOISE_WORDS.has(w));
}

/**
 * Do two merchant names refer to the same service? Whole-word match: every
 * meaningful word of the shorter name appears in the longer one ("Netflix" ↔
 * "NETFLIX.COM 1234"). Unlike the old substring test, "Chick-fil-A" no longer
 * matches "Chicken Express" and "Apple" no longer matches "Applebee's".
 */
export function merchantMatches(a: string, b: string): boolean {
  const wa = merchantWords(a), wb = merchantWords(b);
  if (wa.length === 0 || wb.length === 0) return false;
  const [short, long] = wa.length <= wb.length ? [wa, new Set(wb)] : [wb, new Set(wa)];
  return short.every((w) => long.has(w));
}

/** Stricter: both names have exactly the same meaningful words ("Rent" is not "Rent a car"). */
export function sameMerchant(a: string, b: string): boolean {
  const key = (s: string) => [...new Set(merchantWords(s))].sort().join(' ');
  return !!key(a) && key(a) === key(b);
}

function isKnownSubscriptionService(key: string): boolean {
  const padded = ` ${key} `;
  return KNOWN_SUBSCRIPTION_SERVICES.some((svc) => padded.includes(` ${svc} `));
}

function mostCommonDescription(txs: Transaction[]): string {
  const counts = new Map<string, number>();
  for (const t of txs) counts.set(t.description, (counts.get(t.description) ?? 0) + 1);
  let best = txs[0]?.description ?? '';
  let bestN = 0;
  for (const [desc, n] of counts) if (n > bestN) { best = desc; bestN = n; }
  return best;
}

function dayIndex(dateStr: string): number | null {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return null;
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

function daysSinceDate(dateStr: string, today: Date): number | null {
  const then = dayIndex(dateStr);
  if (then === null) return null;
  return Math.round(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86400000) - then;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Analyse one merchant's charges; null when it isn't a subscription pattern. */
function analyseRecurring(charges: Transaction[], key: string, today: Date): Subscription | null {
  // One charge per day (a same-day duplicate isn't a new billing cycle).
  const byDay = new Map<number, Transaction>();
  for (const t of charges) {
    const d = dayIndex(t.date);
    if (d !== null) byDay.set(d, t);
  }
  const days = [...byDay.keys()].sort((a, b) => a - b);
  if (days.length < 2) return null;
  const sorted = days.map((d) => byDay.get(d)!);
  const gaps = days.slice(1).map((d, i) => d - days[i]);

  // Rhythm: the typical gap must sit on a known billing cycle, and (almost) every
  // gap must too — one skipped cycle (a gap of ~2×) is tolerated.
  const typical = median(gaps);
  const cadence = SUB_CADENCES.find((c) => Math.abs(typical - c.days) <= c.tol);
  if (!cadence || sorted.length < cadence.minCharges) return null;
  let irregular = 0, skipped = 0;
  for (const g of gaps) {
    if (Math.abs(g - cadence.days) <= cadence.tol) continue;
    if (Math.abs(g - 2 * cadence.days) <= cadence.tol * 1.5) skipped++;
    else irregular++;
  }
  if (skipped > 1 || irregular > Math.floor(gaps.length * 0.2)) return null;

  // Price: steady, allowing a couple of plan/price changes but not amounts that
  // swing every time (a restaurant bill).
  let steps = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1].amount, cur = sorted[i].amount;
    if (prev <= 0) return null;
    const change = Math.abs(cur - prev) / prev;
    if (change > SUB_PRICE_STEP_MAX) return null;
    if (change > SUB_PRICE_TOLERANCE) steps++;
  }
  if (steps > SUB_MAX_PRICE_STEPS) return null;

  const first = sorted[0], last = sorted[sorted.length - 1];
  const known = isKnownSubscriptionService(key);
  if (SUB_EVERYDAY_CATEGORIES.has(last.category) && !known) return null;

  const priceIncrease = roundCents(last.amount - first.amount);
  const lastDays = daysSinceDate(last.date, today);
  const steady = irregular === 0 && skipped === 0 && steps === 0 && sorted.length > cadence.minCharges;
  return {
    merchant: mostCommonDescription(sorted),
    key,
    category: last.category,
    frequency: cadence.frequency,
    amount: last.amount,
    monthlyAmount: roundCents((last.amount * 30.44) / cadence.days),
    firstAmount: first.amount,
    occurrences: sorted.length,
    months: new Set(sorted.map((t) => t.date.slice(0, 7))).size,
    firstDate: first.date,
    lastDate: last.date,
    priceIncrease,
    priceIncreasePct: first.amount > 0 ? roundCents((priceIncrease / first.amount) * 100) : null,
    hasPriceCreep: priceIncrease > SUB_CREEP_MIN,
    isActive: lastDays !== null && lastDays <= cadence.days * 1.5,
    confidence: known || steady ? 'likely' : 'possible',
  };
}

export function detectSubscriptions(
  transactions: Transaction[],
  today: Date = new Date(),
  dismissed: readonly string[] = [],
): Subscription[] {
  const skip = new Set(dismissed);
  const groups = new Map<string, Transaction[]>();
  for (const t of mergePaymentSplits(transactions)) {
    if (t.type !== 'expense' || t.amount <= 0) continue;
    const key = normalizeMerchant(t.description);
    if (!key || skip.has(key)) continue;
    let arr = groups.get(key);
    if (!arr) { arr = []; groups.set(key, arr); }
    arr.push(t);
  }

  const out: Subscription[] = [];
  for (const [key, txs] of groups) {
    const sub = analyseRecurring(txs, key, today);
    if (sub) out.push(sub);
  }
  return out.sort((a, b) =>
    a.confidence === b.confidence ? b.monthlyAmount - a.monthlyAmount : a.confidence === 'likely' ? -1 : 1,
  );
}

// ── Dynamic Budget Reallocation ───────────────────────────────────────────────
// If a category is chronically over (or under) its budget, suggest resetting the
// budget to match reality. Looks at the last few COMPLETE months (the current,
// partial month is excluded so a mid-month snapshot doesn't understate spend).

const REALLOC_MIN_DELTA = 5;     // ignore tweaks smaller than this ($/mo)
const REALLOC_OVER_RATIO = 1.1;  // avg spend must exceed budget by 10% to suggest an increase
const REALLOC_UNDER_RATIO = 0.9; // avg spend below 90% of budget to suggest a decrease

export type BudgetReallocation = {
  budgetId: string;
  category: string;
  period: Budget['period'];
  currentMonthly: number;    // normalized monthly budget
  avgSpend: number;          // avg monthly spend across the window
  suggestedMonthly: number;  // recommended monthly budget (rounded to $5)
  delta: number;             // suggestedMonthly − currentMonthly (>0 = increase)
  direction: 'increase' | 'decrease';
  monthsOver: number;        // months spend exceeded the budget
  monthsUnder: number;
  windowMonths: number;
};

// The `count` complete month keys immediately before `today` (most recent first).
export function monthKeysBefore(today: Date, count: number): string[] {
  const keys: string[] = [];
  for (let i = 1; i <= count; i++) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

export function categorySpendInMonth(transactions: Transaction[], category: string, monthKey: string): number {
  let sum = 0;
  for (const t of transactions) {
    if (t.type === 'expense' && t.category === category && t.date.startsWith(monthKey)) sum += t.amount;
  }
  return roundCents(sum);
}

function roundTo5(n: number): number {
  return Math.max(0, Math.round(n / 5) * 5);
}

// Convert a monthly figure back into a budget's native period (inverse of
// normalizeMonthlyBudget) so a suggestion can be applied to the stored budget.
export function denormalizeMonthlyBudget(monthly: number, period: 'monthly' | 'weekly' | 'yearly'): number {
  if (period === 'monthly') return roundCents(monthly);
  if (period === 'weekly') return roundCents(monthly / 4.33);
  return roundCents(monthly * 12);
}

export function suggestBudgetReallocations(
  budgets: Budget[],
  transactions: Transaction[],
  today: Date = new Date(),
  windowMonths = 3,
): BudgetReallocation[] {
  const monthKeys = monthKeysBefore(today, windowMonths);
  const minConsistent = Math.ceil((windowMonths * 2) / 3); // e.g. 2 of 3 months
  const out: BudgetReallocation[] = [];

  for (const b of budgets) {
    const currentMonthly = normalizeMonthlyBudget(b.amount, b.period);
    const spends = monthKeys.map((mk) => categorySpendInMonth(transactions, b.category, mk));
    const avgSpend = roundCents(spends.reduce((s, x) => s + x, 0) / windowMonths);
    const monthsOver = spends.filter((s) => s > currentMonthly).length;
    const monthsUnder = spends.filter((s) => s < currentMonthly).length;

    let direction: 'increase' | 'decrease' | null = null;
    if (avgSpend > currentMonthly * REALLOC_OVER_RATIO && monthsOver >= minConsistent) direction = 'increase';
    else if (currentMonthly > 0 && avgSpend < currentMonthly * REALLOC_UNDER_RATIO && monthsUnder >= minConsistent) direction = 'decrease';
    if (!direction) continue;

    const suggestedMonthly = roundTo5(avgSpend);
    const delta = roundCents(suggestedMonthly - currentMonthly);
    if (Math.abs(delta) < REALLOC_MIN_DELTA) continue;

    out.push({
      budgetId: b.id, category: b.category, period: b.period,
      currentMonthly, avgSpend, suggestedMonthly, delta, direction,
      monthsOver, monthsUnder, windowMonths,
    });
  }
  return out.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

// ── 50/30/20 Buckets ──────────────────────────────────────────────────────────
// The rule splits TAKE-HOME pay three ways: 50% Needs, 30% Wants, 20% Savings.
// Everything below is pure — the UI passes in the ledger and gets back a
// snapshot it can render, or a set of budget rows it can write.
//
// Two things make this less trivial than "sum the categories":
//
//  1. Savings is not a spend category. It's money that LEFT checking and stayed
//     yours, so it comes from transfers, plus whatever simply went unspent. The
//     two overlap (a transfer to savings isn't an expense, so it's already inside
//     "unspent"), which is why calcBucketSnapshot subtracts before adding.
//
//  2. Income means take-home. NovaFi deposits the FULL paycheck and earmarks tax
//     separately, so the gross deposit overstates what's actually spendable.

// Reserved transfer categories move money that either isn't yours (a Funding
// pool's cash, a pool paying back a card, a split repayment) or isn't saving
// (a loan disbursement). A pool
// can legitimately be held in a savings account, so without this guard other
// people's contributions would be booked as the user's savings.
const RESERVED_TRANSFER_CATEGORIES = new Set(['Funding', 'FundingRepay', 'FundingReimburse', 'Loan', 'Split']);

// Accounts money must come FROM for a transfer to count as deliberate saving —
// a real spending account. Excludes savings→savings shuffles (moving money you
// had already saved) and the empty-`account` external transfers loans use.
const SAVINGS_SOURCE_TYPES: Account['type'][] = ['checking', 'cash'];
// … and the account types it must land IN.
const SAVINGS_DEST_TYPES: Account['type'][] = ['savings', 'investment'];

// ── The one flip point ────────────────────────────────────────────────────────
// Debt principal (a transfer into a `loan` account) is money you keep, and the
// classic rule books it under the 20%. We exclude it because NovaFi can't yet
// split a payment into "minimum" (a need) and "extra" (real debt payoff), so
// counting the whole thing would flatter the savings bar for anyone with a large
// required payment. calcDeliberateSavings computes the figure either way — flip
// this to true to include it, and nothing else needs to change.
export const DEBT_PAYOFF_IS_SAVINGS = false;

const BUCKET_MAP_PAIR_SEP = '|';
const BUCKET_MAP_KV_SEP = ':';

// The Settings sheet is flat key/value, so the map is stored as one string:
//   "Food:wants|Grocery:needs"
// Category names are percent-encoded because both separators are legal in a
// user-defined category name. (The older custom-category lists join on '|'
// unencoded and would corrupt on such a name — don't copy that here.)
export function serializeCategoryBuckets(map: CategoryBucketMap): string {
  return Object.keys(map ?? {})
    .sort()
    .filter((cat) => cat !== '' && (BUDGET_BUCKETS as readonly string[]).includes(map[cat]))
    .map((cat) => `${encodeURIComponent(cat)}${BUCKET_MAP_KV_SEP}${map[cat]}`)
    .join(BUCKET_MAP_PAIR_SEP);
}

// Never throws: a malformed chunk is skipped, not fatal. A corrupt row would
// otherwise take down every page that reads Settings.
export function parseCategoryBuckets(raw: string): CategoryBucketMap {
  const out: CategoryBucketMap = {};
  for (const chunk of (raw ?? '').split(BUCKET_MAP_PAIR_SEP)) {
    if (!chunk) continue;
    const at = chunk.indexOf(BUCKET_MAP_KV_SEP);
    if (at <= 0) continue;
    const bucket = chunk.slice(at + 1);
    if (!(BUDGET_BUCKETS as readonly string[]).includes(bucket)) continue;
    let cat: string;
    try {
      cat = decodeURIComponent(chunk.slice(0, at));
    } catch {
      continue; // invalid escape sequence — drop this pair, keep the rest
    }
    if (cat) out[cat] = bucket as BudgetBucket;
  }
  return out;
}

export type BucketTargets = { needs: number; wants: number; savings: number };

// Force the three targets to whole percentages totalling EXACTLY 100, whatever
// arrived from the sheet (hand-edited rows, an older version, garbage). Scale to
// 100, floor, then hand the leftover units to the largest fractional remainders.
export function normalizeBucketTargets(t: BucketTargets): BucketTargets {
  const keys: (keyof BucketTargets)[] = ['needs', 'wants', 'savings'];
  const safe = keys.map((k) => (Number.isFinite(t?.[k]) && t[k] > 0 ? t[k] : 0));
  const sum = safe.reduce((s, v) => s + v, 0);
  if (sum <= 0) return { ...DEFAULT_BUCKET_TARGETS };

  const scaled = safe.map((v) => (v / sum) * 100);
  const floors = scaled.map((v) => Math.floor(v));
  let rem = 100 - floors.reduce((s, v) => s + v, 0);
  const order = scaled
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < order.length && rem > 0; k++, rem--) floors[order[k].i] += 1;

  return { needs: floors[0], wants: floors[1], savings: floors[2] };
}

/** The bucket a category belongs to, or null when nobody has assigned it yet. */
export function bucketForCategory(category: string, map: CategoryBucketMap): BudgetBucket | null {
  return map?.[category] ?? DEFAULT_CATEGORY_BUCKETS[category] ?? null;
}

// ── Take-home income ──────────────────────────────────────────────────────────

export interface TakeHomeIncome {
  income: number;        // every income transaction this month
  taxSetAside: number;   // fed + state + local + FICA earmarked on this month's paychecks
  takeHome: number;      // max(0, income − taxSetAside)
  hasIncome: boolean;
  paycheckCount: number; // 0 → the figure is income transactions only
}

// A paycheck's deposit transaction is written with the SAME id as the paycheck,
// and a paycheck logged without a deposit account creates no transaction at all.
// So we match by id: subtracting the set-aside of a paycheck whose deposit was
// never recorded would shrink take-home against income that was never counted.
// The date fallback covers legacy sheets whose deposit rows carry unrelated ids —
// it only engages when NO paycheck in the month matches by id.
export function calcTakeHomeIncome(
  transactions: Transaction[],
  paychecks: PaycheckEntry[],
  monthKey: string,
): TakeHomeIncome {
  const income = calcMonthIncome(transactions, monthKey);

  const incomeIds = new Set(
    transactions.filter((t) => t.type === 'income' && t.date.startsWith(monthKey)).map((t) => t.id),
  );
  const byId = (paychecks ?? []).filter((p) => p.id && incomeIds.has(p.id));
  const matched = byId.length > 0 ? byId : (paychecks ?? []).filter((p) => p.date?.startsWith(monthKey));

  const taxSetAside = roundCents(matched.reduce((s, p) => s + calcPaycheckTaxToSave(p), 0));
  return {
    income,
    taxSetAside,
    takeHome: Math.max(0, roundCents(income - taxSetAside)),
    hasIncome: income > 0,
    paycheckCount: matched.length,
  };
}

// ── Bucket actuals ────────────────────────────────────────────────────────────

export interface BucketSpend {
  needs: number;
  wants: number;
  savingsCategory: number;        // expense rows the user mapped to 'savings'
  excluded: number;
  unassigned: number;             // spend in categories nobody has bucketed
  unassignedCategories: string[]; // …and their names, so the UI can nag
  byCategory: Record<string, number>;
}

export function calcBucketSpend(
  transactions: Transaction[],
  monthKey: string,
  map: CategoryBucketMap,
): BucketSpend {
  const byCategory = aggregateCategoryTotals(transactions, monthKey);
  const out: BucketSpend = {
    needs: 0, wants: 0, savingsCategory: 0, excluded: 0,
    unassigned: 0, unassignedCategories: [], byCategory,
  };

  for (const [category, amount] of Object.entries(byCategory)) {
    const bucket = bucketForCategory(category, map);
    if (bucket === 'needs') out.needs = roundCents(out.needs + amount);
    else if (bucket === 'wants') out.wants = roundCents(out.wants + amount);
    else if (bucket === 'savings') out.savingsCategory = roundCents(out.savingsCategory + amount);
    else if (bucket === 'excluded') out.excluded = roundCents(out.excluded + amount);
    else if (amount > 0) {
      // Unassigned spend gets its own line. Folding it into needs or wants would
      // silently make the bars wrong in whichever direction we guessed.
      out.unassigned = roundCents(out.unassigned + amount);
      out.unassignedCategories.push(category);
    }
  }
  out.unassignedCategories.sort();
  return out;
}

// ── Deliberate savings ────────────────────────────────────────────────────────

export interface DeliberateSavings {
  transfersToSavings: number; // spending account → savings/investment account
  goalLinked: number;         // SUBSET of the above landing in a goal-linked account
  categorySavings: number;    // expense rows the user bucketed as 'savings'
  debtPrincipal: number;      // 0 unless DEBT_PAYOFF_IS_SAVINGS
  total: number;
}

// NOTE: goals are deliberately NOT an input beyond resolving `goalLinked`.
// `Goal.currentAmount` is a manually-typed cumulative total with no date and no
// backing transaction, so a manual goal's progress cannot be attributed to a
// month at all. A goal LINKED to a savings account is already counted here, once,
// via the transfer that moved the money — adding a goal-side figure on top would
// double-count it. `goalLinked` exists only so the UI can say "$X of that went
// toward your goals"; it is never added to `total`.
export function calcDeliberateSavings(
  transactions: Transaction[],
  accounts: Account[],
  goals: Goal[],
  monthKey: string,
  categorySavings = 0,
): DeliberateSavings {
  const typeById = new Map(accounts.map((a) => [a.id, a.type]));
  const goalAccountIds = new Set((goals ?? []).map((g) => g.linkedAccountId).filter(Boolean) as string[]);

  let transfersToSavings = 0;
  let goalLinked = 0;
  let debtPrincipal = 0;

  for (const t of transactions) {
    if (t.type !== 'transfer' || !t.date.startsWith(monthKey)) continue;
    if (RESERVED_TRANSFER_CATEGORIES.has(t.category)) continue;
    if (!t.toAccount) continue;

    const from = typeById.get(t.account);
    const to = typeById.get(t.toAccount);
    if (!from || !to || !SAVINGS_SOURCE_TYPES.includes(from)) continue;

    if (SAVINGS_DEST_TYPES.includes(to)) {
      transfersToSavings = roundCents(transfersToSavings + t.amount);
      if (goalAccountIds.has(t.toAccount)) goalLinked = roundCents(goalLinked + t.amount);
    } else if (to === 'loan') {
      // Computed unconditionally so flipping DEBT_PAYOFF_IS_SAVINGS is a one-liner.
      debtPrincipal = roundCents(debtPrincipal + t.amount);
    }
  }

  const countedDebt = DEBT_PAYOFF_IS_SAVINGS ? debtPrincipal : 0;
  return {
    transfersToSavings,
    goalLinked,
    categorySavings: roundCents(categorySavings),
    debtPrincipal: countedDebt,
    total: roundCents(transfersToSavings + categorySavings + countedDebt),
  };
}

// ── The snapshot ──────────────────────────────────────────────────────────────

export interface BucketBar {
  bucket: 'needs' | 'wants' | 'savings';
  targetPct: number;
  targetAmount: number;
  actualAmount: number;
  actualPct: number;
  deltaAmount: number; // actual − target (+ = overspent for needs/wants, ahead for savings)
  deltaPct: number;
}

export interface BucketSnapshot {
  monthKey: string;
  takeHome: TakeHomeIncome;
  bars: BucketBar[];        // always [needs, wants, savings], in that order
  savingsMoved: number;     // deliberately moved out of checking
  savingsUnspent: number;   // left over and simply not spent
  leftover: number;         // signed — negative means the month ran a deficit
  deliberate: DeliberateSavings;
  spend: BucketSpend;
  hasIncome: boolean;
  hasAssignments: boolean;  // false → the user hasn't bucketed anything they spend on
}

export function buildBucketSnapshot(input: {
  transactions: Transaction[];
  accounts: Account[];
  goals: Goal[];
  paychecks: PaycheckEntry[];
  monthKey: string;
  settings: Pick<TaxSettings, 'categoryBuckets' | 'bucketTargetNeeds' | 'bucketTargetWants' | 'bucketTargetSavings'>;
}): BucketSnapshot {
  const { transactions, accounts, goals, paychecks, monthKey, settings } = input;
  const map = settings.categoryBuckets ?? {};

  const takeHome = calcTakeHomeIncome(transactions, paychecks, monthKey);
  const spend = calcBucketSpend(transactions, monthKey, map);
  const deliberate = calcDeliberateSavings(transactions, accounts, goals, monthKey, spend.savingsCategory);

  const targets = normalizeBucketTargets({
    needs: settings.bucketTargetNeeds,
    wants: settings.bucketTargetWants,
    savings: settings.bucketTargetSavings,
  });

  // Leftover is what take-home minus real spending left behind. Excluded and
  // unassigned spend are NOT subtracted — they're reported separately so the
  // three bars only ever describe money we can actually classify.
  const leftover = roundCents(takeHome.takeHome - spend.needs - spend.wants);
  const moved = deliberate.total;
  // A transfer to savings is not an expense, so it is already sitting inside
  // `leftover`. Counting both would double it — subtract before adding back.
  const unspent = Math.max(0, roundCents(leftover - moved));
  const savingsActual = roundCents(moved + unspent);

  const bar = (
    bucket: BucketBar['bucket'],
    targetPct: number,
    actualAmount: number,
  ): BucketBar => {
    const targetAmount = roundCents((takeHome.takeHome * targetPct) / 100);
    const actualPct = takeHome.takeHome > 0 ? (actualAmount / takeHome.takeHome) * 100 : 0;
    return {
      bucket,
      targetPct,
      targetAmount,
      actualAmount,
      actualPct,
      deltaAmount: roundCents(actualAmount - targetAmount),
      deltaPct: actualPct - targetPct,
    };
  };

  const hasAssignments = Object.keys(map).length > 0
    || Object.keys(spend.byCategory).some((c) => bucketForCategory(c, map) !== null);

  return {
    monthKey,
    takeHome,
    bars: [
      bar('needs', targets.needs, spend.needs),
      bar('wants', targets.wants, spend.wants),
      bar('savings', targets.savings, savingsActual),
    ],
    savingsMoved: moved,
    savingsUnspent: unspent,
    leftover,
    deliberate,
    spend,
    hasIncome: takeHome.hasIncome,
    hasAssignments,
  };
}

// ── Turning the rule into budgets ─────────────────────────────────────────────

// Split `total` across `weights` so the parts sum to EXACTLY roundCents(total).
// Naive proportional rounding loses or gains cents (1000/3 → 333.33 × 3 = 999.99),
// which would make a bucket's rows visibly not add up to its target. Work in
// integer cents, floor, then hand the remainder to the largest fractional parts.
// Zero or absent weights fall back to an even split.
export function allocateProportional(total: number, weights: number[]): number[] {
  if (!weights || weights.length === 0) return [];
  const totalCents = Math.round(roundCents(total) * 100);
  if (!Number.isFinite(totalCents) || totalCents <= 0) return weights.map(() => 0);

  const safe = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const sumW = safe.reduce((s, w) => s + w, 0);
  const shares = sumW > 0 ? safe : safe.map(() => 1); // no history at all → even
  const sumS = shares.reduce((s, w) => s + w, 0);

  const raw = shares.map((w) => (totalCents * w) / sumS);
  const cents = raw.map((r) => Math.floor(r));
  let rem = totalCents - cents.reduce((s, c) => s + c, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < order.length && rem > 0; k++, rem--) cents[order[k].i] += 1;

  return cents.map((c) => c / 100);
}

export interface BucketAllocation {
  category: string;
  bucket: 'needs' | 'wants' | 'savings';
  budgetId: string | null;       // null → no budget exists for this category yet
  period: Budget['period'];      // an existing budget keeps its own period
  currentMonthly: number | null;
  suggestedMonthly: number;
  suggestedAmount: number;       // suggestedMonthly expressed in `period`
  delta: number;
  avgSpend: number;              // the 3-month weight behind the suggestion
  evenSplit: boolean;            // true when the whole bucket had no history
}

// Turns the rule into concrete budget rows: each bucket's dollar target split
// across its categories by how the user ACTUALLY spends (last `windowMonths`),
// so Grocery outranks Health if that's the real pattern. Same window as
// suggestBudgetReallocations, so the two features agree on "recent".
export function buildBucketBudgetPlan(input: {
  budgets: Budget[];
  transactions: Transaction[];
  accounts: Account[];
  goals: Goal[];
  paychecks: PaycheckEntry[];
  settings: Pick<TaxSettings, 'categoryBuckets' | 'bucketTargetNeeds' | 'bucketTargetWants' | 'bucketTargetSavings'>;
  categories: string[];  // from useCategories() — archived/hidden already removed
  monthKey: string;
  today?: Date;
  windowMonths?: number;
}): { snapshot: BucketSnapshot; allocations: BucketAllocation[] } {
  const {
    budgets, transactions, accounts, goals, paychecks, settings,
    categories, monthKey, today = new Date(), windowMonths = 3,
  } = input;

  const snapshot = buildBucketSnapshot({ transactions, accounts, goals, paychecks, monthKey, settings });
  const map = settings.categoryBuckets ?? {};
  const monthKeys = monthKeysBefore(today, windowMonths);
  const budgetByCategory = new Map(budgets.map((b) => [b.category, b]));

  const allocations: BucketAllocation[] = [];

  for (const bar of snapshot.bars) {
    const cats = categories.filter((c) => bucketForCategory(c, map) === bar.bucket);
    // An empty bucket contributes nothing AND its dollars are not redistributed —
    // handing them to the other buckets would quietly break the user's ratio.
    // This is the normal case for `savings`: budgets are expense caps, so the
    // savings target stays informational unless a category is mapped to it.
    if (cats.length === 0) continue;

    const avgSpends = cats.map((c) =>
      roundCents(monthKeys.reduce((s, mk) => s + categorySpendInMonth(transactions, c, mk), 0) / windowMonths),
    );
    const evenSplit = avgSpends.reduce((s, v) => s + v, 0) <= 0;
    const amounts = allocateProportional(bar.targetAmount, avgSpends);

    cats.forEach((category, i) => {
      const existing = budgetByCategory.get(category);
      const period = existing?.period ?? 'monthly';
      const currentMonthly = existing ? normalizeMonthlyBudget(existing.amount, existing.period) : null;
      const suggestedMonthly = amounts[i];
      allocations.push({
        category,
        bucket: bar.bucket,
        budgetId: existing?.id ?? null,
        period,
        currentMonthly,
        suggestedMonthly,
        suggestedAmount: denormalizeMonthlyBudget(suggestedMonthly, period),
        delta: roundCents(suggestedMonthly - (currentMonthly ?? 0)),
        avgSpend: avgSpends[i],
        evenSplit,
      });
    });
  }

  allocations.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { snapshot, allocations };
}

// ── Bill helpers ──────────────────────────────────────────────────────────────

export function billToTransactionDefaults(bill: Bill, date: string): Omit<Transaction, 'id'> {
  return {
    date,
    description: bill.name,
    amount: bill.amount,
    type: 'expense',
    category: bill.category,
    account: bill.account ?? '',
  };
}

// Splits a bill total into your share and the other person's share. `theirShare`
// is the amount the other person owes you; it's clamped to [0, total] so a bad
// input can never produce a negative "your share" or claim more than the total.
export function calcSplitShares(total: number, theirShare: number): { mine: number; theirs: number } {
  const theirs = Math.min(Math.max(0, roundCents(theirShare || 0)), roundCents(total || 0));
  return { theirs, mine: roundCents((total || 0) - theirs) };
}

// Normalizes a bill's other-people shares into one list, hiding the legacy vs
// multi-person storage difference. Prefers `splitParticipants` (multi-person);
// falls back to the legacy single `splitContactId`/`splitAmount`; else empty.
// Only valid rows (a contact + a positive share) are returned.
export function billParticipants(bill: Bill): { contactId: string; amount: number }[] {
  if (bill.splitParticipants && bill.splitParticipants.length > 0) {
    return bill.splitParticipants.filter((p) => p.contactId && p.amount > 0);
  }
  if (bill.splitContactId && bill.splitAmount) {
    return [{ contactId: bill.splitContactId, amount: bill.splitAmount }];
  }
  return [];
}

// Total the OTHER people owe you on a shared bill, clamped to [0, amount] so bad
// input can never exceed the bill or go negative.
export function billOthersShare(bill: Bill): number {
  const sum = billParticipants(bill).reduce((s, p) => s + (p.amount || 0), 0);
  return Math.min(Math.max(0, roundCents(sum)), roundCents(bill.amount || 0));
}

// The portion of a bill that is actually YOUR cost = amount − everyone else's
// shares (the rest is theirs, tracked as receivables). Single source of truth so
// summaries, forecasts, and the dashboard reflect what you really pay — not the
// full bill. Works for unsplit, legacy single-split, and multi-person bills.
export function myBillShare(bill: Bill): number {
  return roundCents((bill.amount || 0) - billOthersShare(bill));
}

// The amount to pre-fill / record when paying a bill. Single source of truth for
// "how much cash actually leaves your account on this payment", so the Bills page
// and any data-repair path agree. The split model differs by bill kind:
//   • Loan-linked bill → the WHOLE bill amount is paid (interest is booked as an
//     expense and the principal is transferred into the loan). The other people's
//     shares are fronted as part of that single payment and tracked as
//     receivables only — so the payment is the full bill, NOT just your share.
//     (Pre-filling your share here was the bug that under-paid the loan.)
//   • Plain split bill → only YOUR share is logged as an expense; each other
//     person's share is fronted as its own transfer, so the default is your share.
//   • Unsplit bill → the full amount.
export function defaultBillPaymentAmount(bill: Bill): number {
  if (bill.loanAccountId) return roundCents(bill.amount || 0);
  if (billParticipants(bill).length > 0) return myBillShare(bill);
  return roundCents(bill.amount || 0);
}

// Outstanding balance on a loan/IOU: principal minus everything paid back so
// far, floored at 0 (over-repayment never produces a negative remaining).
export function calcLoanRemaining(principal: number, repaidAmount: number): number {
  return Math.max(0, roundCents((principal || 0) - (repaidAmount || 0)));
}

// ── Overdraft / Low-Balance Safeguard ─────────────────────────────────────────
// Warns BEFORE a payment (or the bills already scheduled) drains a spendable
// account below the buffer you want to keep there. Concretely: if Checking holds
// $100 and $60 of bills are due soon, the projected balance is $40 — and if you
// also want to keep a $60 cushion, the account is already short. The buffer is
// per-account (`account.minBalance`); 0/absent means "just don't go negative".
// Only spendable deposit accounts are guarded — checking, savings and cash —
// since credit/loan/investment aren't day-to-day spending accounts.

export const OVERDRAFT_HORIZON_DAYS = 30; // how far ahead to count upcoming bills

const SPENDABLE_TYPES: Account['type'][] = ['checking', 'savings', 'cash'];

// True for the deposit accounts the safeguard watches (the ones real bills get
// paid from). Credit/loan/investment are intentionally excluded.
export function isSpendableAccount(account: Account): boolean {
  return SPENDABLE_TYPES.includes(account.type);
}

// YYYY-MM-DD `days` after `today` (local-midnight basis, matching bill dates).
function isoDaysFromToday(today: Date, days: number): string {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export type UpcomingBill = { bill: Bill; share: number; dueDate: string };

// Active bills drawn FROM `accountId` that are due on/before the horizon. Overdue
// bills (nextDue already past) still count — they remain owed and still need the
// cash. Each row carries YOUR share after splits, sorted soonest-due first.
export function accountUpcomingBills(
  accountId: string,
  bills: Bill[],
  today: Date = new Date(),
  horizonDays: number = OVERDRAFT_HORIZON_DAYS,
): UpcomingBill[] {
  const horizon = isoDaysFromToday(today, horizonDays);
  const out: UpcomingBill[] = [];
  for (const b of bills) {
    if (!b.isActive || b.account !== accountId || !b.nextDue) continue;
    if (b.nextDue > horizon) continue; // beyond the look-ahead window
    const share = myBillShare(b);
    if (share <= 0) continue; // fully covered by other people → no cash leaves here
    out.push({ bill: b, share, dueDate: b.nextDue });
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export type AccountOverdraftRisk = {
  account: Account;
  // 'deposit' = cash-drawdown model (checking/savings/cash): bills spend down a
  // real balance. 'credit' = available-credit model (credit cards): bills add to
  // the debt and the ceiling is the card's credit limit.
  kind: 'deposit' | 'credit';
  currentBalance: number;    // the account's current balance (debt owed, for credit)
  threshold: number;         // deposit: the minBalance buffer (0 when unset); credit: the credit limit
  upcoming: UpcomingBill[];  // upcoming bills drawn from this account (your share)
  upcomingTotal: number;     // sum of your shares of those bills
  projectedBalance: number;  // deposit: balance − upcomingTotal; credit: projected debt = balance + upcomingTotal
  shortfall: number;         // deposit: cash to add to be safe; credit: amount the charges run over the limit
  belowThreshold: boolean;   // the warn trigger (deposit: projected < buffer; credit: projected debt > limit)
  willOverdraft: boolean;    // the hard trigger (deposit: projected < 0; credit: projected debt > limit)
  // Credit cards only — the headroom before the upcoming charges land. Lets
  // callers phrase "X of available credit, Y in bills" without re-deriving it.
  availableCredit?: number;  // creditLimit − currentBalance
};

// Project one account forward over its upcoming bills and compare to its safety
// line. Deposit accounts (checking/savings/cash) spend a real balance down and
// the line is the minBalance buffer. Credit cards charge the bills as new debt
// and the line is the credit limit. Pure: callers decide how to surface it.
export function assessAccountOverdraft(
  account: Account,
  bills: Bill[],
  today: Date = new Date(),
  horizonDays: number = OVERDRAFT_HORIZON_DAYS,
): AccountOverdraftRisk {
  const upcoming = accountUpcomingBills(account.id, bills, today, horizonDays);
  const upcomingTotal = roundCents(upcoming.reduce((s, u) => s + u.share, 0));

  if (account.type === 'credit') {
    // Available-credit model. The card's balance is debt owed; bills charged to
    // it push that debt up toward the credit limit. "Won't have enough" means
    // the upcoming charges would run the balance past the limit (no available
    // credit left). With no limit set we can't draw the line — caller filters
    // those out — and with no upcoming charges there's nothing to warn about.
    const creditLimit = Math.max(0, account.creditLimit ?? 0);
    const availableCredit = roundCents(creditLimit - account.balance);
    const projectedDebt = roundCents(account.balance + upcomingTotal);
    const overLimit = upcomingTotal > 0 && creditLimit > 0 && projectedDebt > creditLimit;
    const shortfall = Math.max(0, roundCents(projectedDebt - creditLimit));
    return {
      account,
      kind: 'credit',
      currentBalance: account.balance,
      threshold: creditLimit,
      upcoming,
      upcomingTotal,
      projectedBalance: projectedDebt,
      shortfall,
      belowThreshold: overLimit,
      willOverdraft: overLimit,
      availableCredit,
    };
  }

  const projectedBalance = roundCents(account.balance - upcomingTotal);
  const threshold = Math.max(0, account.minBalance ?? 0);
  const shortfall = Math.max(0, roundCents(threshold - projectedBalance));
  return {
    account,
    kind: 'deposit',
    currentBalance: account.balance,
    threshold,
    upcoming,
    upcomingTotal,
    projectedBalance,
    shortfall,
    belowThreshold: projectedBalance < threshold,
    willOverdraft: projectedBalance < 0,
  };
}

// True for accounts the upcoming-bills alert can assess: the spendable deposit
// accounts (checking/savings/cash) plus credit cards that have a credit limit
// set (the ceiling we project the charges against). Loan/investment and
// limit-less cards are skipped — there's no meaningful line to draw.
export function isOverdraftAssessable(account: Account): boolean {
  if (isSpendableAccount(account)) return true;
  return account.type === 'credit' && (account.creditLimit ?? 0) > 0;
}

// Every assessable account whose projection (after upcoming bills) breaches its
// safety line — deposit buffers and credit limits alike — worst shortfall
// first. Accounts comfortably in the clear are omitted, so an empty array means
// "all clear".
export function detectOverdraftRisks(
  accounts: Account[],
  bills: Bill[],
  today: Date = new Date(),
  horizonDays: number = OVERDRAFT_HORIZON_DAYS,
): AccountOverdraftRisk[] {
  return accounts
    .filter(isOverdraftAssessable)
    .map((a) => assessAccountOverdraft(a, bills, today, horizonDays))
    .filter((r) => r.belowThreshold)
    .sort((a, b) => b.shortfall - a.shortfall);
}

export type PaymentSafety = {
  account: Account;
  // 'deposit' = cash-drawdown model (checking/savings/cash): the payment spends a
  // real balance down toward the minBalance buffer. 'credit' = available-credit
  // model (credit cards): the charge adds to the debt and the ceiling is the limit.
  kind: 'deposit' | 'credit';
  amount: number;                // the prospective payment/charge (floored at 0)
  upcomingTotal: number;         // upcoming bills drawn from this account (your share)
  balanceAfterPayment: number;   // deposit: balance − amount; credit: debt after the charge (balance + amount)
  projectedBalance: number;      // deposit: balanceAfter − upcomingTotal; credit: projected debt = balanceAfter + upcomingTotal
  threshold: number;             // deposit: the minBalance buffer; credit: the credit limit
  shortfall: number;             // deposit: max(0, threshold − projected); credit: max(0, projected debt − limit)
  status: 'ok' | 'belowBuffer' | 'overdraft' | 'overLimit';
  // Credit cards only — the headroom before this charge lands (limit − balance).
  availableCredit?: number;
};

// Evaluate a prospective payment (an expense or a transfer OUT) against the
// account's safety line and its upcoming bills — what the Quick-Add form checks
// before you save. Mirrors assessAccountOverdraft so both the prediction alert
// and the inline form warn on the same accounts, however the spend is entered.
// Deposit accounts (checking/savings/cash) spend a real balance down toward the
// minBalance buffer: 'overdraft' = the money itself goes negative; 'belowBuffer'
// = it stays positive but dips under the cushion you set. Credit cards charge the
// spend as new debt toward the credit limit: 'overLimit' = the charge (plus
// upcoming charges) would run past the limit. 'ok' = safe.
export function evaluatePaymentSafety(input: {
  account: Account;
  amount: number;
  bills: Bill[];
  today?: Date;
  horizonDays?: number;
}): PaymentSafety {
  const { account, bills } = input;
  const today = input.today ?? new Date();
  const horizonDays = input.horizonDays ?? OVERDRAFT_HORIZON_DAYS;
  const upcomingTotal = roundCents(
    accountUpcomingBills(account.id, bills, today, horizonDays).reduce((s, u) => s + u.share, 0),
  );
  const pay = Math.max(0, roundCents(input.amount || 0));

  if (account.type === 'credit') {
    // Available-credit model: this charge plus the upcoming charges push the debt
    // toward the card's limit. With no limit set we can't draw the line, so we
    // never warn (caller's isOverdraftAssessable filters those cards out too).
    const creditLimit = Math.max(0, account.creditLimit ?? 0);
    const balanceAfterPayment = roundCents(account.balance + pay);
    const projectedBalance = roundCents(balanceAfterPayment + upcomingTotal);
    const availableCredit = roundCents(creditLimit - account.balance);
    const overLimit = creditLimit > 0 && projectedBalance > creditLimit;
    const shortfall = Math.max(0, roundCents(projectedBalance - creditLimit));
    return {
      account,
      kind: 'credit',
      amount: pay,
      upcomingTotal,
      balanceAfterPayment,
      projectedBalance,
      threshold: creditLimit,
      shortfall,
      status: overLimit ? 'overLimit' : 'ok',
      availableCredit,
    };
  }

  const balanceAfterPayment = roundCents(account.balance - pay);
  const projectedBalance = roundCents(balanceAfterPayment - upcomingTotal);
  const threshold = Math.max(0, account.minBalance ?? 0);
  const shortfall = Math.max(0, roundCents(threshold - projectedBalance));
  const status: PaymentSafety['status'] =
    projectedBalance < 0 ? 'overdraft' :
    projectedBalance < threshold ? 'belowBuffer' :
    'ok';
  return { account, kind: 'deposit', amount: pay, upcomingTotal, balanceAfterPayment, projectedBalance, threshold, shortfall, status };
}

// ── Paycheck Tax To Set Aside ─────────────────────────────────────────────────
// In the full-deposit model the whole paycheck is real money you keep, so this is
// the tax you should SAVE for later: income tax (federal + state + local) + FICA
// (Social Security + Medicare). New entries store each piece explicitly. Legacy
// entries (logged under the old "net deposited" model) didn't store FICA and
// recorded net < gross, so fall back to the old gross − net − deductions basis to
// recover their full tax figure.
export function calcPaycheckTaxToSave(p: {
  grossAmount: number;
  netAmount: number;
  k401: number;
  hsa: number;
  federalWithheld: number;
  stateWithheld: number;
  localWithheld: number;
  ficaWithheld: number;
}): number {
  const explicit = p.federalWithheld + p.stateWithheld + p.localWithheld + p.ficaWithheld;
  const legacy = Math.max(0, p.grossAmount - p.netAmount - p.k401 - p.hsa);
  return roundCents(Math.max(explicit, legacy));
}

// ── Paycheck Deposited (real money) ───────────────────────────────────────────
// The full amount that actually landed in the account: gross wages + tips. In the
// full-deposit model NO tax is withheld, so this is always gross + gratuity — the
// real money — regardless of how a (possibly legacy) entry's netAmount was stored.
// This is the single source of truth for "what was deposited" across the app.
export function calcPaycheckDeposited(p: {
  grossAmount: number;
  gratuityAmount?: number;
}): number {
  return roundCents(p.grossAmount + (p.gratuityAmount ?? 0));
}

// ── Badge Counts ──────────────────────────────────────────────────────────────

export function calcOverdueBills(bills: Bill[], now: Date): number {
  return bills.filter((b) => b.isActive && new Date(b.nextDue) < now).length;
}

// YYYY-MM of the month directly before `monthKey` (also YYYY-MM).
function prevMonthKeyOf(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, (m || 1) - 2, 1); // m is 1-based → m-2 lands on the prior month
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Counts budget categories over their cap THIS month. With `rolloverEnabled`, this
// mirrors the Planning and Dashboard views: last month's overspend carries into
// this month's usage (cap unchanged), so a category pushed over by a rolled-over
// deficit counts here too. Without it, only raw this-month spend is compared — the
// two stay consistent so the nav badge can never disagree with the Planning card.
export function calcOverBudget(
  budgets: Budget[],
  transactions: Transaction[],
  monthKey: string,
  rolloverEnabled = false,
): number {
  const prevKey = rolloverEnabled ? prevMonthKeyOf(monthKey) : null;
  const spentIn = (cat: string, key: string) =>
    transactions
      .filter((t) => t.type === 'expense' && t.date.startsWith(key) && t.category === cat)
      .reduce((s, t) => s + t.amount, 0);
  return budgets.filter((b) => {
    const monthly = normalizeMonthlyBudget(b.amount, b.period);
    const spent = spentIn(b.category, monthKey);
    const deficit = prevKey ? calcRolloverDeficit(monthly, spentIn(b.category, prevKey)) : 0;
    return calcEffectiveSpent(spent, deficit) > monthly;
  }).length;
}
