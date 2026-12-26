import { MOCK_MODE, createMockSheetsClient } from './devMock';
import { google } from 'googleapis';
import type {
  TaxSettings,
  Language,
  PaycheckEntry,
  Transaction,
  Account,
  Budget,
  Bill,
  Goal,
  NetWorthSnapshot,
  Contact,
  Split,
  Loan,
  Funding,
  TrackedSubscription,
} from '@/types';
import { DEFAULT_BUCKET_TARGETS } from '@/types';
import { DEFAULT_TAX_SETTINGS } from './utils';
import { parseCategoryBuckets, serializeCategoryBuckets } from './calculations';
import { withRetryProxy } from './retry';

function getSheetsClient(accessToken: string) {
  // DEV-ONLY test mode (NOVAFI_MOCK=1, never in production): in-memory Sheets.
  if (MOCK_MODE) return createMockSheetsClient() as unknown as ReturnType<typeof realSheetsClient>;
  return realSheetsClient(accessToken);
}

function realSheetsClient(accessToken: string) {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  // Wrap so every Sheets API call transparently retries transient rate-limit /
  // network errors (see lib/retry.ts) — the main resilience win for scaling.
  // 5 retries, 0.5s → 8s (≈15s in total): the Sheets quota is per MINUTE, so the
  // old ≈2s of retries gave up while a burst of saves was still being throttled.
  return withRetryProxy(google.sheets({ version: 'v4', auth }), { retries: 5, baseMs: 500 });
}

// ── Sheet-ID cache ──────────────────────────────────────────────────────────
// A tab's numeric sheetId is stable for the spreadsheet's lifetime, but several
// write paths (row deletes) need it. Caching avoids a `spreadsheets.get` metadata
// round-trip on every write — cutting those operations from ~3 API calls to ~2.
const sheetIdCache = new Map<string, number>(); // key: `${spreadsheetId}:${title}`

type SheetsClient = ReturnType<typeof getSheetsClient>;

async function getSheetId(
  sheets: SheetsClient,
  spreadsheetId: string,
  title: string,
): Promise<number | null> {
  const key = `${spreadsheetId}:${title}`;
  const cached = sheetIdCache.get(key);
  if (cached !== undefined) return cached;
  // One metadata fetch populates every tab's id for this spreadsheet.
  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  for (const s of meta.data.sheets ?? []) {
    const t = s.properties?.title;
    const id = s.properties?.sheetId;
    if (t && typeof id === 'number') sheetIdCache.set(`${spreadsheetId}:${t}`, id);
  }
  return sheetIdCache.get(key) ?? null;
}

// Drops cached ids for a spreadsheet (call after adding/removing a tab).
function invalidateSheetIdCache(spreadsheetId: string): void {
  for (const key of sheetIdCache.keys()) {
    if (key.startsWith(`${spreadsheetId}:`)) sheetIdCache.delete(key);
  }
}

// Creates a tab (with its header row) on demand if it doesn't exist yet. Lets
// features added after a user's spreadsheet was provisioned (Contacts, Splits)
// work without a migration — the tab is materialized on first read/write.
async function ensureSheet(
  sheets: SheetsClient,
  spreadsheetId: string,
  title: string,
  header: string[],
): Promise<void> {
  const existingId = await getSheetId(sheets, spreadsheetId, title);
  if (existingId !== null) return;
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: { requests: [{ addSheet: { properties: { title } } }] },
  });
  invalidateSheetIdCache(spreadsheetId); // new tab → refresh cached ids on next read
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `${title}!A1`,
    valueInputOption: 'RAW',
    requestBody: { values: [header] },
  });
}

const CONTACTS_HEADER = ['id', 'name', 'created_at'];
const SPLITS_HEADER = [
  'id', 'bill_id', 'bill_name', 'contact_id', 'contact_name', 'amount',
  'category', 'account', 'date', 'settled', 'settled_date',
  'fronted_tx_id', 'settle_tx_id', 'repaid_amount', 'repayment_tx_ids',
  'my_share_tx_id',
];
const LOANS_HEADER = [
  'id', 'direction', 'contact_id', 'contact_name', 'account', 'principal',
  'repaid_amount', 'date', 'note', 'settled', 'settled_date',
  'principal_tx_id', 'repayment_tx_ids', 'category', 'group_id',
];
const FUNDING_HEADER = [
  'id', 'description', 'account', 'date', 'participants_json',
  'total_contributed', 'spent', 'contribution_tx_id', 'spend_tx_ids', 'closed',
  'repayments_json', 'kind', 'pool_account_id', 'target', 'contributions_json',
  'reimbursements_json', 'auto_split', 'default_category', 'spend_shares_json',
];
// A `values.get` against a tab that doesn't exist fails with HTTP 400 ("Unable
// to parse range"). We use that to distinguish "tab not provisioned yet" (lazy-
// create it) from real failures (network/auth/5xx), which must propagate rather
// than be masked as an empty result.
function isMissingTabError(err: unknown): boolean {
  const e = err as { code?: number; status?: number; message?: string } | null;
  const code = e?.code ?? e?.status;
  const msg = String(e?.message ?? '');
  return code === 400 || /Unable to parse range/i.test(msg);
}

// ── Settings ─────────────────────────────────────────────────────────────────

// Range that holds the Settings key/value pairs. Exported so the dashboard's
// combined batchGet can request the same range and reuse parseSettingsRows.
export const SETTINGS_RANGE = 'Settings!A2:B100';

/**
 * Pure row→TaxSettings parser. Extracted from getSettings so the combined
 * dashboard batchGet (one round trip for all dashboard data) can reuse the exact
 * same parsing instead of duplicating the field mapping / defaults.
 */
export function parseSettingsRows(rows: string[][]): TaxSettings {
  const map: Record<string, string> = {};
  for (const [k, v] of rows) map[k] = v;

  const get = (key: string, fallback: string) => map[key] ?? fallback;

  return {
    displayName: get('display_name', ''),
    filingStatus: (get('filing_status', DEFAULT_TAX_SETTINGS.filingStatus)) as TaxSettings['filingStatus'],
    payPeriodsPerYear: Number(get('pay_periods_per_year', '26')),
    k401Pct: Number(get('k401_pct', '5')),
    hsaAnnual: Number(get('hsa_annual', '1600')),
    iraAnnual: Number(get('ira_annual', '0')),
    federalRate: Number(get('federal_rate', '22')),
    stateRate: Number(get('state_rate', '3.125')),
    cityRate: Number(get('city_rate', '1.5')),
    ficaSsRate: Number(get('fica_ss_rate', '6.2')),
    ficaSsWageBase: Number(get('fica_ss_wage_base', '176100')),
    ficaMedicareRate: Number(get('fica_medicare_rate', '1.45')),
    useFederalBrackets: get('use_federal_brackets', 'false') === 'true',
    excludeLoansFromNetWorth: get('exclude_loans_from_networth', 'false') === 'true',
    budgetRollover: get('budget_rollover', 'false') === 'true',
    customExpenseCategories: get('custom_expense_categories', '').split('|').filter(Boolean),
    customIncomeCategories: get('custom_income_categories', '').split('|').filter(Boolean),
    hiddenExpenseCategories: get('hidden_expense_categories', '').split('|').filter(Boolean),
    hiddenIncomeCategories: get('hidden_income_categories', '').split('|').filter(Boolean),
    categoryBuckets: parseCategoryBuckets(get('category_buckets', '')),
    bucketTargetNeeds: Number(get('bucket_target_needs', String(DEFAULT_BUCKET_TARGETS.needs))),
    bucketTargetWants: Number(get('bucket_target_wants', String(DEFAULT_BUCKET_TARGETS.wants))),
    bucketTargetSavings: Number(get('bucket_target_savings', String(DEFAULT_BUCKET_TARGETS.savings))),
    language: (get('language', 'en') as Language),
    timeZone: get('time_zone', DEFAULT_TAX_SETTINGS.timeZone),
    dismissedSubscriptions: get('dismissed_subscriptions', '').split('|').filter(Boolean),
    dismissedCancelReminders: get('dismissed_cancel_reminders', '').split('|').filter(Boolean),
    dismissedSuggestions: get('dismissed_suggestions', '').split('|').filter(Boolean),
    dashboardLayout: get('dashboard_layout', '').split('|').filter(Boolean),
    mutedNotifications: get('muted_notifications', '').split('|').filter(Boolean),
    budgetAlertPct: Number(get('budget_alert_pct', '100')) || 100,
    billReminderDays: Number(get('bill_reminder_days', '0')) || 0,
  };
}

export async function getSettings(
  accessToken: string,
  spreadsheetId: string
): Promise<TaxSettings> {
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: SETTINGS_RANGE,
  });
  return parseSettingsRows((res.data.values ?? []) as string[][]);
}

export async function saveSettings(
  accessToken: string,
  spreadsheetId: string,
  settings: TaxSettings
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  const rows: [string, string][] = [
    ['display_name', settings.displayName ?? ''],
    ['filing_status', settings.filingStatus],
    ['pay_periods_per_year', String(settings.payPeriodsPerYear)],
    ['k401_pct', String(settings.k401Pct)],
    ['hsa_annual', String(settings.hsaAnnual)],
    ['ira_annual', String(settings.iraAnnual)],
    ['federal_rate', String(settings.federalRate)],
    ['state_rate', String(settings.stateRate)],
    ['city_rate', String(settings.cityRate)],
    ['fica_ss_rate', String(settings.ficaSsRate)],
    ['fica_ss_wage_base', String(settings.ficaSsWageBase)],
    ['fica_medicare_rate', String(settings.ficaMedicareRate)],
    ['use_federal_brackets', settings.useFederalBrackets ? 'true' : 'false'],
    ['exclude_loans_from_networth', settings.excludeLoansFromNetWorth ? 'true' : 'false'],
    ['budget_rollover', settings.budgetRollover ? 'true' : 'false'],
    ['custom_expense_categories', (settings.customExpenseCategories ?? []).join('|')],
    ['custom_income_categories', (settings.customIncomeCategories ?? []).join('|')],
    ['hidden_expense_categories', (settings.hiddenExpenseCategories ?? []).join('|')],
    ['hidden_income_categories', (settings.hiddenIncomeCategories ?? []).join('|')],
    ['language', settings.language ?? 'en'],
    ['time_zone', settings.timeZone || DEFAULT_TAX_SETTINGS.timeZone],
    // New keys go at the END. This writes positionally from Settings!A2, so
    // reordering would leave a stale trailing row in every existing sheet.
    ['category_buckets', serializeCategoryBuckets(settings.categoryBuckets ?? {})],
    ['bucket_target_needs', String(settings.bucketTargetNeeds ?? DEFAULT_BUCKET_TARGETS.needs)],
    ['bucket_target_wants', String(settings.bucketTargetWants ?? DEFAULT_BUCKET_TARGETS.wants)],
    ['bucket_target_savings', String(settings.bucketTargetSavings ?? DEFAULT_BUCKET_TARGETS.savings)],
    ['dismissed_subscriptions', (settings.dismissedSubscriptions ?? []).join('|')],
    ['dismissed_cancel_reminders', (settings.dismissedCancelReminders ?? []).join('|')],
    ['dismissed_suggestions', (settings.dismissedSuggestions ?? []).join('|')],
    ['dashboard_layout', (settings.dashboardLayout ?? []).join('|')],
    ['muted_notifications', (settings.mutedNotifications ?? []).join('|')],
    ['budget_alert_pct', String(settings.budgetAlertPct ?? 100)],
    ['bill_reminder_days', String(settings.billReminderDays ?? 0)],
  ];
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: 'Settings!A2',
    valueInputOption: 'RAW',
    requestBody: { values: rows },
  });
}

// ── Paychecks ─────────────────────────────────────────────────────────────────

export async function getPaychecks(
  accessToken: string,
  spreadsheetId: string
): Promise<PaycheckEntry[]> {
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Paychecks!A2:L',
  });
  return (res.data.values ?? []).map(rowToPaycheck);
}

function rowToPaycheck(r: string[]): PaycheckEntry {
  return {
    id: r[0] ?? '',
    date: r[1] ?? '',
    grossAmount: Number(r[2] ?? 0),
    federalWithheld: Number(r[3] ?? 0),
    stateWithheld: Number(r[4] ?? 0),
    localWithheld: Number(r[5] ?? 0),
    k401: Number(r[6] ?? 0),
    hsa: Number(r[7] ?? 0),
    netAmount: Number(r[8] ?? 0),
    notes: r[9] ?? '',
    gratuityAmount: Number(r[10] ?? 0),
    ficaWithheld: Number(r[11] ?? 0),
  };
}

export async function addPaycheck(
  accessToken: string,
  spreadsheetId: string,
  entry: PaycheckEntry
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: 'Paychecks!A1',
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: {
      values: [[
        entry.id,
        entry.date,
        entry.grossAmount,
        entry.federalWithheld,
        entry.stateWithheld,
        entry.localWithheld,
        entry.k401,
        entry.hsa,
        entry.netAmount,
        entry.notes,
        entry.gratuityAmount ?? 0,
        entry.ficaWithheld ?? 0,
      ]],
    },
  });
}

export async function deletePaycheck(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Paychecks', id, 'L');
}

// ── Transactions ──────────────────────────────────────────────────────────────

export async function getTransactions(
  accessToken: string,
  spreadsheetId: string
): Promise<Transaction[]> {
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Transactions!A2:K',
    valueRenderOption: 'UNFORMATTED_VALUE',
  });
  // Blank rows (cells cleared by hand in the sheet) are not transactions.
  return (res.data.values ?? []).filter((r) => r?.[0]).map(rowToTransaction);
}

function rowToTransaction(r: string[]): Transaction {
  return {
    id: r[0] ?? '',
    date: r[1] ?? '',
    description: r[2] ?? '',
    amount: Number(r[3] ?? 0),
    type: (r[4] ?? 'expense') as Transaction['type'],
    category: r[5] ?? '',
    account: r[6] ?? '',
    toAccount: r[7] ?? '',
    createdAt: r[8] ?? '',
    splitGroupId: r[9] ?? '',
    // Column K (added Oct 2026) — '|'-joined free-form tags; blank on older rows.
    tags: parseTags(r[10]),
  };
}

function parseTags(cell: string | undefined): string[] | undefined {
  const tags = String(cell ?? '').split('|').map((t) => t.trim()).filter(Boolean);
  return tags.length > 0 ? tags : undefined;
}

// Serialize one transaction to its sheet row (column order = A..K).
function transactionRow(tx: Transaction): (string | number)[] {
  return [
    tx.id, tx.date, tx.description, tx.amount, tx.type, tx.category, tx.account,
    tx.toAccount ?? '', tx.createdAt ?? '', tx.splitGroupId ?? '',
    (tx.tags ?? []).map((t) => t.replace(/\|/g, '').trim()).filter(Boolean).join('|'),
  ];
}

export async function addTransaction(
  accessToken: string,
  spreadsheetId: string,
  tx: Transaction
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: 'Transactions!A1',
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: {
      values: [transactionRow(tx)],
    },
  });
}

// Appends several transaction rows in a single API call — used to write a split
// group atomically (one append, all rows share the splitGroupId).
export async function addTransactions(
  accessToken: string,
  spreadsheetId: string,
  txs: Transaction[]
): Promise<void> {
  if (txs.length === 0) return;
  const sheets = getSheetsClient(accessToken);
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: 'Transactions!A1',
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: {
      values: txs.map(transactionRow),
    },
  });
}

export async function deleteTransaction(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Transactions', id, 'J');
}

export async function updateTransaction(
  accessToken: string,
  spreadsheetId: string,
  tx: Transaction
): Promise<void> {
  await upsertRowsById(accessToken, spreadsheetId, 'Transactions', [transactionRow(tx)]);
}

// Retags the category cell (column F) of specific transactions in place. Used by
// the loan/split category backfill so existing transfers pick up their new
// 'Loan'/'Split' identity WITHOUT delete+append (which would reorder rows). Only
// rows whose id is found are written; returns how many cells were updated.
export async function setTransactionCategories(
  accessToken: string,
  spreadsheetId: string,
  updates: { id: string; category: string }[]
): Promise<number> {
  if (updates.length === 0) return 0;
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Transactions!A2:A',
  });
  const rowById = new Map<string, number>();
  (res.data.values ?? []).forEach((r, i) => {
    const id = r[0] as string;
    if (id && !rowById.has(id)) rowById.set(id, i + 2); // data starts at sheet row 2
  });
  const data = updates
    .map((u) => {
      const row = rowById.get(u.id);
      return row ? { range: `Transactions!F${row}`, values: [[u.category]] } : null;
    })
    .filter((x): x is { range: string; values: string[][] } => x !== null);
  if (data.length === 0) return 0;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: 'RAW', data },
  });
  return data.length;
}

// ── Accounts ──────────────────────────────────────────────────────────────────

export async function getAccounts(
  accessToken: string,
  spreadsheetId: string
): Promise<Account[]> {
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Accounts!A2:R200',
    // Raw cell value: a currency-formatted cell stays a number rather than
    // coming back as "$100.00" → NaN.
    valueRenderOption: 'UNFORMATTED_VALUE',
  });
  // One account per id: a blank row is not an account, and a duplicated row
  // (left by an old racing write) must never show up as a second account.
  const seen = new Set<string>();
  return (res.data.values ?? []).map(rowToAccount).filter((a) => a.id && !seen.has(a.id) && seen.add(a.id));
}

function rowToAccount(r: string[]): Account {
  return {
    id: String(r[0] ?? ''),
    name: String(r[1] ?? ''),
    type: (r[2] ?? 'checking') as Account['type'],
    institution: String(r[3] ?? ''),
    balance: Number(r[4]) || 0,
    last4: String(r[5] ?? ''),
    color: String(r[6] ?? '#6366f1'),
    createdAt: String(r[7] ?? ''),
    // Column I is optional: the starting balance captured when the account was
    // created. Empty/blank → undefined (not 0).
    openingBalance: r[8] === undefined || r[8] === '' ? undefined : Number(r[8]),
    // Column J is optional: a credit card's total limit (Smart Credit Report).
    // Empty/blank → undefined (not 0, which would mean a real $0 limit).
    creditLimit: r[9] === undefined || r[9] === '' ? undefined : Number(r[9]),
    // Column K is optional: statement closing day-of-month (1–31).
    statementDay: r[10] === undefined || r[10] === '' ? undefined : Number(r[10]),
    // Column L is optional: a credit card's purchase APR %, OR a loan's APR
    // (Balance-Transfer Optimizer / loan payoff). Blank → undefined (not 0 = real 0%).
    apr: r[11] === undefined || r[11] === '' ? undefined : Number(r[11]),
    // Columns M/N/O are loan-only: scheduled monthly payment, original term in
    // months, and the id of the account payments are drawn from. Blank → undefined.
    monthlyPayment: r[12] === undefined || r[12] === '' ? undefined : Number(r[12]),
    termMonths: r[13] === undefined || r[13] === '' ? undefined : Number(r[13]),
    paymentAccountId: r[14] === undefined || r[14] === '' ? undefined : String(r[14]),
    // Column P is optional: the low-balance safeguard buffer (checking/savings/
    // cash). Blank → undefined (not 0 = a real $0 guard the user explicitly set).
    minBalance: r[15] === undefined || r[15] === '' ? undefined : Number(r[15]),
    // Columns Q/R (credit cards): payment due day and minimum payment.
    dueDay: r[16] === undefined || r[16] === '' ? undefined : Number(r[16]),
    minPayment: r[17] === undefined || r[17] === '' ? undefined : Number(r[17]),
  };
}

function accountRow(account: Account): Row {
  return [account.id, account.name, account.type, account.institution, account.balance, account.last4, account.color, account.createdAt, account.openingBalance ?? '', account.creditLimit ?? '', account.statementDay ?? '', account.apr ?? '', account.monthlyPayment ?? '', account.termMonths ?? '', account.paymentAccountId ?? '', account.minBalance ?? '', account.dueDay ?? '', account.minPayment ?? ''];
}

export async function upsertAccount(
  accessToken: string,
  spreadsheetId: string,
  account: Account
): Promise<void> {
  await upsertRowsById(accessToken, spreadsheetId, 'Accounts', [accountRow(account)]);
}

/**
 * Persist only the accounts whose balance actually changed. `applyTransactionToBalances`
 * (lib/calculations) returns the SAME object reference for untouched accounts, so an
 * identity check decides what to write — avoiding needless Sheets writes. All changed
 * accounts go out in ONE in-place write (a transfer touches two), shared by the
 * transactions / paychecks / loans / splits / settle routes.
 */
export async function persistChangedAccounts(
  accessToken: string,
  spreadsheetId: string,
  before: Account[],
  after: Account[],
): Promise<void> {
  const changed = after.filter((a, i) => a !== before[i]);
  await upsertRowsById(accessToken, spreadsheetId, 'Accounts', changed.map(accountRow));
}

export async function deleteAccount(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Accounts', id, 'H');
}

// ── Goals ─────────────────────────────────────────────────────────────────────

export async function getGoals(
  accessToken: string,
  spreadsheetId: string
): Promise<Goal[]> {
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Goals!A2:H200',
  });
  return parseGoals(res.data.values ?? []);
}

function rowToGoal(r: string[], i: number): Goal {
  return {
    id: r[0] ?? '',
    name: r[1] ?? '',
    targetAmount: Number(r[2] ?? 0),
    currentAmount: Number(r[3] ?? 0),
    deadline: r[4] ?? '',
    icon: r[5] ?? '🎯',
    linkedAccountId: r[6] ?? '',
    position: r[7] !== undefined && r[7] !== '' ? Number(r[7]) : i,
  };
}

function parseGoals(rows: string[][]): Goal[] {
  return rows.map(rowToGoal).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

export async function upsertGoal(
  accessToken: string,
  spreadsheetId: string,
  goal: Goal
): Promise<void> {
  const existing = await getGoals(accessToken, spreadsheetId);
  const maxPos = existing.reduce((m, g) => g.id !== goal.id ? Math.max(m, g.position ?? 0) : m, -1);
  const position = goal.position ?? maxPos + 1;
  await upsertRowsById(accessToken, spreadsheetId, 'Goals', [[goal.id, goal.name, goal.targetAmount, goal.currentAmount, goal.deadline, goal.icon, goal.linkedAccountId ?? '', position]]);
}

export async function reorderGoals(
  accessToken: string,
  spreadsheetId: string,
  items: { id: string; position: number }[]
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Goals!A2:A200',
  });
  const rows = res.data.values ?? [];
  const updates = items.map(({ id, position }) => {
    const rowIdx = rows.findIndex((r) => r[0] === id);
    if (rowIdx === -1) return null;
    const sheetRow = rowIdx + 2;
    return {
      range: `Goals!H${sheetRow}`,
      values: [[position]],
    };
  }).filter(Boolean) as { range: string; values: number[][] }[];

  if (updates.length === 0) return;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: 'RAW', data: updates },
  });
}

export async function deleteGoal(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Goals', id, 'H');
}

// ── Bills ─────────────────────────────────────────────────────────────────────

export async function getBills(
  accessToken: string,
  spreadsheetId: string
): Promise<Bill[]> {
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Bills!A2:M200',
  });
  return (res.data.values ?? []).map(rowToBill);
}

// Shared Bill row parser. Columns I/J (legacy single split) and K (multi-person
// split participants, JSON) are absent on older rows → the bill is treated as
// unsplit or single-split respectively.
function rowToBill(r: string[]): Bill {
  const splitContactId = r[8] ?? '';
  return {
    id: r[0] ?? '',
    name: r[1] ?? '',
    amount: Number(r[2] ?? 0),
    frequency: (r[3] ?? 'monthly') as Bill['frequency'],
    nextDue: r[4] ?? '',
    account: r[5] ?? '',
    category: r[6] ?? '',
    isActive: r[7] === 'true',
    splitContactId,
    splitAmount: splitContactId && r[9] !== undefined && r[9] !== '' ? Number(r[9]) : undefined,
    splitParticipants: parseBillParticipants(r[10]),
    variable: r[11] === 'true',
    loanAccountId: r[12] || undefined,
  };
}

// Column K stores the multi-person split as a JSON array of {contactId, amount}.
// Tolerant of blank/legacy/corrupt cells (→ undefined, i.e. fall back to legacy).
function parseBillParticipants(cell: string | undefined): Bill['splitParticipants'] {
  if (!cell) return undefined;
  try {
    const parsed = JSON.parse(cell);
    if (!Array.isArray(parsed)) return undefined;
    const rows = parsed
      .map((p) => ({ contactId: String(p?.contactId ?? ''), amount: Number(p?.amount ?? 0) }))
      .filter((p) => p.contactId && p.amount > 0);
    return rows.length > 0 ? rows : undefined;
  } catch {
    return undefined;
  }
}

export async function upsertBill(
  accessToken: string,
  spreadsheetId: string,
  bill: Bill
): Promise<void> {
  const participants = bill.splitParticipants && bill.splitParticipants.length > 0
    ? JSON.stringify(bill.splitParticipants)
    : '';
  await upsertRowsById(accessToken, spreadsheetId, 'Bills', [[
        bill.id, bill.name, bill.amount, bill.frequency, bill.nextDue,
        bill.account, bill.category, String(bill.isActive),
        bill.splitContactId ?? '', bill.splitAmount ?? '', participants,
        String(bill.variable ?? false), bill.loanAccountId ?? '',
      ]]);
}

// ── Budgets ───────────────────────────────────────────────────────────────────

// Guard-rail for upsertBudgets: the Budgets range holds ~199 rows, and a payload
// larger than this means a bug upstream, not a real user with 100+ budgets.
const MAX_BULK_BUDGETS = 100;

export async function getBudgets(
  accessToken: string,
  spreadsheetId: string
): Promise<Budget[]> {
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Budgets!A2:E200',
  });
  return parseBudgets(res.data.values ?? []);
}

function rowToBudget(r: string[], i: number): Budget {
  return {
    id: r[0] ?? '',
    category: r[1] ?? '',
    amount: Number(r[2] ?? 0),
    period: (r[3] ?? 'monthly') as Budget['period'],
    position: r[4] !== undefined && r[4] !== '' ? Number(r[4]) : i,
  };
}

function parseBudgets(rows: string[][]): Budget[] {
  return rows.map(rowToBudget).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

export async function upsertBudget(
  accessToken: string,
  spreadsheetId: string,
  budget: Budget
): Promise<void> {
  const existing = await getBudgets(accessToken, spreadsheetId);
  const maxPos = existing.reduce((m, b) => b.id !== budget.id ? Math.max(m, b.position ?? 0) : m, -1);
  const position = budget.position ?? maxPos + 1;
  await upsertRowsById(accessToken, spreadsheetId, 'Budgets', [[budget.id, budget.category, budget.amount, budget.period, position]]);
}

// Write MANY budgets in one shot. `upsertBudget` costs 3 Sheets calls per row
// (read → deleteRowById → append) and `deleteRowById` resolves a ROW INDEX before
// deleting — so firing several concurrently races on shifting indices and can
// delete the wrong budget. The 50/30/20 generator writes a whole bucket at once,
// so it rewrites the sheet instead: read, merge, clear, write. Three calls total,
// no index race, whatever the row count.
//
// Rows are matched by id, falling back to category — the generator proposes a
// budget for a category that may already have one under a different id, and two
// budgets for the same category is a state the UI never intends.
export async function upsertBudgets(
  accessToken: string,
  spreadsheetId: string,
  incoming: Budget[]
): Promise<void> {
  if (incoming.length === 0) return;
  if (incoming.length > MAX_BULK_BUDGETS) {
    throw new Error(`Too many budgets in one write (${incoming.length} > ${MAX_BULK_BUDGETS})`);
  }

  const existing = await getBudgets(accessToken, spreadsheetId);
  const merged = [...existing];
  let maxPos = existing.reduce((m, b) => Math.max(m, b.position ?? 0), -1);

  for (const b of incoming) {
    const at = merged.findIndex((e) => (b.id && e.id === b.id) || e.category === b.category);
    if (at === -1) {
      merged.push({ ...b, position: b.position ?? ++maxPos });
    } else {
      // Keep the row's existing id and slot so reordering survives the rewrite.
      merged[at] = { ...merged[at], ...b, id: merged[at].id, position: merged[at].position };
    }
  }

  const sheets = getSheetsClient(accessToken);
  await sheets.spreadsheets.values.clear({ spreadsheetId, range: 'Budgets!A2:E200' });
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: 'Budgets!A2',
    valueInputOption: 'RAW',
    requestBody: {
      values: merged.map((b, i) => [b.id, b.category, b.amount, b.period, b.position ?? i]),
    },
  });
}

export async function reorderBudgets(
  accessToken: string,
  spreadsheetId: string,
  items: { id: string; position: number }[]
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Budgets!A2:A200',
  });
  const rows = res.data.values ?? [];
  const updates = items.map(({ id, position }) => {
    const rowIdx = rows.findIndex((r) => r[0] === id);
    if (rowIdx === -1) return null;
    const sheetRow = rowIdx + 2; // 1-indexed + header
    return {
      range: `Budgets!E${sheetRow}`,
      values: [[position]],
    };
  }).filter(Boolean) as { range: string; values: number[][] }[];

  if (updates.length === 0) return;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: 'RAW', data: updates },
  });
}

export async function deleteBudget(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Budgets', id, 'E');
}

export async function deleteBill(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Bills', id, 'J');
}

// ── Contacts (people you split bills with) ─────────────────────────────────────

export async function getContacts(
  accessToken: string,
  spreadsheetId: string
): Promise<Contact[]> {
  const sheets = getSheetsClient(accessToken);
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'Contacts!A2:C500',
    });
    return (res.data.values ?? []).map((r) => ({
      id: r[0] ?? '',
      name: r[1] ?? '',
      createdAt: r[2] ?? '',
    }));
  } catch (err) {
    // Only treat a missing tab (spreadsheet provisioned before this feature) as
    // "empty + create"; let real errors surface.
    if (!isMissingTabError(err)) throw err;
    await ensureSheet(sheets, spreadsheetId, 'Contacts', CONTACTS_HEADER);
    return [];
  }
}

export async function upsertContact(
  accessToken: string,
  spreadsheetId: string,
  contact: Contact
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  await ensureSheet(sheets, spreadsheetId, 'Contacts', CONTACTS_HEADER);
  await upsertRowsById(accessToken, spreadsheetId, 'Contacts', [[contact.id, contact.name, contact.createdAt]]);
}

export async function deleteContact(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Contacts', id, 'C');
}

// ── Splits (per-payment "owed to you" records) ─────────────────────────────────

export async function getSplits(
  accessToken: string,
  spreadsheetId: string
): Promise<Split[]> {
  const sheets = getSheetsClient(accessToken);
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'Splits!A2:P1000',
    });
    return (res.data.values ?? []).map((r) => ({
      id: r[0] ?? '',
      billId: r[1] ?? '',
      billName: r[2] ?? '',
      contactId: r[3] ?? '',
      contactName: r[4] ?? '',
      amount: Number(r[5] ?? 0),
      category: r[6] ?? '',
      account: r[7] ?? '',
      date: r[8] ?? '',
      settled: r[9] === 'true',
      settledDate: r[10] ?? '',
      frontedTxId: r[11] ?? '',
      settleTxId: r[12] ?? '',
      repaidAmount: Number(r[13] ?? 0),
      repaymentTxIds: String(r[14] ?? '').split('|').filter(Boolean),
      myShareTxId: r[15] ?? '',
    }));
  } catch (err) {
    if (!isMissingTabError(err)) throw err;
    await ensureSheet(sheets, spreadsheetId, 'Splits', SPLITS_HEADER);
    return [];
  }
}

export async function upsertSplit(
  accessToken: string,
  spreadsheetId: string,
  split: Split
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  await ensureSheet(sheets, spreadsheetId, 'Splits', SPLITS_HEADER);
  await upsertRowsById(accessToken, spreadsheetId, 'Splits', [splitRow(split)]);
}

function splitRow(split: Split): Row {
  return [
    split.id, split.billId, split.billName, split.contactId, split.contactName,
    split.amount, split.category, split.account, split.date,
    String(split.settled), split.settledDate,
    split.frontedTxId ?? '', split.settleTxId ?? '',
    split.repaidAmount ?? 0, (split.repaymentTxIds ?? []).join('|'),
    split.myShareTxId ?? '',
  ];
}

/** Several splits in one in-place write (bulk settle). */
export async function upsertSplits(accessToken: string, spreadsheetId: string, splits: Split[]): Promise<void> {
  if (splits.length === 0) return;
  await ensureSheet(getSheetsClient(accessToken), spreadsheetId, 'Splits', SPLITS_HEADER);
  await upsertRowsById(accessToken, spreadsheetId, 'Splits', splits.map(splitRow));
}

export async function deleteSplit(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Splits', id, 'O');
}

// ── Funding (treasurer-held group money pools) ─────────────────────────────────

export async function getFundings(
  accessToken: string,
  spreadsheetId: string
): Promise<Funding[]> {
  const sheets = getSheetsClient(accessToken);
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'Funding!A2:S1000',
    });
    return (res.data.values ?? []).map((r) => {
      let participants: Funding['participants'] = [];
      try { participants = JSON.parse(String(r[4] ?? '[]')); } catch { participants = []; }
      let repayments: Funding['repayments'] = [];
      try { repayments = JSON.parse(String(r[10] ?? '[]')); } catch { repayments = []; }
      let contributions: Funding['contributions'] = [];
      try { contributions = JSON.parse(String(r[14] ?? '[]')); } catch { contributions = []; }
      let reimbursements: Funding['reimbursements'] = [];
      try { reimbursements = JSON.parse(String(r[15] || '[]')); } catch { reimbursements = []; }
      // Legacy rows (pre-real-pool) have no kind column → they're virtual.
      let spendShares: Funding['spendShares'];
      try { spendShares = r[18] ? JSON.parse(String(r[18])) : undefined; } catch { spendShares = undefined; }
      const kind: Funding['kind'] = r[11] === 'real' ? 'real' : 'virtual';
      return {
        id: r[0] ?? '',
        description: r[1] ?? '',
        account: r[2] ?? '',
        date: r[3] ?? '',
        kind,
        participants,
        totalContributed: Number(r[5] ?? 0),
        spent: Number(r[6] ?? 0),
        contributionTxId: r[7] ?? '',
        spendTxIds: String(r[8] ?? '').split('|').filter(Boolean),
        closed: r[9] === 'true',
        repayments,
        poolAccountId: r[12] ? String(r[12]) : undefined,
        target: r[13] === undefined || r[13] === '' ? undefined : Number(r[13]),
        contributions,
        reimbursements,
        ...(r[16] === 'true' ? { autoSplit: true } : {}),
        ...(r[17] ? { defaultCategory: String(r[17]) } : {}),
        ...(spendShares ? { spendShares } : {}),
      };
    });
  } catch (err) {
    if (!isMissingTabError(err)) throw err;
    await ensureSheet(sheets, spreadsheetId, 'Funding', FUNDING_HEADER);
    return [];
  }
}

export async function upsertFunding(
  accessToken: string,
  spreadsheetId: string,
  funding: Funding
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  await ensureSheet(sheets, spreadsheetId, 'Funding', FUNDING_HEADER);
  await upsertRowsById(accessToken, spreadsheetId, 'Funding', [[
        funding.id, funding.description, funding.account, funding.date,
        JSON.stringify(funding.participants ?? []),
        funding.totalContributed, funding.spent,
        funding.contributionTxId ?? '', (funding.spendTxIds ?? []).join('|'),
        String(funding.closed),
        JSON.stringify(funding.repayments ?? []),
        funding.kind ?? 'virtual', funding.poolAccountId ?? '', funding.target ?? '',
        JSON.stringify(funding.contributions ?? []),
        JSON.stringify(funding.reimbursements ?? []),
        funding.autoSplit ? 'true' : '',
        funding.defaultCategory ?? '',
        Object.keys(funding.spendShares ?? {}).length ? JSON.stringify(funding.spendShares) : '',
      ]]);
}

export async function deleteFunding(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Funding', id, 'K');
}

// ── Loans (personal lend/borrow IOUs) ──────────────────────────────────────────

export async function getLoans(
  accessToken: string,
  spreadsheetId: string
): Promise<Loan[]> {
  const sheets = getSheetsClient(accessToken);
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'Loans!A2:O1000',
    });
    return (res.data.values ?? []).map((r) => ({
      id: r[0] ?? '',
      direction: (r[1] === 'borrowed' ? 'borrowed' : 'lent') as Loan['direction'],
      contactId: r[2] ?? '',
      contactName: r[3] ?? '',
      account: r[4] ?? '',
      principal: Number(r[5] ?? 0),
      repaidAmount: Number(r[6] ?? 0),
      date: r[7] ?? '',
      note: r[8] ?? '',
      settled: r[9] === 'true',
      settledDate: r[10] ?? '',
      principalTxId: r[11] ?? '',
      repaymentTxIds: String(r[12] ?? '').split('|').filter(Boolean),
      category: r[13] ?? '', // legacy rows (col absent) → uncategorized
      groupId: r[14] || undefined, // shared id for multi-person loans; '' → standalone
    }));
  } catch (err) {
    if (!isMissingTabError(err)) throw err;
    await ensureSheet(sheets, spreadsheetId, 'Loans', LOANS_HEADER);
    return [];
  }
}

export async function upsertLoan(
  accessToken: string,
  spreadsheetId: string,
  loan: Loan
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  await ensureSheet(sheets, spreadsheetId, 'Loans', LOANS_HEADER);
  await upsertRowsById(accessToken, spreadsheetId, 'Loans', [loanRow(loan)]);
}

function loanRow(loan: Loan): Row {
  return [
    loan.id, loan.direction, loan.contactId, loan.contactName, loan.account,
    loan.principal, loan.repaidAmount, loan.date, loan.note,
    String(loan.settled), loan.settledDate, loan.principalTxId,
    (loan.repaymentTxIds ?? []).join('|'), loan.category ?? '', loan.groupId ?? '',
  ];
}

/** Several loans in one in-place write (bulk settle). */
export async function upsertLoans(accessToken: string, spreadsheetId: string, loans: Loan[]): Promise<void> {
  if (loans.length === 0) return;
  await ensureSheet(getSheetsClient(accessToken), spreadsheetId, 'Loans', LOANS_HEADER);
  await upsertRowsById(accessToken, spreadsheetId, 'Loans', loans.map(loanRow));
}

export async function deleteLoan(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Loans', id, 'M');
}

// ── Net Worth History ─────────────────────────────────────────────────────────

async function ensureNetWorthHistorySheet(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  const existingId = await getSheetId(sheets, spreadsheetId, 'NetWorthHistory');
  if (existingId !== null) return;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{ addSheet: { properties: { title: 'NetWorthHistory' } } }],
    },
  });
  invalidateSheetIdCache(spreadsheetId); // new tab → refresh cached ids on next read
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: 'NetWorthHistory!A1',
    valueInputOption: 'RAW',
    requestBody: { values: [NET_WORTH_HEADER] },
  });
}

const NET_WORTH_HEADER = ['id', 'date', 'month', 'netWorth', 'creditUtil', 'total', 'liquid'];

// Range that holds the net-worth snapshots. Exported so the dashboard's combined
// batchGet can request the same range and reuse parseNetWorthRows. Column E
// (creditUtil) feeds the Smart Credit Report trend; F/G hold the total and liquid
// net worth so the chart can follow the "exclude loans" setting either way.
export const NET_WORTH_RANGE = 'NetWorthHistory!A2:G';

const optionalNumber = (v: string | undefined) => (v === undefined || v === '' ? null : Number(v));

/** Pure row→NetWorthSnapshot parser, shared by getNetWorthHistory and the dashboard batch. */
export function parseNetWorthRows(rows: string[][]): NetWorthSnapshot[] {
  return rows.map((r) => ({
    id: r[0] ?? '',
    date: r[1] ?? '',
    month: r[2] ?? '',
    netWorth: Number(r[3] ?? 0),
    // Column E optional/legacy — blank on rows snapshotted before this existed
    // or when no card had a limit that month.
    creditUtil: optionalNumber(r[4]),
    // F/G blank on rows saved before Oct 2026.
    total: optionalNumber(r[5]),
    liquid: optionalNumber(r[6]),
  }));
}

export async function getNetWorthHistory(
  accessToken: string,
  spreadsheetId: string
): Promise<NetWorthSnapshot[]> {
  const sheets = getSheetsClient(accessToken);
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: NET_WORTH_RANGE,
    });
    return parseNetWorthRows((res.data.values ?? []) as string[][]);
  } catch {
    await ensureNetWorthHistorySheet(accessToken, spreadsheetId);
    return [];
  }
}

/**
 * Save this month's net worth, updating the month's row in place (one row per
 * month, keyed by id `nw_<YYYY-MM>`) so the stored value tracks the latest
 * balance instead of freezing at the first dashboard visit of the month.
 */
export async function upsertNetWorthSnapshot(
  accessToken: string,
  spreadsheetId: string,
  snapshot: NetWorthSnapshot
): Promise<void> {
  await ensureNetWorthHistorySheet(accessToken, spreadsheetId);
  const sheets = getSheetsClient(accessToken);
  const row = [
    snapshot.id, snapshot.date, snapshot.month, snapshot.netWorth,
    snapshot.creditUtil ?? '', snapshot.total ?? '', snapshot.liquid ?? '',
  ];
  const idsRes = await sheets.spreadsheets.values.get({ spreadsheetId, range: 'NetWorthHistory!A2:A' });
  const index = (idsRes.data.values ?? []).findIndex((r) => r[0] === snapshot.id);
  if (index >= 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `NetWorthHistory!A${index + 2}`,
      valueInputOption: 'RAW',
      requestBody: { values: [row] },
    });
    return;
  }
  // New month: append, and (re)label the header so sheets created before the
  // total/liquid columns existed get them named.
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: 'RAW', data: [{ range: 'NetWorthHistory!A1', values: [NET_WORTH_HEADER] }] },
  });
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: 'NetWorthHistory!A1',
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [row] },
  });
}

// ── Batch reads (reduces quota usage) ────────────────────────────────────────

export type DashboardData = {
  paychecks: PaycheckEntry[];
  transactions: Transaction[];
  accounts: Account[];
  bills: Bill[];
  budgets: Budget[];
  goals: Goal[];
  settings: TaxSettings;
  netWorthHistory: NetWorthSnapshot[];
};

// Parses the 7 always-present dashboard ranges (everything except NetWorthHistory)
// from a batchGet response. Shared by the fast path and the legacy fallback below.
function parseDashboardCore(
  vr: { values?: unknown[][] | null }[],
): Omit<DashboardData, 'netWorthHistory'> {
  // Same row parsers as the per-resource getters — the dashboard used to carry
  // its own copies, which silently missed newer columns (card due day/minimum,
  // budget/goal order), so Home and the bell disagreed with the other pages.
  const rows = (i: number) => (vr[i]?.values ?? []) as string[][];
  const paychecks = rows(0).map(rowToPaycheck);
  const transactions = rows(1).map(rowToTransaction);
  const accounts = rows(2).map(rowToAccount);
  const bills = rows(3).map(rowToBill);
  const budgets = parseBudgets(rows(4));
  const goals = parseGoals(rows(5));
  const settings = parseSettingsRows(rows(6));

  return { paychecks, transactions, accounts, bills, budgets, goals, settings };
}

/**
 * Fetches everything the dashboard needs in a single batchGet — the 6 main data
 * sheets PLUS Settings and NetWorthHistory — collapsing what used to be three
 * parallel Sheets round trips (dashboard batch + getSettings + getNetWorthHistory)
 * into one. Settings always exists, so it's safe to include. NetWorthHistory may
 * be absent on a legacy spreadsheet (which would 400 the whole batch), so on
 * failure we fall back to the 7 always-present ranges plus the auto-creating
 * getNetWorthHistory getter — the original two-call behavior.
 */
const DASHBOARD_CORE_RANGES = [
  'Paychecks!A2:L',
  'Transactions!A2:K',
  'Accounts!A2:R200',
  'Bills!A2:M200',
  'Budgets!A2:E200',
  'Goals!A2:H200',
  SETTINGS_RANGE,
];

export async function batchGetDashboardData(
  accessToken: string,
  spreadsheetId: string
): Promise<DashboardData> {
  const sheets = getSheetsClient(accessToken);
  // Numeric cells must come back as numbers — currency-formatted cells would
  // otherwise return "$100.00" strings that Number() turns into NaN.
  const opts = { valueRenderOption: 'UNFORMATTED_VALUE' as const };

  try {
    const res = await sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges: [...DASHBOARD_CORE_RANGES, NET_WORTH_RANGE],
      ...opts,
    });
    const vr = res.data.valueRanges ?? [];
    return {
      ...parseDashboardCore(vr),
      netWorthHistory: parseNetWorthRows((vr[7]?.values ?? []) as string[][]),
    };
  } catch {
    // Legacy sheet without the NetWorthHistory tab → fetch the safe ranges plus
    // the snapshot history (which auto-creates the tab) separately.
    const [res, netWorthHistory] = await Promise.all([
      sheets.spreadsheets.values.batchGet({ spreadsheetId, ranges: DASHBOARD_CORE_RANGES, ...opts }),
      getNetWorthHistory(accessToken, spreadsheetId),
    ]);
    return { ...parseDashboardCore(res.data.valueRanges ?? []), netWorthHistory };
  }
}

/**
 * Generic multi-sheet batch read used by the /api/batch endpoint so a page can
 * pull everything it needs in one round trip (and one Sheets quota hit) instead
 * of N parallel requests — same idea as batchGetDashboardData, but driven by the
 * caller's requested keys.
 *
 * The always-present sheets are fetched in a single spreadsheets.values.batchGet.
 * Contacts/Splits are NOT batched: their tabs may not exist on older spreadsheets
 * and a missing range fails the whole batchGet — so they go through their own
 * getters, which auto-create the tab on first use. All reads run concurrently.
 */
export type BatchKey = keyof BatchResult;

type BatchResult = {
  accounts: Account[];
  transactions: Transaction[];
  bills: Bill[];
  paychecks: PaycheckEntry[];
  budgets: Budget[];
  goals: Goal[];
  contacts: Contact[];
  splits: Split[];
  loans: Loan[];
  funding: Funding[];
  settings: TaxSettings;
  subscriptions: TrackedSubscription[];
};

// Keys fetched via their own getter (auto-create a missing tab, or non-array
// shape) rather than the shared batchGet of always-present array sheets.
type NonBatchableKey = 'contacts' | 'splits' | 'loans' | 'funding' | 'settings' | 'subscriptions';

// Sheets that always exist and carry no auto-create fallback — safe to batchGet.
const BATCHABLE_SHEETS: Record<
  Exclude<BatchKey, NonBatchableKey>,
  { range: string; parse: (rows: string[][]) => unknown[] }
> = {
  accounts:     { range: 'Accounts!A2:R200',  parse: (rows) => rows.map(rowToAccount) },
  transactions: { range: 'Transactions!A2:K', parse: (rows) => rows.map(rowToTransaction) },
  bills:        { range: 'Bills!A2:M200',     parse: (rows) => rows.map(rowToBill) },
  paychecks:    { range: 'Paychecks!A2:L',    parse: (rows) => rows.map(rowToPaycheck) },
  budgets:      { range: 'Budgets!A2:E200',   parse: parseBudgets },
  goals:        { range: 'Goals!A2:H200',     parse: parseGoals },
};

export const BATCH_KEYS = [
  ...Object.keys(BATCHABLE_SHEETS),
  'contacts',
  'splits',
  'loans',
  'funding',
  'settings',
  'subscriptions',
] as BatchKey[];

export async function batchGetSheets(
  accessToken: string,
  spreadsheetId: string,
  keys: BatchKey[]
): Promise<Partial<BatchResult>> {
  const out: Partial<BatchResult> = {};
  const assign = out as Record<BatchKey, unknown>;

  const batched = keys.filter(
    (k): k is Exclude<BatchKey, NonBatchableKey> => k in BATCHABLE_SHEETS
  );

  const tasks: Promise<void>[] = [];

  if (batched.length > 0) {
    tasks.push((async () => {
      const sheets = getSheetsClient(accessToken);
      const res = await sheets.spreadsheets.values.batchGet({
        spreadsheetId,
        ranges: batched.map((k) => BATCHABLE_SHEETS[k].range),
        // Numeric cells must come back as numbers, not "$100.00" strings → NaN.
        valueRenderOption: 'UNFORMATTED_VALUE',
      });
      const vr = res.data.valueRanges ?? [];
      batched.forEach((k, i) => {
        assign[k] = BATCHABLE_SHEETS[k].parse((vr[i]?.values ?? []) as string[][]);
      });
    })());
  }

  if (keys.includes('contacts')) {
    tasks.push(getContacts(accessToken, spreadsheetId).then((c) => { assign.contacts = c; }));
  }
  if (keys.includes('splits')) {
    tasks.push(getSplits(accessToken, spreadsheetId).then((s) => { assign.splits = s; }));
  }
  if (keys.includes('loans')) {
    tasks.push(getLoans(accessToken, spreadsheetId).then((l) => { assign.loans = l; }));
  }
  if (keys.includes('funding')) {
    tasks.push(getFundings(accessToken, spreadsheetId).then((f) => { assign.funding = f; }));
  }
  if (keys.includes('settings')) {
    tasks.push(getSettings(accessToken, spreadsheetId).then((s) => { assign.settings = s; }));
  }
  if (keys.includes('subscriptions')) {
    tasks.push(getSubscriptions(accessToken, spreadsheetId).then((s) => { assign.subscriptions = s; }));
  }

  await Promise.all(tasks);
  return out;
}

// ── Subscriptions ─────────────────────────────────────────────────────────────

const SUBSCRIPTIONS_HEADER = [
  'id', 'merchant', 'amount', 'frequency', 'start_date',
  'category', 'account', 'is_active', 'notes',
];

function rowToTrackedSubscription(r: string[]): TrackedSubscription {
  return {
    id: r[0] ?? '',
    merchant: r[1] ?? '',
    amount: Number(r[2] ?? 0),
    frequency: (r[3] ?? 'monthly') as TrackedSubscription['frequency'],
    startDate: r[4] ?? '',
    category: r[5] ?? '',
    account: r[6] ?? '',
    isActive: r[7] !== 'false',
    notes: r[8] ?? '',
  };
}

function subscriptionToRow(s: TrackedSubscription): (string | number | boolean)[] {
  return [
    s.id, s.merchant, s.amount, s.frequency, s.startDate,
    s.category, s.account, String(s.isActive), s.notes,
  ];
}

export async function getSubscriptions(
  accessToken: string,
  spreadsheetId: string,
): Promise<TrackedSubscription[]> {
  const sheets = getSheetsClient(accessToken);
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'Subscriptions!A2:I',
    });
    return (res.data.values ?? []).map(rowToTrackedSubscription).filter((s) => s.id);
  } catch (err) {
    if (isMissingTabError(err)) return [];
    throw err;
  }
}

export async function upsertSubscription(
  accessToken: string,
  spreadsheetId: string,
  sub: TrackedSubscription,
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  await ensureSheet(sheets, spreadsheetId, 'Subscriptions', SUBSCRIPTIONS_HEADER);
  const existing = await getSubscriptions(accessToken, spreadsheetId);
  const index = existing.findIndex((s) => s.id === sub.id);
  if (index >= 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Subscriptions!A${index + 2}`,
      valueInputOption: 'RAW',
      requestBody: { values: [subscriptionToRow(sub)] },
    });
  } else {
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: 'Subscriptions!A1',
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [subscriptionToRow(sub)] },
    });
  }
}

export async function deleteSubscription(
  accessToken: string,
  spreadsheetId: string,
  id: string,
): Promise<void> {
  await deleteRowById(accessToken, spreadsheetId, 'Subscriptions', id, 'I');
}

// ── All-or-nothing writes ─────────────────────────────────────────────────────
// `spreadsheets.batchUpdate` applies every request or none ("if any request is not
// valid, the entire request fails and nothing is applied"), across tabs. Bulk edits
// and undo go through it so they can never be left half done.

type Cell = string | number | boolean;
type SheetRequest = Record<string, unknown>;

const cellData = (v: Cell) =>
  v === '' ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : typeof v === 'boolean' ? { boolValue: v } : { stringValue: v } };

/** Overwrite cells starting at a data row (0 = first row under the header). */
const updateCellsRequest = (sheetId: number, dataRow: number, columnIndex: number, values: Cell[]): SheetRequest => ({
  updateCells: { start: { sheetId, rowIndex: dataRow + 1, columnIndex }, rows: [{ values: values.map(cellData) }], fields: 'userEnteredValue' },
});

/** The saved rows are not what the caller expected (edited or deleted since). Nothing was written. */
export class RowsChangedError extends Error {}

export type CategoryUpdate = { id: string; from: string; to: string };

/**
 * Set the category of many transactions and split records in ONE atomic write that
 * touches nothing but the category cells. Every row must still exist and still have
 * its `from` category, otherwise RowsChangedError is thrown and nothing is written.
 */
export async function setCategories(
  accessToken: string,
  spreadsheetId: string,
  updates: { transactions: CategoryUpdate[]; splits: CategoryUpdate[] },
): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  const jobs = [
    { tab: 'Transactions', column: 5, items: updates.transactions },
    { tab: 'Splits', column: 6, items: updates.splits },
  ].filter((j) => j.items.length);
  if (!jobs.length) return;
  const res = await sheets.spreadsheets.values.batchGet({ spreadsheetId, ranges: jobs.map((j) => `${j.tab}!A2:${columnLetter(j.column)}`), valueRenderOption: 'UNFORMATTED_VALUE' });
  const requests: SheetRequest[] = [];
  for (const [n, { tab, column, items }] of jobs.entries()) {
    const sheetId = await getSheetId(sheets, spreadsheetId, tab);
    if (sheetId === null) throw new RowsChangedError(`${tab} is missing`);
    const rows = (res.data.valueRanges?.[n]?.values ?? []) as Cell[][];
    const byId = new Map(items.map((u) => [u.id, u]));
    const found = new Set<string>();
    rows.forEach((r, i) => {
      const u = byId.get(String(r?.[0] ?? ''));
      if (!u) return;
      if (String(r[column] ?? '') !== u.from) throw new RowsChangedError(`${tab} ${u.id} changed`);
      found.add(u.id);
      requests.push(updateCellsRequest(sheetId, i, column, [u.to]));
    });
    const missing = items.find((u) => !found.has(u.id));
    if (missing) throw new RowsChangedError(`${tab} ${missing.id} is gone`);
  }
  await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
}

const columnLetter = (index: number) => String.fromCharCode(65 + index);

// ── Nova action history (undo) ────────────────────────────────────────────────
// Each confirmed Nova action stores the raw rows it changed, before and after
// (lib/ai/history.ts), in the NovaActions tab. Raw rows keep this independent of
// record types: undo writes back exactly the cells that were there.

/** Data rows of several tabs in one read, by tab name; a tab that doesn't exist yet is []. */
export async function readRawTabs(accessToken: string, spreadsheetId: string, tabs: readonly string[]): Promise<Record<string, Cell[][]>> {
  const sheets = getSheetsClient(accessToken);
  const out: Record<string, Cell[][]> = Object.fromEntries(tabs.map((t) => [t, []]));
  const existing: string[] = [];
  for (const t of tabs) if ((await getSheetId(sheets, spreadsheetId, t)) !== null) existing.push(t);
  if (!existing.length) return out;
  const res = await sheets.spreadsheets.values.batchGet({ spreadsheetId, ranges: existing.map((t) => `${t}!A2:Z`), valueRenderOption: 'UNFORMATTED_VALUE' });
  existing.forEach((t, i) => { out[t] = (res.data.valueRanges?.[i]?.values ?? []) as Cell[][]; });
  return out;
}

export type RawWrites = {
  /** Overwrite cells of an existing row. `row` is the data-row index from readRawTabs. */
  cells: { tab: string; row: number; column: number; values: Cell[] }[];
  deletes: { tab: string; row: number }[];
  appends: { tab: string; values: Cell[] }[];
};

/** Apply raw cell writes, appends and row deletes as one atomic write. */
export async function writeRawRows(accessToken: string, spreadsheetId: string, w: RawWrites): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  const idOf = async (tab: string) => {
    const id = await getSheetId(sheets, spreadsheetId, tab);
    if (id === null) throw new RowsChangedError(`${tab} is missing`);
    return id;
  };
  const requests: SheetRequest[] = [];
  for (const c of w.cells) requests.push(updateCellsRequest(await idOf(c.tab), c.row, c.column, c.values));
  for (const a of w.appends) requests.push({ appendCells: { sheetId: await idOf(a.tab), rows: [{ values: a.values.map(cellData) }], fields: 'userEnteredValue' } });
  // Requests run in order: deletes go last and bottom-up, so no row index above has moved.
  for (const d of [...w.deletes].sort((a, b) => b.row - a.row)) {
    requests.push({ deleteDimension: { range: { sheetId: await idOf(d.tab), dimension: 'ROWS', startIndex: d.row + 1, endIndex: d.row + 2 } } });
  }
  if (requests.length) await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
}

export const NOVA_ACTIONS_TAB = 'NovaActions';
const NOVA_ACTIONS_HEADER = ['id', 'created_at', 'tool', 'title', 'undone_at', 'changes_json'];

/** Append one history row and drop the oldest beyond `keep`. */
export async function appendNovaAction(accessToken: string, spreadsheetId: string, row: string[], keep: number): Promise<void> {
  const sheets = getSheetsClient(accessToken);
  await ensureSheet(sheets, spreadsheetId, NOVA_ACTIONS_TAB, NOVA_ACTIONS_HEADER);
  await sheets.spreadsheets.values.append({
    spreadsheetId, range: `${NOVA_ACTIONS_TAB}!A1`, valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS', requestBody: { values: [row] },
  });
  const ids = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${NOVA_ACTIONS_TAB}!A2:A` });
  const extra = (ids.data.values ?? []).length - keep;
  const sheetId = extra > 0 ? await getSheetId(sheets, spreadsheetId, NOVA_ACTIONS_TAB) : null;
  if (sheetId === null) return;
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: { requests: [{ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: 1, endIndex: 1 + extra } } }] },
  });
}

// ── Delete All Data ───────────────────────────────────────────────────────────

// Clears every data row from every known sheet tab (keeps headers).
// Called by the "Delete All Data" safeguarded flow in Settings.
export async function deleteAllData(
  accessToken: string,
  spreadsheetId: string,
): Promise<void> {
  const sheets = getSheetsClient(accessToken);

  // All known tabs that hold data rows (not Settings — that uses key/value rows
  // which we clear to defaults below).
  const dataTabs = [
    'Transactions',
    'Accounts',
    'Bills',
    'Budgets',
    'Goals',
    'Paychecks',
    'Contacts',
    'Splits',
    'Loans',
    'Funding',
    'Subscriptions',
    'Holdings',
    'NetWorthHistory',
    'NovaActions',
  ];

  // Fetch metadata once to know which tabs actually exist.
  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const existingTitles = new Set(
    (meta.data.sheets ?? []).map((s) => s.properties?.title).filter(Boolean),
  );

  // Clear each existing data tab (A2:ZZ clears all rows after the header).
  await Promise.all(
    dataTabs
      .filter((t) => existingTitles.has(t))
      .map((t) =>
        sheets.spreadsheets.values.clear({
          spreadsheetId,
          range: `${t}!A2:ZZ`,
        }),
      ),
  );

  // Reset Settings to defaults (overwrite the key/value rows).
  if (existingTitles.has('Settings')) {
    const { DEFAULT_TAX_SETTINGS } = await import('./utils');
    await saveSettings(accessToken, spreadsheetId, DEFAULT_TAX_SETTINGS as TaxSettings);
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

type Row = (string | number | boolean)[];

/**
 * Insert-or-update rows by their id (column A), IN PLACE.
 *
 * Every upsert used to be "delete the row, then append it again": two writes that
 * each resolve a row NUMBER first. Two saves running at the same time (several
 * paybacks fired together) could therefore delete the wrong row and append the
 * same record twice — that is how one account ended up listed twice. Here an
 * existing row is overwritten where it sits and only new ids are appended, so no
 * row ever moves, a record can't be lost between the delete and the append, and
 * any number of rows costs one read plus at most two writes (less Sheets quota).
 * A row found more than once is healed: the first copy is updated, the rest go.
 * Rows must be full width (blank cells as ''), so a shorter value never leaves a
 * stale cell behind.
 */
async function upsertRowsById(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  rows: Row[],
): Promise<void> {
  if (rows.length === 0) return;
  const sheets = getSheetsClient(accessToken);
  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${sheetName}!A2:A` });
  const ids = (res.data.values ?? []).map((r) => r?.[0]);

  const updates: { range: string; values: Row[] }[] = [];
  const appends: Row[] = [];
  const duplicates = new Set<number>();
  for (const row of rows) {
    const id = row[0];
    const first = id === '' ? -1 : ids.indexOf(id);
    if (first === -1) { appends.push(row); continue; }
    updates.push({ range: `${sheetName}!A${first + 2}`, values: [row] }); // data starts at sheet row 2
    for (let i = first + 1; i < ids.length; i++) if (ids[i] === id) duplicates.add(i);
  }

  if (updates.length) {
    await sheets.spreadsheets.values.batchUpdate({ spreadsheetId, requestBody: { valueInputOption: 'RAW', data: updates } });
  }
  if (duplicates.size) {
    const sheetId = await getSheetId(sheets, spreadsheetId, sheetName);
    if (sheetId !== null) {
      // Bottom-up, so deleting one row never shifts the next one to delete.
      const requests = [...duplicates].sort((a, b) => b - a).map((i) => ({
        deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: i + 1, endIndex: i + 2 } },
      }));
      await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
    }
  }
  if (appends.length) {
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `${sheetName}!A1`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: appends },
    });
  }
}

async function deleteRowById(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  id: string,
  _lastCol: string
) {
  const sheets = getSheetsClient(accessToken);
  const sheetId = await getSheetId(sheets, spreadsheetId, sheetName);
  if (sheetId === null) return;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    // Whole column: a fixed A2:A2000 window silently missed every row past 2,000
    // (updateTransaction = delete + append would then DUPLICATE the row).
    range: `${sheetName}!A2:A`,
  });
  const ids = (res.data.values ?? []).map((r) => r[0]);
  const rowIndex = ids.indexOf(id);
  if (rowIndex === -1) return;

  const rowNumber = rowIndex + 2; // 1-indexed, skip header
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId,
              dimension: 'ROWS',
              startIndex: rowNumber - 1,
              endIndex: rowNumber,
            },
          },
        },
      ],
    },
  });
}
