'use client';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, Search, Pencil, Download, Users, List, Bookmark, BookmarkCheck, ChevronDown, ChevronLeft, ChevronRight, X, Filter, ArrowLeftRight, HandCoins, Wallet, ArrowUpRight, ArrowDownLeft, UserPlus, Trash2, Check, Archive, Split as SplitIcon } from 'lucide-react';
import { LoadError } from '@/components/ui/LoadError';
import { PageHeader } from '@/components/ui/PageHeader';
import { NovaTip } from '@/components/NovaTip';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { FormFill, orBlank } from '@/components/FormFill';
import { PastHint } from '@/components/PastHint';
import { PaymentSplit } from '@/components/PaymentSplit';
import { Suggestions } from '@/components/Suggestions';
import { useSuggestionDismissals } from '@/hooks/useSuggestionDismissals';
import { findCategoryFixes } from '@/lib/suggestions';
import { hasUnadded, mergeLines, mergePeople } from '@/lib/formFill';
import { SwipeToDelete } from '@/components/ui/SwipeToDelete';
import { TransactionsSkeleton } from '@/components/ui/Skeleton';
import { FitText } from '@/components/ui/FitText';
import { Collapsible } from '@/components/ui/Collapsible';
import { buildLoanTx } from '@/lib/loans';
import { formatCurrency, formatCompact, formatDate, generateId, today, dateLocale, matchesRange, parseTagInput, type TxRange } from '@/lib/utils';
import { transactionsToCsv } from '@/lib/csv';
import { calcLoanRemaining } from '@/lib/calculations';
import { peekCache, ensureResources } from '@/lib/client/store';
import { buildSplitTx, groupSplits, isOneOffSplit, myShareRows, planSplitExpense, planSplitGroupEdit, splitPayments, PaidBackError, resolveSplit, splitRemaining, type SplitGroup } from '@/lib/splits';
import { validateSplit, buildSplitTransactions, groupLedgerItems, type SplitLine, type SplitGroupView } from '@/lib/tx-split';
import { buildPaymentTxs, isPaymentSplit, isTabGroup, mergePaymentSplits, newPaymentRow, paidWithSeveral, paymentRows, paymentsOf, resolvePayments, type PaymentRow } from '@/lib/paymentSplit';
import { motion, AnimatePresence } from 'framer-motion';
import { EXPENSE_CATEGORIES } from '@/types';
import type { Transaction, Account, Contact, Loan, Split } from '@/types';
import { CategoryIconBadge } from '@/components/CategoryIcon';
import { useToast } from '@/lib/toast';
import { PullToRefresh } from '@/components/PullToRefresh';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { useCategories } from '@/hooks/useCategories';
import { useTranslation } from '@/lib/i18n/context';

// ── Recurring template helpers (localStorage) ─────────────────────────────────

type Template = { id: string; description: string; amount: number; type: Transaction['type']; category: string; account: string };
const TEMPLATES_KEY = 'nf_tx_templates_v1';

function loadTemplates(): Template[] {
  try { return JSON.parse(localStorage.getItem(TEMPLATES_KEY) ?? '[]'); } catch { return []; }
}
function saveTemplates(templates: Template[]) {
  try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates)); } catch { /* ignore */ }
}

// ── Merchant grouping ─────────────────────────────────────────────────────────

type MerchantRow = {
  merchant: string;
  total: number;
  count: number;
  lastDate: string;
  transactions: Transaction[];
};

function buildMerchantRows(transactions: Transaction[]): MerchantRow[] {
  const map: Record<string, MerchantRow> = {};
  for (const tx of transactions) {
    const key = (tx.description || tx.category).toLowerCase().trim();
    if (!map[key]) map[key] = { merchant: tx.description || tx.category, total: 0, count: 0, lastDate: tx.date, transactions: [] };
    map[key].total += tx.amount;
    map[key].count += 1;
    if (tx.date > map[key].lastDate) map[key].lastDate = tx.date;
    map[key].transactions.push(tx);
  }
  return Object.values(map).sort((a, b) => b.total - a.total);
}

// ── Month scoping helpers ──────────────────────────────────────────────────────
// Summary totals (income/spending/net) and the ledger are scoped to a single
// month so the numbers "restart" each month. `selectedMonth` is a YYYY-MM string,
// or null for the all-time view.

function currentMonth(): string {
  return today().slice(0, 7);
}

// Shift a YYYY-MM string by `delta` months (e.g. -1 → previous month).
function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(ym: string, lang: 'en' | 'vi'): string {
  const [y, m] = ym.split('-').map(Number);
  // The app language is passed in (from useTranslation) rather than read from the
  // cookie, so the server render and the browser agree (hydration).
  return new Date(y, m - 1, 1).toLocaleDateString(dateLocale(lang), { month: 'long', year: 'numeric' });
}

// ── CSV export ────────────────────────────────────────────────────────────────

function exportCSV(transactions: Transaction[], accountName: (id: string) => string) {
  const csv = transactionsToCsv(transactions, accountName);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `transactions-${today()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Empty form ────────────────────────────────────────────────────────────────

// List view renders in pages to cap DOM nodes as the ledger grows over years.
const PAGE_SIZE = 25;

const EMPTY_FORM = {
  date: today(),
  description: '',
  amount: '',
  type: 'expense' as Transaction['type'],
  category: 'Food',
  account: '',
  toAccount: '',
  tags: '', // comma-separated while editing
};

// ── Loans / IOUs ───────────────────────────────────────────────────────────────

const EMPTY_LOAN_FORM = {
  direction: 'lent' as Loan['direction'],
  contactId: '',
  amount: '',
  account: '',
  date: today(),
  note: '',
  category: '', // descriptive bucket for history lookup; '' = uncategorized
};
// Sentinel option that opens the inline "add new contact" input.
const NEW_CONTACT = '__new__';

// ── One-time split-an-expense (e.g. "I paid for dinner for the group") ──────────
// A single ad-hoc expense shared across MULTIPLE people. Your share is the only
// real expense; everyone else's share is fronted out of the account and tracked
// as a Split receivable (see lib/splits). Each participant becomes one Split,
// tied together by a `oneoff:`-tagged group id.
const EMPTY_SPLIT_EXPENSE = {
  description: '', total: '', date: today(), account: '', category: 'Food', includeMe: false,
  // Your explicitly-typed share, used only when the total is left blank (so the
  // total is inferred by summing the parts) and you include yourself.
  myShare: '',
};
type SplitParticipant = { key: string; contactId: string; amount: string; newName: string };
/** Several real accounts paid this split (a blank one is a note without an account). */
function splitPaidWithSeveral(group: Split[], myRows: Transaction[]): boolean {
  const paid = splitPayments(group, myRows);
  return paid.length > 1 && paid.every((p) => p.account);
}
function emptyParticipant(): SplitParticipant {
  return { key: generateId(), contactId: '', amount: '', newName: '' };
}

function roundCents(n: number): number {
  return Math.round(n * 100) / 100;
}

// Ledger ordering: newest date first, then newest creation time (createdAt falls
// back to id, which is time-sortable). Shared by inserts, edits, and splits.
function txSort(a: Transaction, b: Transaction): number {
  const dateCmp = b.date.localeCompare(a.date);
  if (dateCmp !== 0) return dateCmp;
  return (b.createdAt ?? b.id).localeCompare(a.createdAt ?? a.id);
}

// Newest first, breaking same-day ties by createdAt (falling back to id).
function sortTransactions(txs: Transaction[]): Transaction[] {
  return [...txs].sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return (b.createdAt ?? b.id).localeCompare(a.createdAt ?? a.id);
  });
}

// ── Main page ─────────────────────────────────────────────────────────────────

const EMPTY_RANGE: TxRange = { from: '', to: '', min: '', max: '' };
const RANGE_INPUT = 'w-full h-11 px-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 shadow-sm focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 transition-all duration-200';
const rangeFilterCount = (r: TxRange) => (r.from || r.to ? 1 : 0) + (r.min || r.max ? 1 : 0);

export default function TransactionsPage() {
  const [transactions, setTransactions] = useState<Transaction[]>(() => sortTransactions(peekCache(['transactions'])?.transactions ?? []));
  const [accounts, setAccounts] = useState<Account[]>(() => peekCache(['accounts'])?.accounts ?? []);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [categoryFilters, setCategoryFilters] = useState<string[]>([]);
  // Account ("card used") filter — matches a transaction's source or destination
  // account. Empty = all cards.
  const [accountFilters, setAccountFilters] = useState<string[]>([]);
  // YYYY-MM string scopes totals + ledger to one month; null = all time.
  const [selectedMonth, setSelectedMonth] = useState<string | null>(currentMonth());
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editTarget, setEditTarget] = useState<Transaction | null>(null);
  // Paid with several accounts: the form's lines, and the rows being edited.
  const [payments, setPayments] = useState<PaymentRow[] | null>(null);
  const [editGroup, setEditGroup] = useState<Transaction[] | null>(null);
  const [loading, setLoading] = useState(() => peekCache(['transactions', 'accounts', 'loans', 'contacts', 'splits']) === null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'merchant'>('list');
  const [expandedMerchant, setExpandedMerchant] = useState<string | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [showTemplates, setShowTemplates] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  // Staged ("draft") filter state. The redesigned filter sheet defers changes
  // until "Apply Filters" is tapped, so edits live here while the sheet is open
  // and only commit to the live filter state (filter/categoryFilters/accountFilters)
  // on apply. Seeded from the committed values each time the sheet opens.
  const [draftFilter, setDraftFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [draftCategoryFilters, setDraftCategoryFilters] = useState<string[]>([]);
  const [draftAccountFilters, setDraftAccountFilters] = useState<string[]>([]);
  // Date-range (YYYY-MM-DD, inclusive) and amount (min/max as typed) filters, for
  // refunds/audits that don't line up with a calendar month. Same draft → apply flow.
  const [range, setRange] = useState<TxRange>(EMPTY_RANGE);
  const [draftRange, setDraftRange] = useState<TxRange>(EMPTY_RANGE);
  // One tag at a time ('' = any) — e.g. "Japan trip" to see everything it cost.
  const [tagFilter, setTagFilter] = useState('');
  const [draftTag, setDraftTag] = useState('');
  // "View All" expander for the Custom Accounts row (collapsed to one line until tapped).
  const [showAllCustomAccounts, setShowAllCustomAccounts] = useState(false);
  // Type-to-filter query for the "Card used" picker so the list stays short and
  // searchable once many cards exist (empty = show all cards).
  const [cardFilterQuery, setCardFilterQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [prevFilterKey, setPrevFilterKey] = useState('');
  // Loans / IOUs
  const [loans, setLoans] = useState<Loan[]>(() => peekCache(['loans'])?.loans ?? []);
  const [contacts, setContacts] = useState<Contact[]>(() => peekCache(['contacts'])?.contacts ?? []);
  const [loansOpen, setLoansOpen] = useState(false);
  const [showAddLoan, setShowAddLoan] = useState(false);
  const [editingLoanId, setEditingLoanId] = useState<string | null>(null);
  const [loanForm, setLoanForm] = useState(EMPTY_LOAN_FORM);
  // Participants for a NEW group loan (edit stays single-contact via loanForm).
  const [loanParticipants, setLoanParticipants] = useState<SplitParticipant[]>([emptyParticipant()]);
  const [newContactName, setNewContactName] = useState('');
  const [addingContact, setAddingContact] = useState(false);
  const [savingLoan, setSavingLoan] = useState(false);
  const [paybackFor, setPaybackFor] = useState<string | null>(null);
  const [paybackForm, setPaybackForm] = useState({ amount: '', account: '' });
  const [recordingPayback, setRecordingPayback] = useState(false);
  const [expandedLoanGroups, setExpandedLoanGroups] = useState<Set<string>>(new Set());
  const [showLoanHistory, setShowLoanHistory] = useState(false);
  // Split bills (one-time expense splits)
  const [splits, setSplits] = useState<Split[]>(() => peekCache(['splits'])?.splits ?? []);
  const [splitsOpen, setSplitsOpen] = useState(false);
  const [showSplitExpense, setShowSplitExpense] = useState(false);
  const [splitExpenseForm, setSplitExpenseForm] = useState(EMPTY_SPLIT_EXPENSE);
  // The accounts that paid the split expense, when there are several (null = `splitExpenseForm.account`).
  const [splitPayRows, setSplitPayRows] = useState<PaymentRow[] | null>(null);
  // The open form's category was chosen (not just the form's default), so "Your usual" leaves it alone.
  const [categoryPicked, setCategoryPicked] = useState(false);
  const [splitParticipants, setSplitParticipants] = useState<SplitParticipant[]>([emptyParticipant()]);
  const [savingSplitExpense, setSavingSplitExpense] = useState(false);
  // Loan-style "record payment" for an "owed to you" split — splitPaybackFor is the
  // the split id whose inline form is open; the form holds the entered amount and
  // the account the cash returns into. (Kept separate from the loan payback state.)
  const [splitPaybackFor, setSplitPaybackFor] = useState<string | null>(null);
  const [splitPaybackForm, setSplitPaybackForm] = useState({ amount: '', account: '' });
  const [recordingSplitPayback, setRecordingSplitPayback] = useState(false);
  // Whole-group edit for a pending split: editingGroupKey is the group whose
  // card is replaced by the (reused) split-expense form, pre-filled with every
  // member. editingGroupSplits snapshots that group's members so the save can
  // reconcile (update / add / remove) against them. The form itself reuses
  // splitExpenseForm + splitParticipants — only the submit handler differs.
  const [editingGroupKey, setEditingGroupKey] = useState<string | null>(null);
  const [editingGroupSplits, setEditingGroupSplits] = useState<Split[]>([]);
  const [savingEditGroup, setSavingEditGroup] = useState(false);
  const [expandedSplitGroups, setExpandedSplitGroups] = useState<Set<string>>(new Set());
  const [showSplitHistory, setShowSplitHistory] = useState(false);

  // ── Category split (split one purchase across budget categories — stored as
  // separate rows sharing a splitGroupId; unrelated to the people-split above) ──
  const [splitMode, setSplitMode] = useState(false);
  const [splitShared, setSplitShared] = useState({ date: today(), description: '', account: '' });
  const [splitLines, setSplitLines] = useState<SplitLine[]>([]);
  // What this split replaces: a single source row (id), an existing group
  // (groupId), or nothing (a brand-new split). `total` is the locked amount the
  // lines must sum to when replacing, so the balance can't drift.
  const [splitReplace, setSplitReplace] = useState<{ id?: string; groupId?: string; total: number } | null>(null);
  const [savingSplit, setSavingSplit] = useState(false);
  const [expandedTxSplits, setExpandedTxSplits] = useState<Set<string>>(new Set());

  const toast = useToast();
  const { expenseCategories, incomeCategories, archivedExpenseCategories, archivedIncomeCategories } = useCategories();
  const { t, lang } = useTranslation();

  const load = useCallback(async (force = false) => {
    setError(false);
    try {
      // One /api/batch round trip; served from the client cache when fresh.
      const { transactions: txs, accounts: accs, loans: lns, contacts: cons, splits: spls } =
        await ensureResources(['transactions', 'accounts', 'loans', 'contacts', 'splits'], { force });
      setTransactions(sortTransactions(txs));
      setAccounts(accs);
      setLoans(lns);
      setContacts(cons);
      setSplits(spls);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setTemplates(loadTemplates()); }, []);
  // One-shot: retag pre-existing loan/split transfers from 'Transfer' to their
  // dedicated 'Loan'/'Split' category. Guarded per browser; reloads if it changed
  // anything so the history reflects the new icons/names immediately.
  useEffect(() => {
    const KEY = 'nf_loan_split_cat_backfill_v1';
    try { if (localStorage.getItem(KEY)) return; } catch { return; }
    fetch('/api/transactions/backfill-categories', { method: 'POST' })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ }
        if (res?.updated > 0) load();
      })
      .catch(() => {});
  }, [load]);
  useAutoRefresh(() => load(true));

  const categories = form.type === 'expense' ? expenseCategories : form.type === 'income' ? incomeCategories : [...EXPENSE_CATEGORIES];

  const accountMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const a of accounts) m[a.id] = a.name;
    return m;
  }, [accounts]);

  // Rows OWNED by a loan or split (its principal/payback or fronted/settle
  // cash transfers, plus your own share expense of a split group). Their amount
  // & accounts are reconciled by the loans/splits APIs, so editing those fields
  // — or deleting the row — from the generic ledger would desync the owning
  // record. We let the date/note be edited but lock the rest.
  const managedTxIds = useMemo(() => {
    const s = new Set<string>();
    for (const l of loans) {
      if (l.principalTxId) s.add(l.principalTxId);
      for (const id of l.repaymentTxIds ?? []) if (id) s.add(id);
    }
    // Several rows when several accounts paid it.
    const shareRows = new Map([...new Set(splits.map((sp) => sp.myShareTxId))].filter((id) => !!id).map((id) => [id!, myShareRows([{ myShareTxId: id }], transactions).map((x) => x.id)]));
    for (const sp of splits) {
      if (sp.frontedTxId) s.add(sp.frontedTxId);
      if (sp.settleTxId) s.add(sp.settleTxId);
      // Your own share expense too: deleting it here would orphan the group's
      // myShareTxId link — it's managed from the split group editor.
      for (const row of shareRows.get(sp.myShareTxId ?? '') ?? []) s.add(row);
      for (const id of sp.repaymentTxIds ?? []) if (id) s.add(id);
    }
    return s;
  }, [loans, splits, transactions]);
  // Purchases paid with several accounts, by group id: always every part, also when a
  // filter shows only some of them.
  const severalGroups = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    for (const tx of transactions) if (tx.splitGroupId) groups.set(tx.splitGroupId, [...(groups.get(tx.splitGroupId) ?? []), tx]);
    return new Map([...groups].filter(([, rows]) => rows.length > 1 && paidWithSeveral(rows)));
  }, [transactions]);
  const editManaged = !!editTarget && managedTxIds.has(editTarget.id);

  // One-tap fixes for expenses left in "Other" (worked out here, no AI).
  const { dismissed, dismiss } = useSuggestionDismissals();
  const categoryFixes = useMemo(() => findCategoryFixes(transactions, expenseCategories, managedTxIds), [transactions, expenseCategories, managedTxIds]);

  // Deep links from charts elsewhere (Home, Reports, Planning):
  // /transactions?month=YYYY-MM | from=…&to=… & category=… & type=… & tag=…
  // Read once on mount (window, not useSearchParams, so no Suspense boundary).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const month = q.get('month');
    const from = q.get('from') ?? '', to = q.get('to') ?? '';
    if (month && /^\d{4}-\d{2}$/.test(month)) setSelectedMonth(month);
    else if (from || to) { setSelectedMonth(null); setRange((r) => ({ ...r, from, to })); }
    const category = q.get('category');
    if (category) setCategoryFilters([category]);
    const type = q.get('type');
    if (type === 'income' || type === 'expense' || type === 'transfer') setFilter(type);
    const tag = q.get('tag');
    if (tag) setTagFilter(tag);
  }, []);

  const filtered = useMemo(() => transactions.filter((tx) => {
    const q = search.toLowerCase();
    const matchSearch = !search || tx.description.toLowerCase().includes(q) || tx.category.toLowerCase().includes(q) || (tx.tags ?? []).some((tag) => tag.toLowerCase().includes(q));
    const matchTag = !tagFilter || (tx.tags ?? []).includes(tagFilter);
    const matchFilter = filter === 'all' || tx.type === filter;
    const matchCategory = categoryFilters.length === 0 || categoryFilters.includes(tx.category);
    // "Card used": match either leg so transfers between cards surface under both.
    const matchAccount = accountFilters.length === 0 || accountFilters.includes(tx.account) || (!!tx.toAccount && accountFilters.includes(tx.toAccount));
    const matchMonth = selectedMonth === null || tx.date.slice(0, 7) === selectedMonth;
    return matchSearch && matchTag && matchFilter && matchCategory && matchAccount && matchMonth && matchesRange(tx, range);
  }), [transactions, search, filter, categoryFilters, accountFilters, selectedMonth, range, tagFilter]);

  // Every tag in use, with its all-time spend — feeds the tag filter + form suggestions.
  const tagTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const tx of transactions) for (const tag of tx.tags ?? []) {
      totals.set(tag, (totals.get(tag) ?? 0) + (tx.type === 'expense' ? tx.amount : 0));
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [transactions]);

  // Committed-state toggles — used by the active-filter chips in the page header,
  // which remove a live filter on tap (the sheet itself edits the draft below).
  function toggleCategory(c: string) {
    setCategoryFilters((prev) => prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]);
  }
  function toggleAccount(id: string) {
    setAccountFilters((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  }

  // ── Filter sheet: staged draft <-> committed lifecycle ──────────────────────
  function toggleDraftCategory(c: string) {
    setDraftCategoryFilters((prev) => prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]);
  }
  function toggleDraftAccount(id: string) {
    setDraftAccountFilters((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  }
  function openFilterSheet() {
    // Seed the draft from the currently-applied filters so reopening shows live state.
    setDraftFilter(filter);
    setDraftCategoryFilters(categoryFilters);
    setDraftAccountFilters(accountFilters);
    setDraftRange(range);
    setDraftTag(tagFilter);
    setCardFilterQuery('');
    setShowAllCustomAccounts(false);
    setFilterSheetOpen(true);
  }
  function applyFilters() {
    // Commit the draft. filterKey (derived from committed state) changes, which
    // resets the visible page count downstream — no manual reset needed here.
    setFilter(draftFilter);
    setCategoryFilters(draftCategoryFilters);
    setAccountFilters(draftAccountFilters);
    setRange(draftRange);
    setTagFilter(draftTag);
    // A date range replaces the month scope (they would otherwise intersect).
    if (draftRange.from || draftRange.to) setSelectedMonth(null);
    setFilterSheetOpen(false);
  }
  function clearAllFilters() {
    setSearch(''); setFilter('all'); setCategoryFilters([]); setAccountFilters([]); setRange(EMPTY_RANGE); setTagFilter('');
  }
  function clearAllDraft() {
    setDraftFilter('all');
    setDraftCategoryFilters([]);
    setDraftAccountFilters([]);
    setDraftRange(EMPTY_RANGE);
    setDraftTag('');
  }
  const draftFilterCount = (draftFilter !== 'all' ? 1 : 0) + draftCategoryFilters.length + draftAccountFilters.length + rangeFilterCount(draftRange) + (draftTag ? 1 : 0);

  // Accounts split into the two groups the filter sheet shows: "Payment Methods"
  // (what you pay with — checking / credit / cash) and "Custom Accounts" (savings /
  // investment / loan ledgers). Each is filtered by the in-sheet search box and
  // pins draft-selected cards first so a query never hides an active selection.
  const PAYMENT_TYPES: Account['type'][] = ['checking', 'credit', 'cash'];
  // Custom Accounts collapse to this many chips until "+ View All" is tapped.
  const CUSTOM_COLLAPSE = 5;
  function matchAccount(a: Account, q: string) {
    return !q || a.name.toLowerCase().includes(q) || (a.last4 ?? '').includes(q);
  }
  function sortBySelected(list: Account[]) {
    return [...list].sort((a, b) => {
      const aSel = draftAccountFilters.includes(a.id) ? 0 : 1;
      const bSel = draftAccountFilters.includes(b.id) ? 0 : 1;
      return aSel - bSel;
    });
  }
  const paymentMethodAccounts = useMemo(() => {
    const q = cardFilterQuery.trim().toLowerCase();
    return sortBySelected(accounts.filter((a) => PAYMENT_TYPES.includes(a.type) && matchAccount(a, q)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, cardFilterQuery, draftAccountFilters]);
  const customLedgerAccounts = useMemo(() => {
    const q = cardFilterQuery.trim().toLowerCase();
    return sortBySelected(accounts.filter((a) => !PAYMENT_TYPES.includes(a.type) && matchAccount(a, q)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, cardFilterQuery, draftAccountFilters]);

  function openAdd() { setEditTarget(null); setEditGroup(null); setPayments(null); setForm(EMPTY_FORM); setCategoryPicked(false); setOpen(true); }
  function openEdit(tx: Transaction) {
    // One part of a payment made with several accounts: the whole purchase opens.
    const group = tx.splitGroupId ? severalGroups.get(tx.splitGroupId) : undefined;
    if (group && !isPaymentSplit(group)) { toast(t(isTabGroup(tx.splitGroupId) ? 'payment.tabLocked' : 'payment.linkedLocked'), 'error'); return; }
    if (group?.some((x) => managedTxIds.has(x.id))) { toast(t('payment.splitLocked'), 'error'); return; }
    const parts = group ? paymentsOf(group) : [];
    if (group) tx = { ...group[0], amount: roundCents(group.reduce((s, x) => s + x.amount, 0)) };
    setEditTarget(tx);
    setEditGroup(group ?? null);
    setPayments(group ? paymentRows(parts, generateId) : null);
    setForm({ date: tx.date, description: tx.description, amount: String(tx.amount), type: tx.type, category: tx.category, account: tx.account, toAccount: tx.toAccount ?? '', tags: (tx.tags ?? []).join(', ') });
    setOpen(true);
  }
  function closeModal() { setOpen(false); setEditTarget(null); setEditGroup(null); setPayments(null); setForm(EMPTY_FORM); }

  function handleTypeChange(type: Transaction['type']) {
    const newCategory = type === 'expense' ? (expenseCategories[0] ?? 'Food') : type === 'income' ? (incomeCategories[0] ?? 'Paycheck') : 'Transfer';
    setForm((f) => ({ ...f, type, category: newCategory }));
    if (type !== 'expense') setPayments(null);
  }

  function applyTemplate(tpl: Template) {
    setCategoryPicked(true);
    setForm({ date: today(), description: tpl.description, amount: String(tpl.amount), type: tpl.type, category: tpl.category, account: tpl.account, toAccount: '', tags: '' });
    setShowTemplates(false);
    setOpen(true);
  }

  function saveAsTemplate() {
    const amt = parseFloat(form.amount) || 0;
    if (!form.description && !amt) return;
    const tpl: Template = { id: generateId(), description: form.description, amount: amt, type: form.type, category: form.category, account: form.account };
    const updated = [...templates.filter((t) => t.description !== tpl.description || t.category !== tpl.category), tpl];
    saveTemplates(updated);
    setTemplates(updated);
    toast(t('transactions.toastTemplateSaved'), 'success');
  }

  function deleteTemplate(id: string) {
    const updated = templates.filter((t) => t.id !== id);
    saveTemplates(updated);
    setTemplates(updated);
  }

  // Propagate an amount change on a loan/split-owned transfer back to the owning
  // record so its denormalized numbers stay correct (loan.principal /
  // loan.repaidAmount / split.amount). The edited row's balance is already handled
  // by the transactions PUT; for a split we also update the OTHER cash leg so the
  // fronted-out and paid-back amounts stay equal. Throws on failure so handleSave
  // falls back to a reload. NOTE (best-effort, per design): for a split this syncs
  // the person's share + both cash legs, but does NOT rebalance the original group
  // total or your own recorded share.
  async function syncOwnerAmount(original: Transaction, newAmount: number) {
    const loanP = loans.find((l) => l.principalTxId === original.id);
    if (loanP) {
      const fullyPaid = newAmount > 0 && loanP.repaidAmount >= roundCents(newAmount) - 0.005;
      const next: Loan = { ...loanP, principal: newAmount, settled: fullyPaid, settledDate: fullyPaid ? (loanP.settledDate || today()) : '' };
      setLoans((prev) => prev.map((l) => l.id === next.id ? next : l));
      const r = await fetch('/api/loans', { method: 'POST', body: JSON.stringify(next), headers: { 'Content-Type': 'application/json' } });
      if (!r.ok) throw new Error();
      return;
    }
    const loanR = loans.find((l) => (l.repaymentTxIds ?? []).includes(original.id));
    if (loanR) {
      const repaid = Math.max(0, roundCents(loanR.repaidAmount - original.amount + newAmount));
      const fullyPaid = repaid >= roundCents(loanR.principal) - 0.005;
      const next: Loan = { ...loanR, repaidAmount: repaid, settled: fullyPaid, settledDate: fullyPaid ? (loanR.settledDate || today()) : '' };
      setLoans((prev) => prev.map((l) => l.id === next.id ? next : l));
      const r = await fetch('/api/loans', { method: 'POST', body: JSON.stringify(next), headers: { 'Content-Type': 'application/json' } });
      if (!r.ok) throw new Error();
      return;
    }
    // Editing a single payback leg adjusts the running repaidAmount (mirrors the
    // loan repayment branch above) without touching the owed share.
    const splitR = splits.find((s) => (s.repaymentTxIds ?? []).includes(original.id));
    if (splitR) {
      const repaid = Math.max(0, roundCents(splitR.repaidAmount - original.amount + newAmount));
      const fullyPaid = repaid >= roundCents(splitR.amount) - 0.005;
      const next: Split = { ...splitR, repaidAmount: repaid, settled: fullyPaid, settledDate: fullyPaid ? (splitR.settledDate || today()) : '' };
      setSplits((prev) => prev.map((s) => s.id === next.id ? next : s));
      const r = await fetch('/api/splits', { method: 'POST', body: JSON.stringify(next), headers: { 'Content-Type': 'application/json' } });
      if (!r.ok) throw new Error();
      return;
    }
    const split = splits.find((s) => s.frontedTxId === original.id || s.settleTxId === original.id);
    if (split) {
      // Same settlement rule as lib/splits' reconciliation: a legacy row stays
      // settled while its full-settle transfer exists; otherwise re-derive from
      // what's been repaid against the new share.
      const fullyPaid = !!split.settleTxId || (newAmount > 0 && roundCents(split.repaidAmount || 0) >= roundCents(newAmount) - 0.005);
      const next: Split = { ...split, amount: newAmount, settled: fullyPaid, settledDate: fullyPaid ? (split.settledDate || today()) : '' };
      setSplits((prev) => prev.map((s) => s.id === next.id ? next : s));
      const r = await fetch('/api/splits', { method: 'POST', body: JSON.stringify(next), headers: { 'Content-Type': 'application/json' } });
      if (!r.ok) throw new Error();
      // Keep the other cash leg (fronted/legacy settle) equal to the new share.
      const siblingId = split.frontedTxId === original.id ? split.settleTxId : split.frontedTxId;
      const sibling = siblingId ? transactions.find((tx) => tx.id === siblingId) : undefined;
      if (sibling && roundCents(sibling.amount) !== roundCents(newAmount)) {
        const updatedSibling: Transaction = { ...sibling, amount: newAmount };
        setTransactions((prev) => prev.map((tx) => tx.id === sibling.id ? updatedSibling : tx));
        const r2 = await fetch('/api/transactions', { method: 'PUT', body: JSON.stringify({ original: sibling, updated: updatedSibling }), headers: { 'Content-Type': 'application/json' } });
        if (!r2.ok) throw new Error();
      }
    }
  }

  // What several accounts pay for the expense in the form; null = one account pays all of it.
  const paid = payments ? resolvePayments(parseFloat(form.amount) || 0, payments) : null;

  async function handleSave() {
    if (paid?.issue) return;
    if (paid || editGroup) return savePayments();
    setSaving(true);
    const amount = parseFloat(form.amount) || 0;
    const updated: Transaction = {
      id: editTarget?.id ?? generateId(),
      date: form.date,
      description: form.description,
      amount,
      type: form.type,
      category: form.category,
      account: form.account,
      toAccount: form.type === 'transfer' ? form.toAccount : undefined,
      createdAt: editTarget?.createdAt ?? new Date().toISOString(),
      splitGroupId: editTarget?.splitGroupId,
      tags: parseTagInput(form.tags),
    };

    if (editTarget) {
      setTransactions((prev) => prev.map((tx) => tx.id === editTarget.id ? updated : tx));
    } else {
      setTransactions((prev) => [updated, ...prev].sort(txSort));
    }
    closeModal();

    try {
      const res = await fetch('/api/transactions', {
        method: editTarget ? 'PUT' : 'POST',
        body: JSON.stringify(editTarget ? { original: editTarget, updated } : updated),
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) throw new Error();
      const data: { accounts?: Account[] } = await res.json().catch(() => ({}));
      // Loan/split-owned row: keep the owning record (and a split's other cash
      // leg) in sync when the amount changed.
      const ownerSync = !!(editTarget && managedTxIds.has(editTarget.id) && roundCents(amount) !== roundCents(editTarget.amount));
      if (ownerSync) await syncOwnerAmount(editTarget!, amount);
      // One-tap Undo: a new row is deleted again; a plain edit is written back.
      // (Loan/split-owned edits also rewrote their owner record, so no undo there.)
      const original = editTarget;
      const undo = !original
        ? () => undoRequest('DELETE', { id: updated.id }, (txs) => txs.filter((tx) => tx.id !== updated.id))
        : !ownerSync
          ? () => undoRequest('PUT', { original: updated, updated: original }, (txs) => txs.map((tx) => tx.id === original.id ? original : tx))
          : null;
      toast(editTarget ? t('transactions.toastUpdated') : t('transactions.toastAdded'), 'success',
        undo ? { label: t('common.undo'), onClick: undo } : undefined);
      // Badge/notification invalidation: handled by the global write-guard (lib/client/store).
      // Owner-sync also rewrote the loan/split and its other cash leg → full
      // reconcile. Otherwise the row was already inserted optimistically and the
      // POST/PUT returned the authoritative balances, so skip the second round trip.
      if (ownerSync || !data.accounts) load();
      else setAccounts(data.accounts);
    } catch {
      toast(t('transactions.toastFailedSave'), 'error');
      await load();
    } finally {
      setSaving(false);
    }
  }

  // An expense that is, or was, paid with several accounts: its rows are replaced together,
  // so the ledger never holds only some of the parts.
  async function savePayments() {
    const single = editTarget && !editGroup ? editTarget : null;
    const before = editGroup ?? (single ? [single] : []);
    const base = {
      date: form.date, description: form.description, type: form.type, category: form.category,
      toAccount: form.type === 'transfer' ? form.toAccount : undefined,
      createdAt: before[0]?.createdAt || new Date().toISOString(), tags: parseTagInput(form.tags),
    };
    const groupId = editGroup?.[0].splitGroupId ?? generateId();
    const rows: Transaction[] = paid
      ? buildPaymentTxs(base, paid.parts, groupId, generateId)
      : [{ ...base, id: generateId(), amount: parseFloat(form.amount) || 0, account: form.account }];
    const swap = (add: Transaction[], drop: Transaction[]) => (txs: Transaction[]) => [...add, ...txs.filter((x) => !drop.some((d) => d.id === x.id))].sort(txSort);
    const replacing = (old: Transaction[]) => (old.length > 1 ? { replaceGroupId: old[0].splitGroupId } : old.length ? { replaceId: old[0].id } : {});
    setSaving(true);
    setTransactions(swap(rows, before));
    closeModal();
    try {
      const res = await fetch('/api/transactions', { method: 'POST', body: JSON.stringify({ splits: rows, ...replacing(before) }), headers: { 'Content-Type': 'application/json' } });
      if (res.status === 409) { toast(t('payment.tabLocked'), 'error'); await load(); return; }
      if (!res.ok) throw new Error();
      const data: { accounts?: Account[] } = await res.json().catch(() => ({}));
      if (data.accounts) setAccounts(data.accounts); else load();
      toast(before.length ? t('transactions.toastUpdated') : t('transactions.toastAdded'), 'success', {
        label: t('common.undo'),
        onClick: () => (before.length
          ? undoRequest('POST', { splits: before, ...replacing(rows) }, swap(before, rows))
          : undoRequest('DELETE', { groupId }, swap([], rows))),
      });
    } catch {
      toast(t('transactions.toastFailedSave'), 'error');
      await load();
    } finally {
      setSaving(false);
    }
  }

  // Reverse the last add/edit: optimistic list update, then the API call; the
  // response carries authoritative balances.
  async function undoRequest(method: 'DELETE' | 'PUT' | 'POST', body: unknown, apply: (txs: Transaction[]) => Transaction[]) {
    setTransactions((txs) => apply(txs).sort(txSort));
    try {
      const res = await fetch('/api/transactions', { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      const data: { accounts?: Account[] } = await res.json().catch(() => ({}));
      if (data.accounts) setAccounts(data.accounts);
      toast(t('transactions.toastUndone'), 'success');
    } catch {
      toast(t('transactions.toastFailedUndo'), 'error');
      load(true);
    }
  }

  async function restoreTransaction(tx: Transaction) {
    const prev = transactions;
    setTransactions((txs) => txs.some((t) => t.id === tx.id) ? txs : [tx, ...txs]);
    try {
      const res = await fetch('/api/transactions', { method: 'POST', body: JSON.stringify(tx), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      const data: { accounts?: Account[] } = await res.json().catch(() => ({}));
      if (data.accounts) setAccounts(data.accounts); // authoritative balances, no reload
      toast(t('transactions.toastRestored'), 'success');
    } catch {
      setTransactions(prev);
      toast(t('transactions.toastFailedRestore'), 'error');
    }
  }

  async function handleDelete(id: string) {
    // One part of a payment made with several accounts: the whole purchase goes.
    const groupId = transactions.find((tx) => tx.id === id)?.splitGroupId;
    const group = groupId ? severalGroups.get(groupId) : undefined;
    if (group && isTabGroup(groupId)) { toast(t('payment.tabLocked'), 'error'); return; }
    if (group) return handleDeleteSplitGroup({ splitGroupId: groupId!, transactions: group, total: 0 });
    if (!confirm(t('transactions.confirmDelete'))) return;
    const removed = transactions.find((tx) => tx.id === id);
    const prev = transactions;
    setTransactions((txs) => txs.filter((tx) => tx.id !== id));
    try {
      const res = await fetch('/api/transactions', { method: 'DELETE', body: JSON.stringify({ id }), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      const data: { accounts?: Account[] } = await res.json().catch(() => ({}));
      if (data.accounts) setAccounts(data.accounts); // authoritative post-delete balances
      // Offer one-tap undo: re-creating the row also re-applies its balance effects.
      toast(t('transactions.toastDeleted'), 'success', removed ? { label: t('common.undo'), onClick: () => restoreTransaction(removed) } : undefined);
    } catch {
      setTransactions(prev);
      toast(t('transactions.toastFailedDelete'), 'error');
    }
  }

  // ── Category split ──────────────────────────────────────────────────────────
  function emptySplitLine(): SplitLine {
    return { id: generateId(), category: expenseCategories[0] ?? 'Food', amount: '' };
  }
  function closeSplit() { setSplitMode(false); setSplitLines([]); setSplitReplace(null); }
  // Brand-new split (from the add modal): start with two blank lines.
  function openNewSplit() {
    closeModal();
    setSplitReplace(null);
    setSplitShared({ date: form.date || today(), description: form.description, account: form.account });
    setSplitLines(
      form.amount
        ? [{ id: generateId(), category: form.category || (expenseCategories[0] ?? 'Food'), amount: form.amount }, emptySplitLine()]
        : [emptySplitLine(), emptySplitLine()],
    );
    setSplitMode(true);
  }
  // Split an existing single expense: lock the total, seed line 1 with the
  // original category + full amount, line 2 blank to reallocate.
  function openCatSplitExpense(tx: Transaction) {
    closeModal();
    setSplitReplace({ id: tx.id, total: roundCents(tx.amount) });
    setSplitShared({ date: tx.date, description: tx.description, account: tx.account });
    setSplitLines([
      { id: generateId(), category: tx.category, amount: String(tx.amount) },
      emptySplitLine(),
    ]);
    setSplitMode(true);
  }
  function openEditCatSplit(group: SplitGroupView) {
    const first = group.transactions[0];
    setSplitReplace({ groupId: group.splitGroupId, total: group.total });
    setSplitShared({ date: first.date, description: first.description, account: first.account });
    setSplitLines(group.transactions.map((g) => ({ id: generateId(), category: g.category, amount: String(g.amount) })));
    setSplitMode(true);
  }
  function addSplitLine() { setSplitLines((prev) => [...prev, emptySplitLine()]); }
  function updateSplitLine(id: string, patch: Partial<SplitLine>) {
    setSplitLines((prev) => prev.map((l) => l.id === id ? { ...l, ...patch } : l));
  }
  function removeSplitLine(id: string) {
    setSplitLines((prev) => prev.length > 2 ? prev.filter((l) => l.id !== id) : prev);
  }

  const splitValidation = validateSplit(splitLines, splitReplace?.total ?? null);

  async function handleSaveSplit() {
    if (!splitValidation.ok) return;
    setSavingSplit(true);
    const groupId = splitReplace?.groupId ?? generateId();
    const createdAt = new Date().toISOString();
    const rows = buildSplitTransactions(
      { date: splitShared.date, description: splitShared.description, account: splitShared.account, createdAt },
      splitLines, groupId, generateId,
    );
    const replaceId = splitReplace?.id;
    const replaceGroupId = splitReplace?.groupId;
    const prev = transactions;
    setTransactions((txs) => {
      let next = txs;
      if (replaceGroupId) next = next.filter((tx) => tx.splitGroupId !== replaceGroupId);
      if (replaceId) next = next.filter((tx) => tx.id !== replaceId);
      return [...rows, ...next].sort(txSort);
    });
    closeSplit();
    try {
      const res = await fetch('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({ splits: rows, replaceId, replaceGroupId }),
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) throw new Error();
      const data: { accounts?: Account[] } = await res.json().catch(() => ({}));
      if (data.accounts) setAccounts(data.accounts);
      else load();
      toast(t('transactions.toastSplitSaved'), 'success');
    } catch {
      setTransactions(prev);
      toast(t('transactions.toastFailedSave'), 'error');
      await load();
    } finally {
      setSavingSplit(false);
    }
  }

  function restoreSplitGroup(rows: Transaction[]) {
    setTransactions((txs) => [...rows, ...txs].sort(txSort));
    fetch('/api/transactions', { method: 'POST', body: JSON.stringify({ splits: rows }), headers: { 'Content-Type': 'application/json' } })
      .then((res) => res.json()).then((data: { accounts?: Account[] }) => { if (data.accounts) setAccounts(data.accounts); })
      .catch(() => load());
  }

  async function handleDeleteSplitGroup(group: SplitGroupView) {
    if (!confirm(t(severalGroups.has(group.splitGroupId) ? 'payment.confirmDelete' : 'transactions.confirmDeleteSplit'))) return;
    const removed = transactions.filter((tx) => tx.splitGroupId === group.splitGroupId);
    const prev = transactions;
    setTransactions((txs) => txs.filter((tx) => tx.splitGroupId !== group.splitGroupId));
    try {
      const res = await fetch('/api/transactions', { method: 'DELETE', body: JSON.stringify({ groupId: group.splitGroupId }), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      const data: { accounts?: Account[] } = await res.json().catch(() => ({}));
      if (data.accounts) setAccounts(data.accounts);
      toast(t('transactions.toastDeleted'), 'success', { label: t('common.undo'), onClick: () => restoreSplitGroup(removed) });
    } catch {
      setTransactions(prev);
      toast(t('transactions.toastFailedDelete'), 'error');
    }
  }

  function toggleTxSplitExpand(groupId: string) {
    setExpandedTxSplits((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
      return next;
    });
  }

  // ── Loans / IOUs ──────────────────────────────────────────────────────────
  const openLoans = useMemo(() => loans.filter((l) => !l.settled).sort((a, b) => b.date.localeCompare(a.date)), [loans]);
  const settledLoans = useMemo(() => loans.filter((l) => l.settled).sort((a, b) => (b.settledDate || '').localeCompare(a.settledDate || '')), [loans]);
  const owedToYou = useMemo(() => openLoans.filter((l) => l.direction === 'lent').reduce((s, l) => s + calcLoanRemaining(l.principal, l.repaidAmount), 0), [openLoans]);
  const youOwe = useMemo(() => openLoans.filter((l) => l.direction === 'borrowed').reduce((s, l) => s + calcLoanRemaining(l.principal, l.repaidAmount), 0), [openLoans]);
  // Collapse multi-person loans (shared groupId) into one expandable row; loans
  // with no groupId (or a single loan left in a group) stay standalone. Used for
  // both the open and settled lists so loans group exactly like Bills/Splits.
  function groupLoansByGroupId(list: Loan[], keyPrefix = '') {
    const map = new Map<string, Loan[]>();
    for (const l of list) {
      const key = l.groupId || `solo:${l.id}`;
      (map.get(key) ?? map.set(key, []).get(key)!).push(l);
    }
    return [...map.entries()].map(([key, loans]) => ({
      key: keyPrefix + key,
      loans,
      isGroup: loans.length > 1,
      direction: loans[0].direction,
      remaining: loans.reduce((s, l) => s + calcLoanRemaining(l.principal, l.repaidAmount), 0),
      principal: loans.reduce((s, l) => s + l.principal, 0),
    }));
  }
  const openLoanGroups = useMemo(() => groupLoansByGroupId(openLoans), [openLoans]);
  const settledLoanGroups = useMemo(() => groupLoansByGroupId(settledLoans, 'settled:'), [settledLoans]);
  function toggleLoanGroup(key: string) {
    setExpandedLoanGroups((prev) => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });
  }

  // One open-loan card (standalone, or nested inside an expanded group). `nested`
  // drops the outer border so it reads as a sub-row of the group container.
  function renderOpenLoanCard(loan: Loan, nested = false) {
    const remaining = calcLoanRemaining(loan.principal, loan.repaidAmount);
    const pct = loan.principal > 0 ? Math.min(100, (loan.repaidAmount / loan.principal) * 100) : 0;
    const isLent = loan.direction === 'lent';
    const expanded = paybackFor === loan.id;
    return (
      <div key={loan.id} className={nested ? 'p-3 rounded-xl bg-slate-50 dark:bg-slate-700/30' : `p-4 rounded-2xl bg-white dark:bg-slate-800 border ${isLent ? 'border-emerald-100 dark:border-emerald-800/40' : 'border-rose-100 dark:border-rose-800/40'}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {!nested && (
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isLent ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400' : 'bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400'}`}>
                {isLent ? <ArrowUpRight className="w-4.5 h-4.5" /> : <ArrowDownLeft className="w-4.5 h-4.5" />}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{loan.contactName}</p>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5 wrap-anywhere">
                {isLent ? t('loans.lentLabel') : t('loans.borrowedLabel')}{loan.account ? ` · ${accountName(loan.account)}` : ''}{loan.note ? ` · ${loan.note}` : ''}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className={`text-sm font-extrabold ${isLent ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{formatCurrency(remaining)}</p>
            {loan.repaidAmount > 0 && <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">{t('loans.ofPrincipal', { amount: formatCurrency(loan.principal) })}</p>}
          </div>
        </div>
        {loan.repaidAmount > 0 && (
          <div className="mt-3 h-1.5 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
            <div className={`h-full rounded-full ${isLent ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${pct}%` }} />
          </div>
        )}
        <div className="flex items-center gap-2 mt-3">
          <Button size="sm" variant="secondary" className="h-9" onClick={() => { if (expanded) { setPaybackFor(null); } else { setPaybackFor(loan.id); setPaybackForm({ amount: String(remaining), account: loan.account }); } }}>
            {t('loans.recordPayback')}
          </Button>
          <button aria-label={t('common.edit')} title={t('common.edit')} onClick={() => openEditLoan(loan)} className="p-2 text-slate-300 dark:text-slate-600 hover:text-indigo-500 dark:hover:text-indigo-400 rounded-lg transition-colors ml-auto">
            <Pencil className="w-4 h-4" />
          </button>
          <button aria-label={t('common.delete')} title={t('common.delete')} onClick={() => handleDeleteLoan(loan)} className="p-2 text-slate-300 dark:text-slate-600 hover:text-rose-500 dark:hover:text-rose-400 rounded-lg transition-colors">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
        {expanded && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-700/60 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label={t('loans.paybackAmount')} type="number" min="0" step="0.01" value={paybackForm.amount} onChange={(e) => setPaybackForm((f) => ({ ...f, amount: e.target.value }))} />
              <Select
                label={isLent ? t('loans.intoAccount') : t('loans.fromAccount')}
                value={paybackForm.account}
                options={[{ value: '', label: t('loans.noAccount') }, ...accounts.filter((a) => a.type !== 'pool').map((a) => ({ value: a.id, label: `${a.name} (${formatCurrency(a.balance)})` }))]}
                onChange={(e) => setPaybackForm((f) => ({ ...f, account: e.target.value }))}
              />
            </div>
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1 h-10" onClick={() => setPaybackFor(null)}>{t('common.cancel')}</Button>
              <Button className="flex-1 h-10" onClick={() => handleRecordPayback(loan)} disabled={recordingPayback || !paybackForm.amount}>{recordingPayback ? t('common.saving') : t('loans.confirmPayback')}</Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // A multi-person loan group: collapsed header (people + total remaining) that
  // expands to each person's own loan card (settle/edit/delete independently).
  function renderOpenLoanGroup(group: { key: string; loans: Loan[]; direction: Loan['direction']; remaining: number }) {
    const isLent = group.direction === 'lent';
    const open = expandedLoanGroups.has(group.key);
    const names = group.loans.map((l) => l.contactName).join(', ');
    return (
      <div key={group.key} className={`rounded-2xl bg-white dark:bg-slate-800 border ${isLent ? 'border-emerald-100 dark:border-emerald-800/40' : 'border-rose-100 dark:border-rose-800/40'}`}>
        <button onClick={() => toggleLoanGroup(group.key)} className="w-full flex items-center justify-between gap-3 p-4 text-left">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isLent ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400' : 'bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400'}`}>
              <Users className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{t('loans.peopleCount', { n: group.loans.length })}</p>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5 truncate">{isLent ? t('loans.lentLabel') : t('loans.borrowedLabel')} · {names}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <p className={`text-sm font-extrabold ${isLent ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{formatCurrency(group.remaining)}</p>
            <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
          </div>
        </button>
        <Collapsible open={open}>
          <div className="px-3 pb-3 space-y-2">
            {group.loans.map((l) => renderOpenLoanCard(l, true))}
          </div>
        </Collapsible>
      </div>
    );
  }

  // One settled-loan row (standalone, or nested inside an expanded group).
  function renderSettledLoanCard(loan: Loan, nested = false) {
    return (
      <div key={loan.id} className={`flex items-center justify-between ${nested ? 'px-3 py-2.5 rounded-xl bg-white dark:bg-slate-800/60' : 'p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-700/40 border border-slate-100 dark:border-slate-700/60 opacity-75'}`}>
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-700 dark:text-slate-300 truncate">{loan.contactName}</p>
          <p className="text-xs font-medium text-slate-400 dark:text-slate-500 mt-0.5">{loan.direction === 'lent' ? t('loans.lentLabel') : t('loans.borrowedLabel')} · {t('loans.settledOn', { date: formatDate(loan.settledDate || loan.date, lang) })}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-sm font-bold text-slate-400 dark:text-slate-500 line-through">{formatCurrency(loan.principal)}</span>
          <button aria-label={t('common.delete')} title={t('common.delete')} onClick={() => handleDeleteLoan(loan)} className="p-1.5 text-slate-300 dark:text-slate-600 hover:text-rose-500 dark:hover:text-rose-400 rounded-lg transition-colors"><Trash2 className="w-4 h-4" /></button>
        </div>
      </div>
    );
  }

  // A settled multi-person loan group: same collapsed/expandable shape as the
  // open group (and the Splits history), so all three read consistently.
  function renderSettledLoanGroup(group: { key: string; loans: Loan[]; direction: Loan['direction']; principal: number }) {
    const isLent = group.direction === 'lent';
    const open = expandedLoanGroups.has(group.key);
    const names = group.loans.map((l) => l.contactName).join(', ');
    return (
      <div key={group.key} className="rounded-2xl bg-slate-50 dark:bg-slate-700/40 border border-slate-100 dark:border-slate-700/60 opacity-75">
        <button onClick={() => toggleLoanGroup(group.key)} className="w-full flex items-center justify-between gap-3 p-3.5 text-left">
          <div className="flex items-center gap-2.5 min-w-0">
            <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300 truncate">{t('loans.peopleCount', { n: group.loans.length })}</p>
              <p className="text-xs font-medium text-slate-400 dark:text-slate-500 mt-0.5 truncate">{isLent ? t('loans.lentLabel') : t('loans.borrowedLabel')} · {names}</p>
            </div>
          </div>
          <span className="text-sm font-bold text-slate-400 dark:text-slate-500 line-through ml-2 shrink-0">{formatCurrency(group.principal)}</span>
        </button>
        <Collapsible open={open}>
          <div className="px-3 pb-3 space-y-2">
            {group.loans.map((l) => renderSettledLoanCard(l, true))}
          </div>
        </Collapsible>
      </div>
    );
  }

  async function handleAddLoanContact() {
    const name = newContactName.trim();
    if (!name) return;
    setAddingContact(true);
    const contact: Contact = { id: generateId(), name, createdAt: new Date().toISOString() };
    try {
      const res = await fetch('/api/contacts', { method: 'POST', body: JSON.stringify(contact), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      setContacts((prev) => [...prev, contact].sort((a, b) => a.name.localeCompare(b.name)));
      setLoanForm((f) => ({ ...f, contactId: contact.id }));
      setNewContactName('');
    } catch {
      toast(t('loans.toastFailedContact'), 'error');
    } finally {
      setAddingContact(false);
    }
  }

  // ── Loan participants (new group loan) ──
  function updateLoanParticipant(key: string, patch: Partial<SplitParticipant>) {
    setLoanParticipants((prev) => prev.map((p) => p.key === key ? { ...p, ...patch } : p));
  }
  function addLoanParticipantRow() {
    setLoanParticipants((prev) => [...prev, emptyParticipant()]);
  }
  function removeLoanParticipantRow(key: string) {
    setLoanParticipants((prev) => prev.length > 1 ? prev.filter((p) => p.key !== key) : prev);
  }
  function loanSplitEqually() {
    setLoanParticipants((prev) => prev.map((p) => ({ ...p, amount: '' })));
  }
  async function handleAddLoanParticipantContact(row: SplitParticipant) {
    const name = row.newName.trim();
    if (!name) return;
    setAddingContact(true);
    const contact: Contact = { id: generateId(), name, createdAt: new Date().toISOString() };
    try {
      const res = await fetch('/api/contacts', { method: 'POST', body: JSON.stringify(contact), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      setContacts((prev) => [...prev, contact].sort((a, b) => a.name.localeCompare(b.name)));
      updateLoanParticipant(row.key, { contactId: contact.id, newName: '' });
    } catch {
      toast(t('loans.toastFailedContact'), 'error');
    } finally {
      setAddingContact(false);
    }
  }

  // Creates one loan per participant. The entered amount is the TOTAL; each
  // person's principal is their share (typed, or auto-divided from the remainder
  // for blank boxes — same rule as Split Bills). One person = a normal loan.
  async function handleAddLoan() {
    const namedRows = loanParticipants.filter((p) => !!contacts.find((c) => c.id === p.contactId));
    if (namedRows.length === 0) return;
    const amounts = namedRows.map((p) => (p.amount.trim() === '' ? null : (parseFloat(p.amount) || 0)));
    const totalInput = loanForm.amount.trim() === '' ? null : (parseFloat(loanForm.amount) || 0);
    // Total filled → divide it across people (blanks auto-split the rest); total
    // blank → sum each person's typed share. You never take a share of a loan.
    const { shares, over } = resolveSplit(totalInput, amounts, false);
    if (over) { toast(t('bills.splitExpenseOverTotal'), 'error'); return; }
    const resolved = namedRows
      .map((p, i) => ({ contact: contacts.find((c) => c.id === p.contactId)!, amount: roundCents(shares[i]) }))
      .filter((p) => p.amount > 0);
    if (resolved.length === 0) return;

    // Multi-person loans created in one go share a groupId so they collapse into
    // one expandable row (each person still settles independently).
    const groupId = resolved.length > 1 ? generateId() : undefined;
    setSavingLoan(true);
    const created: Loan[] = [];
    let anyTx = false;
    try {
      // Sequential — each principal transfer mutates the same account balance
      // server-side, so parallel writes would race.
      for (const p of resolved) {
        const desc = loanForm.direction === 'lent'
          ? t('loans.txLent', { name: p.contact.name })
          : t('loans.txBorrowed', { name: p.contact.name });
        const tx = loanForm.account ? buildLoanTx(loanForm.direction, 'principal', p.amount, loanForm.account, desc, loanForm.date) : null;
        const loan: Loan = {
          id: generateId(),
          direction: loanForm.direction,
          contactId: p.contact.id,
          contactName: p.contact.name,
          account: loanForm.account,
          principal: p.amount,
          repaidAmount: 0,
          date: loanForm.date,
          note: loanForm.note,
          settled: false,
          settledDate: '',
          principalTxId: tx ? tx.id : '',
          repaymentTxIds: [],
          category: loanForm.category,
          groupId,
        };
        const res = await fetch('/api/loans', { method: 'POST', body: JSON.stringify(tx ? { loan, tx } : { loan }), headers: { 'Content-Type': 'application/json' } });
        if (!res.ok) throw new Error();
        created.push(loan);
        if (tx) anyTx = true;
      }
      setLoans((prev) => [...created, ...prev]);
      setShowAddLoan(false);
      setLoanForm(EMPTY_LOAN_FORM);
      setNewContactName('');
      setLoanParticipants([emptyParticipant()]);
      toast(created.length > 1 ? t('loans.toastAddedGroup', { n: created.length }) : t('loans.toastAdded'), 'success');
      if (anyTx) load(); // refresh balances + ledger
    } catch {
      toast(t('loans.toastFailed'), 'error');
      if (created.length) await load(); // partial write — reconcile from server
    } finally {
      setSavingLoan(false);
    }
  }

  // Opens the inline loan form pre-filled for editing an existing loan.
  function openEditLoan(loan: Loan) {
    setEditingLoanId(loan.id);
    setShowAddLoan(true);
    setNewContactName('');
    setPaybackFor(null);
    setLoanForm({
      direction: loan.direction,
      contactId: loan.contactId,
      amount: String(loan.principal),
      account: loan.account,
      date: loan.date,
      note: loan.note,
      category: loan.category ?? '',
    });
  }

  // Saves edits to an existing loan. The principal cash transfer is rebuilt from
  // the new amount/account/direction; the loans API reverses the old one and
  // applies the new one atomically. Paybacks (and repaidAmount) are preserved;
  // only `settled` is recomputed against the new principal.
  async function handleEditLoan() {
    const original = loans.find((l) => l.id === editingLoanId);
    if (!original) return;
    const amount = parseFloat(loanForm.amount) || 0;
    if (!loanForm.contactId || loanForm.contactId === NEW_CONTACT || amount <= 0) return;
    const contact = contacts.find((c) => c.id === loanForm.contactId);
    if (!contact) return;
    setSavingLoan(true);
    const desc = loanForm.direction === 'lent'
      ? t('loans.txLent', { name: contact.name })
      : t('loans.txBorrowed', { name: contact.name });
    const newTx = loanForm.account
      ? buildLoanTx(loanForm.direction, 'principal', amount, loanForm.account, desc, loanForm.date)
      : null;
    const fullyPaid = amount > 0 && roundCents(original.repaidAmount) >= roundCents(amount) - 0.005;
    const updated: Loan = {
      ...original,
      direction: loanForm.direction,
      contactId: contact.id,
      contactName: contact.name,
      account: loanForm.account,
      principal: amount,
      date: loanForm.date,
      note: loanForm.note,
      category: loanForm.category,
      settled: fullyPaid,
      settledDate: fullyPaid ? (original.settledDate || today()) : '',
      principalTxId: newTx ? newTx.id : '',
    };
    try {
      const res = await fetch('/api/loans', {
        method: 'PUT',
        body: JSON.stringify({ updated, newTx: newTx ?? undefined, removeTxId: original.principalTxId || undefined }),
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) throw new Error();
      setLoans((prev) => prev.map((l) => l.id === updated.id ? updated : l));
      setShowAddLoan(false);
      setEditingLoanId(null);
      setLoanForm(EMPTY_LOAN_FORM);
      setNewContactName('');
      toast(t('loans.toastUpdated'), 'success');
      // Refresh balances/ledger when the principal cash row changed.
      if (newTx || original.principalTxId) load();
    } catch {
      toast(t('loans.toastFailed'), 'error');
    } finally {
      setSavingLoan(false);
    }
  }

  async function handleRecordPayback(loan: Loan) {
    const remaining = calcLoanRemaining(loan.principal, loan.repaidAmount);
    const entered = parseFloat(paybackForm.amount) || 0;
    const applied = Math.min(entered, remaining);
    if (applied <= 0) return;
    setRecordingPayback(true);
    const account = paybackForm.account || loan.account;
    const desc = loan.direction === 'lent'
      ? t('loans.txRepaidToYou', { name: loan.contactName })
      : t('loans.txYouRepaid', { name: loan.contactName });
    const tx = account ? buildLoanTx(loan.direction, 'payback', applied, account, desc, today()) : null;
    const newRepaid = roundCents(loan.repaidAmount + applied);
    const fullyPaid = newRepaid >= roundCents(loan.principal) - 0.005;
    const updated: Loan = {
      ...loan,
      repaidAmount: newRepaid,
      settled: fullyPaid,
      settledDate: fullyPaid ? today() : '',
      repaymentTxIds: tx ? [...loan.repaymentTxIds, tx.id] : loan.repaymentTxIds,
    };
    try {
      // Cash transaction + loan update go in one request so balances and the
      // loan's repaidAmount/repaymentTxIds always move together.
      const res = await fetch('/api/loans', { method: 'POST', body: JSON.stringify(tx ? { loan: updated, tx } : { loan: updated }), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      setLoans((prev) => prev.map((l) => l.id === loan.id ? updated : l));
      setPaybackFor(null);
      setPaybackForm({ amount: '', account: '' });
      toast(fullyPaid ? t('loans.toastSettled', { name: loan.contactName }) : t('loans.toastPayback'), 'success');
      if (tx) load();
    } catch {
      toast(t('loans.toastFailed'), 'error');
    } finally {
      setRecordingPayback(false);
    }
  }

  async function handleDeleteLoan(loan: Loan) {
    if (!confirm(t('loans.confirmDelete'))) return;
    const prev = loans;
    setLoans((ls) => ls.filter((l) => l.id !== loan.id));
    try {
      // The loans API reverses and deletes every linked cash transaction
      // (principal + paybacks) atomically, so the client just deletes the loan.
      const res = await fetch('/api/loans', { method: 'DELETE', body: JSON.stringify({ id: loan.id }), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      toast(t('loans.toastDeleted'), 'success');
      // Refresh balances + ledger if any cash transactions were reversed.
      if (loan.principalTxId || loan.repaymentTxIds.length) load();
    } catch {
      setLoans(prev);
      toast(t('loans.toastFailed'), 'error');
    }
  }

  // ── Split bills (one-time expense splits) ───────────────────────────────────
  // Only one-time splits surface here; recurring shared-bill splits live on the
  // Bills page (see lib/splits isOneOffSplit).
  const oneOffSplits = useMemo(() => splits.filter(isOneOffSplit), [splits]);
  const pendingSplits = useMemo(() => oneOffSplits.filter((s) => !s.settled).sort((a, b) => b.date.localeCompare(a.date)), [oneOffSplits]);
  const settledSplits = useMemo(() => oneOffSplits.filter((s) => s.settled).sort((a, b) => (b.settledDate || '').localeCompare(a.settledDate || '')), [oneOffSplits]);
  const pendingSplitGroups = useMemo(() => groupSplits(pendingSplits), [pendingSplits]);
  const settledSplitGroups = useMemo(() => groupSplits(settledSplits), [settledSplits]);
  const totalOwedSplits = useMemo(() => pendingSplits.reduce((s, x) => s + splitRemaining(x), 0), [pendingSplits]);

  function toggleSplitGroup(key: string) {
    setExpandedSplitGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  function openSplitExpense() {
    setCategoryPicked(false);
    setEditingGroupKey(null);
    setEditingGroupSplits([]);
    setSplitExpenseForm(EMPTY_SPLIT_EXPENSE);
    setSplitPayRows(null);
    setSplitParticipants([emptyParticipant()]);
    setShowSplitExpense(true);
  }
  function updateParticipant(key: string, patch: Partial<SplitParticipant>) {
    setSplitParticipants((prev) => prev.map((p) => p.key === key ? { ...p, ...patch } : p));
  }
  function addParticipantRow() {
    setSplitParticipants((prev) => [...prev, emptyParticipant()]);
  }
  function removeParticipantRow(key: string) {
    setSplitParticipants((prev) => prev.length > 1 ? prev.filter((p) => p.key !== key) : prev);
  }
  // Inline "add new contact" from a participant row — creates a reusable contact
  // and selects it in that row.
  async function handleAddParticipantContact(row: SplitParticipant) {
    const name = row.newName.trim();
    if (!name) return;
    setAddingContact(true);
    const contact: Contact = { id: generateId(), name, createdAt: new Date().toISOString() };
    try {
      const res = await fetch('/api/contacts', { method: 'POST', body: JSON.stringify(contact), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      setContacts((prev) => [...prev, contact].sort((a, b) => a.name.localeCompare(b.name)));
      updateParticipant(row.key, { contactId: contact.id, newName: '' });
      toast(t('bills.toastContactAdded'), 'success');
    } catch {
      toast(t('bills.toastFailedContact'), 'error');
    } finally {
      setAddingContact(false);
    }
  }
  // Auto-divide: clear every amount so all participants (and you, when included)
  // split the total evenly. Blank boxes are resolved live by resolveSplit.
  function splitEqually() {
    setSplitParticipants((prev) => prev.map((p) => ({ ...p, amount: '' })));
  }
  async function handleSaveSplitExpense() {
    const description = splitExpenseForm.description.trim();
    if (!description) return;
    // Only rows naming a person take part.
    const namedRows = splitParticipants.filter((p) => !!contacts.find((c) => c.id === p.contactId));
    if (namedRows.length === 0) { toast(t('bills.splitExpenseNeedPeople'), 'error'); return; }
    const amounts = namedRows.map((p) => (p.amount.trim() === '' ? null : (parseFloat(p.amount) || 0)));
    const totalInput = splitExpenseForm.total.trim() === '' ? null : (parseFloat(splitExpenseForm.total) || 0);
    // Total filled → divide it across people; total blank → sum the parts (your
    // own typed share included when you're in the split).
    const { shares, myShare, over, total } = resolveSplit(totalInput, amounts, splitExpenseForm.includeMe, parseFloat(splitExpenseForm.myShare) || 0);
    if (over) { toast(t('bills.splitExpenseOverTotal'), 'error'); return; }
    if (total <= 0) return;
    const resolved = namedRows
      .map((p, i) => ({ contact: contacts.find((c) => c.id === p.contactId)!, amount: roundCents(shares[i]) }))
      .filter((p) => p.amount > 0);
    if (resolved.length === 0) { toast(t('bills.splitExpenseNeedPeople'), 'error'); return; }
    const othersTotal = roundCents(resolved.reduce((s, p) => s + p.amount, 0));
    const paid = splitPayRows ? resolvePayments(total, splitPayRows) : null;
    if (paid?.issue) return;

    setSavingSplitExpense(true);
    const { date, account, category } = splitExpenseForm;
    const { requests, splits: created } = planSplitExpense({
      description, date, category, myShare,
      people: resolved.map((p) => ({ contactId: p.contact.id, name: p.contact.name, amount: p.amount })),
      payments: paid?.parts ?? [{ account, amount: total }],
      frontedDescription: (name) => t('bills.txFronted', { name, bill: description }),
    });
    try {
      // Sequentially: each fronted transfer moves the same account balance server-side.
      for (const { method, path, body } of requests) {
        const res = await fetch(path, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
        if (!res.ok) throw new Error();
      }
      setSplits((prev) => [...created, ...prev]);
      setShowSplitExpense(false);
      // Refresh balances/ledger when cash was fronted out of an account.
      if (account || paid) load();
      toast(t('bills.toastSplitExpense', { n: resolved.length, amount: formatCurrency(othersTotal) }), 'success');
    } catch {
      toast(t('bills.toastFailedSplit'), 'error');
      await load();
    } finally {
      setSavingSplitExpense(false);
    }
  }
  // Open / close the inline "record payment" form for one "owed to you" split,
  // mirroring the loan payback form. Opening pre-fills the amount with what's
  // still owed and the account with the one the share was fronted from.
  function openSplitPayback(split: Split) {
    if (splitPaybackFor === split.id) { setSplitPaybackFor(null); return; }
    setSplitPaybackFor(split.id);
    setSplitPaybackForm({ amount: String(splitRemaining(split)), account: split.account });
  }

  // Record a (possibly partial) payback for a split share — the same model as a
  // loan payback. The entered amount accumulates in repaidAmount; once it covers
  // the full share the split is marked settled. When an account is chosen the
  // share is returned INTO it as a cash-in transfer (bundled with the split so the
  // balance and the receivable move together); a note-only split just advances
  // repaidAmount.
  async function handleRecordSplitPayback(split: Split) {
    const remaining = splitRemaining(split);
    const entered = parseFloat(splitPaybackForm.amount) || 0;
    const applied = roundCents(Math.min(entered, remaining));
    if (applied <= 0) return;
    setRecordingSplitPayback(true);
    const account = splitPaybackForm.account;
    const tx: Transaction | null = account
      ? buildSplitTx('cashIn', applied, account, t('bills.txSettled', { name: split.contactName, bill: split.billName }), today())
      : null;
    const newRepaid = roundCents(split.repaidAmount + applied);
    const fullyPaid = newRepaid >= roundCents(split.amount) - 0.005;
    const updated: Split = {
      ...split,
      repaidAmount: newRepaid,
      settled: fullyPaid,
      settledDate: fullyPaid ? today() : '',
      repaymentTxIds: tx ? [...split.repaymentTxIds, tx.id] : split.repaymentTxIds,
    };
    const prev = splits;
    setSplits((list) => list.map((s) => s.id === split.id ? updated : s));
    try {
      const res = await fetch('/api/splits', { method: 'POST', body: JSON.stringify(tx ? { split: updated, tx } : updated), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      if (tx) load();
      toast(fullyPaid ? t('bills.toastSplitSettled', { name: split.contactName }) : t('bills.toastSplitPartial', { name: split.contactName, amount: formatCurrency(splitRemaining(updated)) }), 'success');
      setSplitPaybackFor(null);
      setSplitPaybackForm({ amount: '', account: '' });
    } catch {
      setSplits(prev);
      toast(t('bills.toastFailedSplit'), 'error');
    } finally {
      setRecordingSplitPayback(false);
    }
  }

  // Open the whole-group edit form for a pending split group: the group's card is
  // replaced in place by the same split-expense form used to create one, pre-filled
  // with the description, date, category, account, one participant row per member,
  // and — if you originally included yourself — the "include my share" toggle + your
  // share (looked up from the linked expense via myShareTxId). The total is left
  // blank so the form sums the parts (your share + everyone's), which round-trips the
  // stored amounts exactly while letting you edit your share and watch the total move.
  // Closing any add form / payback panel first keeps a single panel open.
  function openEditSplitGroup(group: SplitGroup) {
    setShowSplitExpense(false);
    setSplitPaybackFor(null);
    setEditingGroupKey(group.key);
    setEditingGroupSplits(group.splits);
    const myRows = myShareRows(group.splits, transactions);
    const paidWith = splitPayments(group.splits, myRows);
    const several = splitPaidWithSeveral(group.splits, myRows);
    setSplitPayRows(several ? paymentRows(paidWith, generateId) : null);
    setSplitExpenseForm({
      description: group.billName,
      total: '',
      date: group.date,
      account: group.splits[0]?.account ?? '',
      category: group.splits[0]?.category ?? 'Food',
      includeMe: myRows.length > 0,
      myShare: myRows.length ? String(roundCents(myRows.reduce((s, x) => s + x.amount, 0))) : '',
    });
    // A share that came from two accounts is two records, but one person.
    const rows: SplitParticipant[] = [];
    for (const s of group.splits) {
      const same = several ? rows.find((r) => r.contactId === s.contactId) : undefined;
      if (same) same.amount = String(roundCents(Number(same.amount) + s.amount));
      else rows.push({ key: s.id, contactId: s.contactId, amount: String(s.amount), newName: '' });
    }
    setSplitParticipants(rows);
  }
  function cancelEditGroup() {
    setEditingGroupKey(null);
    setEditingGroupSplits([]);
    setSplitExpenseForm(EMPTY_SPLIT_EXPENSE);
    setSplitPayRows(null);
    setSplitParticipants([emptyParticipant()]);
  }
  // Saves a whole-group edit by reconciling the resolved participant shares against
  // the group's original members: a member still present is updated (its fronted
  // transfer rebuilt via the splits PUT, paybacks preserved, settled recomputed); a
  // newly-added person is created (POST); a removed person is deleted (DELETE, which
  // cascades the reversal of its fronted/payback transfers). All members share the
  // group's billId + date, so a date change moves the whole group together.
  //
  // Your own share is reconciled too: the linked `expense` row (myShareTxId) is
  // updated when it changes, created when you newly include yourself, or deleted when
  // you drop to 0 — and the resulting id is written onto every member so the group
  // stays linked. A final reload resyncs splits and balances after the writes.
  async function handleSaveEditGroup() {
    const originals = editingGroupSplits;
    const description = splitExpenseForm.description.trim();
    if (!description) return;
    const namedRows = splitParticipants.filter((p) => !!contacts.find((c) => c.id === p.contactId));
    if (namedRows.length === 0) { toast(t('bills.splitExpenseNeedPeople'), 'error'); return; }
    const amounts = namedRows.map((p) => (p.amount.trim() === '' ? null : (parseFloat(p.amount) || 0)));
    const totalInput = splitExpenseForm.total.trim() === '' ? null : (parseFloat(splitExpenseForm.total) || 0);
    const { shares, myShare, over, total } = resolveSplit(totalInput, amounts, splitExpenseForm.includeMe, parseFloat(splitExpenseForm.myShare) || 0);
    if (over) { toast(t('bills.splitExpenseOverTotal'), 'error'); return; }
    if (total <= 0) return;
    const resolved = namedRows
      .map((p, i) => ({ contact: contacts.find((c) => c.id === p.contactId)!, amount: roundCents(shares[i]) }))
      .filter((p) => p.amount > 0);
    if (resolved.length === 0) { toast(t('bills.splitExpenseNeedPeople'), 'error'); return; }

    setSavingEditGroup(true);
    const { date, account, category } = splitExpenseForm;
    const myRows = myShareRows(originals, transactions);
    const payments = splitPayRows ? resolvePayments(total, splitPayRows).parts : splitPaidWithSeveral(originals, myRows) ? [{ account, amount: total }] : undefined;
    try {
      const requests = planSplitGroupEdit({
        originals,
        members: resolved.map((r) => ({ contactId: r.contact.id, name: r.contact.name, amount: r.amount })),
        description, date, account, category, myShare,
        myRows, payments,
        frontedDescription: (name) => t('bills.txFronted', { name, bill: description }),
      });
      // Sequentially: each fronted transfer moves the same account balance server-side.
      for (const { method, path, body } of requests) {
        const res = await fetch(path, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
        if (!res.ok) throw new Error();
      }
      await load();
      cancelEditGroup();
      toast(t('bills.toastSplitUpdated'), 'success');
    } catch (e) {
      if (e instanceof PaidBackError) { toast(t('payment.paidBack', { name: e.person }), 'error'); return; }
      toast(t('bills.toastFailedSplit'), 'error');
      await load();
    } finally {
      setSavingEditGroup(false);
    }
  }

  // One pending "owed to you" person inside a group card: remaining amount, a
  // progress bar + "{paid} of {total} paid" once partially paid, a "Record
  // payment" button, delete, and the inline payback form it toggles open.
  function renderPendingSplitRow(split: Split) {
    const expanded = splitPaybackFor === split.id;
    const remaining = splitRemaining(split);
    const partial = (split.repaidAmount || 0) > 0;
    const pct = split.amount > 0 ? Math.min(100, (split.repaidAmount / split.amount) * 100) : 0;
    return (
      <div key={split.id} className="px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{split.contactName}</p>
            {split.account && splits.some((s) => s.id !== split.id && s.billId === split.billId && s.date === split.date && s.contactId === split.contactId && s.account !== split.account) && <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">{t('payment.fromAccount', { account: accountName(split.account) })}</p>}
            {partial && <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500 mt-0.5">{t('bills.splitPaidOf', { paid: formatCurrency(split.repaidAmount), total: formatCurrency(split.amount) })}</p>}
          </div>
          <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 shrink-0">{formatCurrency(remaining)}</span>
        </div>
        {partial && (
          <div className="mt-2 h-1.5 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
          </div>
        )}
        <div className="flex items-center gap-2 mt-2.5">
          <Button size="sm" variant="secondary" className="h-9" onClick={() => openSplitPayback(split)}>
            <HandCoins className="w-4 h-4" />{t('bills.recordSplitPayment')}
          </Button>
          <button aria-label={t('common.delete')} title={t('common.delete')} onClick={() => handleDeleteSplit(split)} className="p-2 text-slate-300 dark:text-slate-600 hover:text-rose-500 dark:hover:text-rose-400 rounded-lg transition-colors ml-auto">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
        <Collapsible open={expanded}>
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-700/60 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label={t('loans.paybackAmount')} type="number" min="0" step="0.01" value={splitPaybackForm.amount} onChange={(e) => setSplitPaybackForm((f) => ({ ...f, amount: e.target.value }))} />
              <Select
                label={t('loans.intoAccount')}
                value={splitPaybackForm.account}
                options={[{ value: '', label: t('loans.noAccount') }, ...accounts.filter((a) => a.type !== 'pool').map((a) => ({ value: a.id, label: `${a.name} (${formatCurrency(a.balance)})` }))]}
                onChange={(e) => setSplitPaybackForm((f) => ({ ...f, account: e.target.value }))}
              />
            </div>
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1 h-10" onClick={() => setSplitPaybackFor(null)}>{t('common.cancel')}</Button>
              <Button className="flex-1 h-10" onClick={() => handleRecordSplitPayback(split)} disabled={recordingSplitPayback || !splitPaybackForm.amount}>{recordingSplitPayback ? t('common.saving') : t('loans.confirmPayback')}</Button>
            </div>
          </div>
        </Collapsible>
      </div>
    );
  }
  async function handleDeleteSplit(split: Split) {
    if (!confirm(t('bills.confirmDeleteSplit'))) return;
    const prev = splits;
    setSplits((s) => s.filter((x) => x.id !== split.id));
    try {
      const res = await fetch('/api/splits', { method: 'DELETE', body: JSON.stringify({ id: split.id }), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      // The splits API reverses any linked fronted/settle/payback transfers atomically.
      if (split.frontedTxId || split.settleTxId || split.repaymentTxIds.length) load();
    } catch {
      setSplits(prev);
      toast(t('bills.toastFailedSplit'), 'error');
    }
  }

  const { totalIncome, totalExpense } = useMemo(() => {
    let income = 0, expense = 0;
    for (const tx of filtered) {
      if (tx.type === 'income') income += tx.amount;
      else if (tx.type === 'expense') expense += tx.amount;
    }
    return { totalIncome: income, totalExpense: expense };
  }, [filtered]);
  const accountName = (id: string) => accountMap[id] ?? id;
  // Live preview for the split-expense form. Only rows with a chosen contact
  // count. Total filled → divide it across people (blanks auto-divide the rest);
  // total blank → sum each typed amount (plus your share when you're included).
  const seTotalInput = splitExpenseForm.total.trim() === '' ? null : (parseFloat(splitExpenseForm.total) || 0);
  const seHasTotal = (seTotalInput ?? 0) > 0;
  const seNamedRows = splitParticipants.filter((p) => !!contacts.find((c) => c.id === p.contactId));
  const seAmounts = seNamedRows.map((p) => (p.amount.trim() === '' ? null : (parseFloat(p.amount) || 0)));
  const seComputed = resolveSplit(seTotalInput, seAmounts, splitExpenseForm.includeMe, parseFloat(splitExpenseForm.myShare) || 0);
  const seShareByKey = new Map<string, number>();
  seNamedRows.forEach((p, i) => seShareByKey.set(p.key, seComputed.shares[i]));
  const seOthersSum = roundCents(seComputed.shares.reduce((s, a) => s + a, 0));
  const seMyShare = seComputed.myShare;
  const seOver = seComputed.over;
  const seTotal = seComputed.total;
  const sePayIssue = splitPayRows ? resolvePayments(seTotal, splitPayRows).issue : null;

  // The split-an-expense form, reused for both creating a new split and editing an
  // existing group in place. The only differences in edit mode (editingGroupKey set):
  // the create-only help text is hidden and the footer saves the group instead. The
  // "include my share" controls show in both modes — on edit they're pre-filled from
  // the group's linked personal expense (see openEditSplitGroup / handleSaveEditGroup).
  function renderSplitExpenseForm() {
    const editing = editingGroupKey !== null;
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
        <FormFill
          key={editingGroupKey ?? 'new'} kind="people_split" editing={editing} accounts={accounts}
          values={{ description: splitExpenseForm.description, total: splitExpenseForm.total, date: splitExpenseForm.date, account: splitExpenseForm.account, category: splitExpenseForm.category, includeMe: splitExpenseForm.includeMe ? 'yes' : 'no', myShare: splitExpenseForm.myShare }}
          onFill={({ includeMe, ...patch }, { people, values, payments: read }) => {
            if (patch.category) setCategoryPicked(true);
            if (values.account) setSplitPayRows(null);
            else if (read) setSplitPayRows(read.map((p) => newPaymentRow(generateId(), p.account, p.amount)));
            setSplitExpenseForm((f) => ({ ...f, ...patch, ...(includeMe ? { includeMe: includeMe === 'yes' } : {}) }));
            setSplitParticipants((rows) => mergePeople(rows, people, editing, generateId));
          }}
        />
        {!editing && <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">{t('bills.splitExpenseHelp')}</p>}
        <Input label={t('common.description')} placeholder={t('bills.splitExpensePlaceholder')} value={splitExpenseForm.description} onChange={(e) => setSplitExpenseForm((f) => ({ ...f, description: e.target.value }))} />
        {!editing && (
          <PastHint
            description={splitExpenseForm.description} type="expense" transactions={transactions} categories={expenseCategories} accounts={accounts}
            free={[...(categoryPicked && splitExpenseForm.category ? [] : ['category' as const]), ...(splitExpenseForm.account || splitPayRows ? [] : ['account' as const])]}
            onUse={(u) => { setSplitExpenseForm((f) => ({ ...f, ...u })); setCategoryPicked(true); }}
          />
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={!seHasTotal && seTotal > 0 ? t('bills.totalAmountAuto') : t('bills.totalAmount')}
            type="number" min="0" step="0.01"
            placeholder={!seHasTotal && seTotal > 0 ? seTotal.toFixed(2) : '0.00'}
            value={splitExpenseForm.total}
            onChange={(e) => setSplitExpenseForm((f) => ({ ...f, total: e.target.value }))}
          />
          <Input label={t('common.date')} type="date" value={splitExpenseForm.date} onChange={(e) => setSplitExpenseForm((f) => ({ ...f, date: e.target.value }))} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select label={t('common.category')} value={splitExpenseForm.category} options={orBlank(splitExpenseForm.category, expenseCategories.map((c) => ({ value: c, label: c })), t('common.selectPlaceholder'))} onChange={(e) => { setSplitExpenseForm((f) => ({ ...f, category: e.target.value })); setCategoryPicked(true); }} />
          {!splitPayRows && <Select label={t('bills.payFromOptional')} value={splitExpenseForm.account} options={[{ value: '', label: t('loans.noAccount') }, ...accounts.filter((a) => a.type !== 'pool').map((a) => ({ value: a.id, label: a.name }))]} onChange={(e) => setSplitExpenseForm((f) => ({ ...f, account: e.target.value }))} />}
        </div>
        <PaymentSplit
          rows={splitPayRows} total={seTotal} account={splitExpenseForm.account}
          accounts={accounts.filter((a) => a.type !== 'pool').map((a) => ({ value: a.id, label: a.name }))}
          onChange={(rows, account) => { setSplitPayRows(rows); if (account !== undefined) setSplitExpenseForm((f) => ({ ...f, account })); }}
        />

        {/* Participants */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2"><Users className="w-4 h-4" />{t('bills.whoShared')}</span>
            {seHasTotal && <button type="button" onClick={splitEqually} className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline">{t('bills.splitEqually')}</button>}
          </div>
          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input type="checkbox" checked={splitExpenseForm.includeMe} onChange={(e) => setSplitExpenseForm((f) => ({ ...f, includeMe: e.target.checked }))} className="w-4 h-4 rounded accent-indigo-600" />
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{t('bills.includeMe')}</span>
          </label>
          {!seHasTotal && splitExpenseForm.includeMe && (
            <Input label={t('bills.yourShareInput')} type="number" min="0" step="0.01" placeholder="0.00" value={splitExpenseForm.myShare} onChange={(e) => setSplitExpenseForm((f) => ({ ...f, myShare: e.target.value }))} />
          )}
          {splitParticipants.map((p) => (
            <div key={p.key} className="space-y-2 rounded-xl bg-slate-50 dark:bg-slate-700/40 p-3">
              <div className="flex gap-2 items-end">
                <div className="flex-1 min-w-0">
                  <Select
                    label={t('bills.person')}
                    value={p.contactId}
                    options={[
                      { value: '', label: t('bills.selectContact') },
                      ...contacts.map((c) => ({ value: c.id, label: c.name })),
                      { value: NEW_CONTACT, label: t('bills.addNewContact') },
                    ]}
                    onChange={(e) => updateParticipant(p.key, { contactId: e.target.value })}
                  />
                </div>
                <div className="w-28 shrink-0">
                  <Input label={seHasTotal && seShareByKey.has(p.key) && p.amount.trim() === '' ? t('bills.shareAuto') : t('bills.theirShareShort')} type="number" min="0" step="0.01" placeholder={seHasTotal && seShareByKey.has(p.key) ? (seShareByKey.get(p.key) ?? 0).toFixed(2) : '0.00'} value={p.amount} onChange={(e) => updateParticipant(p.key, { amount: e.target.value })} />
                </div>
                <button type="button" onClick={() => removeParticipantRow(p.key)} disabled={splitParticipants.length === 1} className="mb-1.5 p-2 text-slate-400 dark:text-slate-500 hover:text-rose-500 dark:hover:text-rose-400 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed" title={t('common.delete')}>
                  <X className="w-4 h-4" />
                </button>
              </div>
              {p.contactId === NEW_CONTACT && (
                <div className="flex gap-2 items-end">
                  <div className="flex-1"><Input label={t('bills.newContactName')} placeholder={t('bills.phContactName')} value={p.newName} onChange={(e) => updateParticipant(p.key, { newName: e.target.value })} /></div>
                  <Button type="button" variant="secondary" className="shrink-0" onClick={() => handleAddParticipantContact(p)} disabled={addingContact || !p.newName.trim()}><UserPlus className="w-4 h-4" />{t('bills.addContact')}</Button>
                </div>
              )}
            </div>
          ))}
          <button type="button" onClick={addParticipantRow} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-500 dark:text-slate-400 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
            <Plus className="w-4 h-4" />{t('bills.addPerson')}
          </button>
          <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500 px-1">{t('bills.splitSmartHint')}</p>
          {seTotal > 0 && (
            <div className={`flex items-center justify-between text-xs font-bold px-1 pt-1 ${seOver ? 'text-rose-600 dark:text-rose-400' : ''}`}>
              <span className="text-slate-500 dark:text-slate-400">{t('bills.yourShare')}: <span className="text-slate-900 dark:text-slate-100">{formatCurrency(seMyShare)}</span></span>
              <span className="text-slate-500 dark:text-slate-400">{t('bills.theyOwe')}: <span className="text-emerald-600 dark:text-emerald-400">{formatCurrency(seOthersSum)}</span></span>
            </div>
          )}
          {seOver && <p className="text-xs font-bold text-rose-600 dark:text-rose-400 px-1">{t('bills.splitExpenseOverTotal')}</p>}
        </div>

        <div className="flex gap-3 pt-1">
          <Button variant="secondary" className="flex-1" onClick={editing ? cancelEditGroup : () => setShowSplitExpense(false)}>{t('common.cancel')}</Button>
          {editing ? (
            <Button className="flex-1" onClick={handleSaveEditGroup} disabled={savingEditGroup || !splitExpenseForm.description.trim() || !splitExpenseForm.category || seTotal <= 0 || seOver || !!sePayIssue || hasUnadded(splitParticipants)}>
              {savingEditGroup ? t('common.saving') : t('common.save')}
            </Button>
          ) : (
            <Button className="flex-1" onClick={handleSaveSplitExpense} disabled={savingSplitExpense || !splitExpenseForm.description.trim() || !splitExpenseForm.category || seTotal <= 0 || seOver || !!sePayIssue || hasUnadded(splitParticipants)}>
              {savingSplitExpense ? t('common.saving') : t('bills.recordSplit')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  // Live preview for a NEW group loan. Total filled → divide across people
  // (blank = auto); total blank → sum each typed share. You never take a share.
  const loanIsGroup = loanParticipants.length >= 2;
  const loanTotalInput = loanForm.amount.trim() === '' ? null : (parseFloat(loanForm.amount) || 0);
  const loanHasTotal = (loanTotalInput ?? 0) > 0;
  const loanNamedRows = loanParticipants.filter((p) => !!contacts.find((c) => c.id === p.contactId));
  const loanAmounts = loanNamedRows.map((p) => (p.amount.trim() === '' ? null : (parseFloat(p.amount) || 0)));
  const loanComputed = resolveSplit(loanTotalInput, loanAmounts, false);
  const loanTotal = loanComputed.total;
  const loanShareByKey = new Map<string, number>();
  loanNamedRows.forEach((p, i) => loanShareByKey.set(p.key, loanComputed.shares[i]));
  const loanOver = loanComputed.over;
  // When a total is typed but the explicit shares don't fill it, the leftover is
  // unassigned (no one's auto pool to absorb it, since you're not in a loan).
  const loanUnassigned = loanHasTotal ? loanComputed.myShare : 0;
  const loanCanSave = editingLoanId
    ? (!!loanForm.amount && !!loanForm.contactId && loanForm.contactId !== NEW_CONTACT)
    : (loanTotal > 0 && loanNamedRows.length > 0 && !loanOver);
  const merchantRows = useMemo(() => buildMerchantRows(mergePaymentSplits(filtered)), [filtered]);
  // Reset paging whenever the active filters change. Adjusting state during
  // render (rather than in an effect) avoids a cascading re-render.
  const filterKey = `${search}|${filter}|${categoryFilters.join(',')}|${accountFilters.join(',')}|${selectedMonth ?? 'all'}|${JSON.stringify(range)}|${tagFilter}`;
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setVisibleCount(PAGE_SIZE);
  }
  const visibleTransactions = useMemo(() => {
    let end = visibleCount;
    // Never cut a split entry in two.
    while (filtered[end]?.splitGroupId && filtered[end].splitGroupId === filtered[end - 1]?.splitGroupId) end += 1;
    return filtered.slice(0, end);
  }, [filtered, visibleCount]);
  const hasMore = filtered.length > visibleTransactions.length;
  const groupedByDate = useMemo(() => {
    const groups: Array<{ date: string; txs: Transaction[] }> = [];
    for (const tx of visibleTransactions) {
      const last = groups[groups.length - 1];
      if (!last || last.date !== tx.date) groups.push({ date: tx.date, txs: [tx] });
      else last.txs.push(tx);
    }
    return groups;
  }, [visibleTransactions]);
  const payFrom = accounts.filter((a) => a.type !== 'pool').map((a) => ({ value: a.id, label: a.type === 'credit' || a.type === 'loan' ? `${a.name} (owed: ${formatCurrency(a.balance)})` : `${a.name} (${formatCurrency(a.balance)})` }));
  const activeFilterCount = (filter !== 'all' ? 1 : 0) + categoryFilters.length + accountFilters.length + rangeFilterCount(range) + (tagFilter ? 1 : 0);

  const filterLabels: Record<string, string> = {
    all: t('common.all'),
    income: t('common.income'),
    expense: t('common.expenses'),
    transfer: t('common.transfers'),
  };

  // Category section in the filter sheet tracks the selected TYPE: expense → only
  // expense categories, income → only income, all → both (rendered as two
  // separately-headed groups), transfer → hidden (transfers aren't categorized).
  const showDraftExpenseCats = draftFilter === 'all' || draftFilter === 'expense';
  const showDraftIncomeCats = draftFilter === 'all' || draftFilter === 'income';
  const showDraftCategories = draftFilter !== 'transfer';

  return (
    <div className="page-shell max-w-5xl space-y-6 sm:space-y-8">
      <PullToRefresh onRefresh={() => load(true)} />

      <PageHeader
        icon={ArrowLeftRight}
        tone="indigo"
        title={t('transactions.title')}
        subtitle={t('transactions.subtitle')}
        action={
          <div className="flex gap-2 flex-wrap md:justify-end">
          {templates.length > 0 && (
            <Button variant="secondary" className="shadow-sm" onClick={() => setShowTemplates(true)}>
              <BookmarkCheck className="w-4 h-4" />
              {t('transactions.templates')}
            </Button>
          )}
          <Button variant="secondary" className="shadow-sm relative" onClick={() => setSplitsOpen(true)}>
            <SplitIcon className="w-4 h-4" />
            {t('splits.tab')}
            {pendingSplits.length > 0 && (
              <span className="ml-1 inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-indigo-600 text-white text-[11px] font-bold">{pendingSplits.length}</span>
            )}
          </Button>
          <Button variant="secondary" className="shadow-sm relative" onClick={() => setLoansOpen(true)}>
            <HandCoins className="w-4 h-4" />
            {t('loans.loans')}
            {openLoans.length > 0 && (
              <span className="ml-1 inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-indigo-600 text-white text-[11px] font-bold">{openLoans.length}</span>
            )}
          </Button>
          <Button variant="secondary" className="shadow-sm" onClick={() => exportCSV(filtered, accountName)}>
            <Download className="w-4 h-4" />
            {t('transactions.exportCsv')}
          </Button>
          <Button onClick={openAdd} className="shadow-sm"><Plus className="w-5 h-5" />{t('transactions.addTransaction')}</Button>
          </div>
        }
      />
      <NovaTip page="transactions" />
      <Suggestions
        dismissed={dismissed} onDismiss={dismiss} onSaved={() => load(true)}
        items={categoryFixes.map((x) => ({
          key: x.key, action: t('suggest.catAction'), text: t('suggest.cat', { n: x.ids.length, desc: x.description, category: x.category }),
          plan: { tool: 'bulk_edit_category', input: { transaction_ids: x.ids, new_category: x.category } },
        }))}
      />

      {/* Month navigator — scopes the totals + ledger to one month */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-sm">
          <button
            onClick={() => setSelectedMonth((m) => shiftMonth(m ?? currentMonth(), -1))}
            disabled={selectedMonth === null}
            className="h-11 px-3 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title={t('transactions.prevMonth')}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className={`h-11 px-2 min-w-[8.5rem] flex items-center justify-center text-sm font-bold ${selectedMonth === null ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'}`}>
            {selectedMonth === null ? t('transactions.allTime') : formatMonthLabel(selectedMonth, lang)}
          </span>
          <button
            onClick={() => setSelectedMonth((m) => shiftMonth(m ?? currentMonth(), 1))}
            disabled={selectedMonth === null || selectedMonth >= currentMonth()}
            className="h-11 px-3 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title={t('transactions.nextMonth')}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <button
          onClick={() => setSelectedMonth((m) => (m === null ? currentMonth() : null))}
          className={`h-11 px-4 rounded-2xl text-sm font-bold transition-all duration-200 shrink-0 ${selectedMonth === null ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 shadow-sm'}`}
        >
          {t('transactions.allTime')}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Card className="p-4 sm:p-5 min-w-0">
          <p className="stat-label text-slate-500 dark:text-slate-400">{t('common.income')}</p>
          <FitText loading={loading} maxSize={18} minSize={11} className="font-extrabold text-emerald-600 dark:text-emerald-400 mt-1.5">{formatCompact(totalIncome)}</FitText>
        </Card>
        <Card className="p-4 sm:p-5 min-w-0">
          <p className="stat-label text-slate-500 dark:text-slate-400">{t('transactions.spending')}</p>
          <FitText loading={loading} maxSize={18} minSize={11} className="font-extrabold text-rose-600 dark:text-rose-400 mt-1.5">{formatCompact(totalExpense)}</FitText>
        </Card>
        <Card className="p-4 sm:p-5 min-w-0 border-indigo-100 dark:border-indigo-800/50">
          <p className="stat-label text-slate-500 dark:text-slate-400">{t('common.net')}</p>
          <FitText loading={loading} maxSize={18} minSize={11} className={`font-extrabold mt-1.5 ${totalIncome - totalExpense >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{formatCompact(totalIncome - totalExpense)}</FitText>
        </Card>
      </div>

      {/* Loans / IOUs summary — tap to open the tracker */}
      {openLoans.length > 0 && (
        <button onClick={() => setLoansOpen(true)} className="w-full flex items-center justify-between p-4 rounded-3xl bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700/60 hover:border-slate-200 dark:hover:border-slate-700 transition-colors text-left shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-100 dark:border-indigo-800/50 flex items-center justify-center shrink-0">
              <HandCoins className="w-5 h-5 text-indigo-500 dark:text-indigo-400" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('loans.title')}</p>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">{t('loans.openCount', { n: openLoans.length })}</p>
            </div>
          </div>
          <div className="flex flex-col items-end gap-0.5">
            {owedToYou > 0 && <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{t('loans.owedToYou')} {formatCurrency(owedToYou)}</span>}
            {youOwe > 0 && <span className="text-xs font-bold text-rose-600 dark:text-rose-400">{t('loans.youOwe')} {formatCurrency(youOwe)}</span>}
          </div>
        </button>
      )}

      {/* Split bills summary — tap to open the tracker */}
      {pendingSplits.length > 0 && (
        <button onClick={() => setSplitsOpen(true)} className="w-full flex items-center justify-between p-4 rounded-3xl bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700/60 hover:border-slate-200 dark:hover:border-slate-700 transition-colors text-left shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-100 dark:border-emerald-800/50 flex items-center justify-center shrink-0">
              <SplitIcon className="w-5 h-5 text-emerald-500 dark:text-emerald-400" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('splits.title')}</p>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">{t('bills.sharedOpenCount', { n: pendingSplits.length })}</p>
            </div>
          </div>
          {totalOwedSplits > 0 && <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{t('bills.owedToYou')} {formatCurrency(totalOwedSplits)}</span>}
        </button>
      )}

      {/* Filters + view toggle */}
      <div className="flex flex-col gap-2">
        <div className="flex gap-2 items-center">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
            <input className="w-full h-11 pl-10 pr-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10 transition-all duration-200 shadow-sm" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button
            onClick={openFilterSheet}
            className={`h-11 px-4 rounded-2xl text-sm font-bold transition-all duration-200 flex items-center gap-2 shrink-0 ${activeFilterCount > 0 ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}`}
          >
            <Filter className="w-4 h-4" />
            {activeFilterCount > 0 ? `${t('transactions.filters')} (${activeFilterCount})` : t('transactions.filters')}
          </button>
          <div className="flex bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shrink-0">
            <button onClick={() => setViewMode('list')} aria-pressed={viewMode === 'list'} className={`px-3 h-11 transition-all duration-200 ${viewMode === 'list' ? 'bg-indigo-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'}`} aria-label={t('transactions.viewList')} title={t('transactions.viewList')}>
              <List className="w-4 h-4" />
            </button>
            <button onClick={() => setViewMode('merchant')} aria-pressed={viewMode === 'merchant'} className={`px-3 h-11 transition-all duration-200 ${viewMode === 'merchant' ? 'bg-indigo-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'}`} aria-label={t('transactions.viewMerchant')} title={t('transactions.viewMerchant')}>
              <Users className="w-4 h-4" />
            </button>
          </div>
        </div>
        {/* Active filter chips */}
        {activeFilterCount > 0 && (
          <div className="flex gap-2 flex-wrap">
            {filter !== 'all' && (
              <button onClick={() => setFilter('all')} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-100 dark:border-indigo-800/50">
                {filterLabels[filter]} <X className="w-3 h-3" />
              </button>
            )}
            {categoryFilters.map((c) => (
              <button key={`chip-${c}`} onClick={() => toggleCategory(c)} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-100 dark:border-indigo-800/50">
                {c} <X className="w-3 h-3" />
              </button>
            ))}
            {accountFilters.map((id) => (
              <button key={`chip-acct-${id}`} onClick={() => toggleAccount(id)} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-100 dark:border-indigo-800/50">
                {accountName(id)} <X className="w-3 h-3" />
              </button>
            ))}
            {tagFilter && (
              <button onClick={() => setTagFilter('')} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-100 dark:border-indigo-800/50">
                #{tagFilter} <X className="w-3 h-3" />
              </button>
            )}
            {(range.from || range.to) && (
              <button onClick={() => setRange((r) => ({ ...r, from: '', to: '' }))} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-100 dark:border-indigo-800/50">
                {range.from ? formatDate(range.from, lang) : '…'} – {range.to ? formatDate(range.to, lang) : '…'} <X className="w-3 h-3" />
              </button>
            )}
            {(range.min || range.max) && (
              <button onClick={() => setRange((r) => ({ ...r, min: '', max: '' }))} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-100 dark:border-indigo-800/50">
                {range.min ? formatCurrency(Number(range.min)) : '…'} – {range.max ? formatCurrency(Number(range.max)) : '…'} <X className="w-3 h-3" />
              </button>
            )}
            {activeFilterCount > 1 && (
              <button onClick={clearAllFilters} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 text-xs font-bold border border-rose-100 dark:border-rose-800/50">
                {t('transactions.clearFilters')} <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <TransactionsSkeleton />
      ) : error ? (
        <LoadError title={t('transactions.errorTitle')} body={t('transactions.errorBody')} onRetry={() => load(true)} />
      ) : filtered.length === 0 ? (
        transactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-20 h-20 rounded-3xl bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center mb-5">
              <ArrowLeftRight className="w-8 h-8 text-indigo-400" />
            </div>
            <h3 className="text-slate-800 dark:text-slate-200 font-bold text-lg mb-1">{t('transactions.noTransactionsYet')}</h3>
            <p className="text-slate-500 dark:text-slate-400 text-sm mb-6 max-w-xs">{t('transactions.noTransactionsYetBody')}</p>
            <Button onClick={openAdd} className="shadow-sm"><Plus className="w-4 h-4" />{t('transactions.addTransaction')}</Button>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-20 h-20 rounded-3xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-5">
              <Search className="w-8 h-8 text-slate-400 dark:text-slate-500" />
            </div>
            <h3 className="text-slate-800 dark:text-slate-200 font-bold text-lg mb-1">{t('transactions.noResultsTitle')}</h3>
            <p className="text-slate-500 dark:text-slate-400 text-sm mb-4">{t('transactions.noResultsBody')}</p>
            <Button variant="secondary" onClick={clearAllFilters}>
              {t('transactions.clearFilters')}
            </Button>
          </div>
        )
      ) : viewMode === 'merchant' ? (
        /* ── Merchant View ─────────────────────────────────────────────── */
        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-400 dark:text-slate-500 px-1">{t('transactions.merchantCount', { n: merchantRows.length })}</p>
          {merchantRows.map((row) => {
            const isExpanded = expandedMerchant === row.merchant;
            return (
              <div key={row.merchant} className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-100 dark:border-slate-700/60 overflow-hidden">
                <button
                  onClick={() => setExpandedMerchant(isExpanded ? null : row.merchant)}
                  className="w-full flex items-center justify-between p-4 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors text-left"
                >
                  <div className="flex items-center gap-3">
                    <CategoryIconBadge category={row.transactions[0]?.category ?? ''} type={row.transactions[0]?.type ?? 'expense'} className="w-10 h-10 rounded-xl" />
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{row.merchant || t('transactions.noDescription')}</p>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">{t('transactions.transactionCount', { n: row.count, date: formatDate(row.lastDate, lang) })}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">{formatCurrency(row.total)}</span>
                    {isExpanded ? <ChevronDown className="w-4 h-4 text-slate-400 dark:text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-400 dark:text-slate-500" />}
                  </div>
                </button>
                <Collapsible open={isExpanded}>
                  <div className="border-t border-slate-100 dark:border-slate-700/60 divide-y divide-slate-50 dark:divide-slate-700/60">
                    {row.transactions.map((tx) => (
                      <div key={tx.id} className="flex items-center justify-between px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-700 dark:text-slate-300 shrink-0">{formatDate(tx.date, lang)}</p>
                          <p className="text-xs font-medium text-slate-400 dark:text-slate-500 truncate">{tx.category} · {severalGroups.has(tx.splitGroupId ?? '') ? t('payment.paidWith', { n: paymentsOf(severalGroups.get(tx.splitGroupId!)!).length }) : accountName(tx.account)}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`text-sm font-extrabold whitespace-nowrap ${tx.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : tx.type === 'transfer' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-900 dark:text-slate-100'}`}>
                            {tx.type === 'income' ? '+' : tx.type === 'transfer' ? '' : '-'}{formatCurrency(tx.amount)}
                          </span>
                          <Button variant="ghost" size="icon" aria-label={t('common.edit')} className="text-slate-400 dark:text-slate-500 h-8 w-8 rounded-xl" onClick={() => openEdit(tx)}><Pencil className="w-3.5 h-3.5" /></Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </Collapsible>
              </div>
            );
          })}
        </div>
      ) : (
        /* ── List View (date-grouped + swipe-to-delete) ────────────────── */
        <div className="space-y-1">
          {groupedByDate.map(({ date, txs }) => (
            <div key={date}>
              <div className="flex items-center gap-3 px-1 py-2">
                <span className="text-xs font-bold text-slate-400 dark:text-slate-500 whitespace-nowrap">{formatDate(date, lang)}</span>
                <div className="flex-1 h-px bg-slate-100 dark:bg-slate-800" />
              </div>
              <div className="space-y-2">
                {groupLedgerItems(txs).map((item) => item.kind === 'group' ? (
                  <SplitGroupRow
                    key={item.group.splitGroupId}
                    group={item.group}
                    accountName={accountName}
                    expanded={expandedTxSplits.has(item.group.splitGroupId)}
                    onToggle={() => toggleTxSplitExpand(item.group.splitGroupId)}
                    managed={item.group.transactions.some((x) => managedTxIds.has(x.id))}
                    onEdit={severalGroups.has(item.group.splitGroupId) ? (isPaymentSplit(item.group.transactions) && !managedTxIds.has(item.group.transactions[0].id) ? () => openEdit(item.group.transactions[0]) : undefined) : () => openEditCatSplit(item.group)}
                    onDelete={isTabGroup(item.group.splitGroupId) || item.group.transactions.some((x) => managedTxIds.has(x.id)) ? undefined : () => handleDeleteSplitGroup(item.group)}
                  />
                ) : (
                  <SwipeableRow
                    key={item.tx.id}
                    tx={item.tx}
                    accountName={accountName}
                    onEdit={openEdit}
                    onDelete={handleDelete}
                    managed={managedTxIds.has(item.tx.id)}
                    partOf={severalGroups.get(item.tx.splitGroupId ?? '')}
                    onSplit={item.tx.type === 'expense' && !managedTxIds.has(item.tx.id) && !severalGroups.has(item.tx.splitGroupId ?? '') ? openCatSplitExpense : undefined}
                  />
                ))}
              </div>
            </div>
          ))}
          {hasMore && (
            <div className="pt-4 flex justify-center">
              <Button variant="secondary" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>
                {t('transactions.showMore', { count: filtered.length - visibleTransactions.length })}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* ── Add/Edit Transaction Modal ───────────────────────────────────── */}
      <Modal open={open} onClose={closeModal} title={editTarget ? t('transactions.editTransaction') : t('transactions.newTransaction')}>
        <FormFill
          kind="transaction" editing={!!editTarget} accounts={accounts} values={form}
          locked={editManaged ? ['type', 'account', 'toAccount'] : undefined}
          onFill={(patch, { values, payments: read }) => {
            setForm((f) => ({ ...f, ...patch }) as typeof f);
            if (patch.category) setCategoryPicked(true);
            if ((patch.type ?? form.type) !== 'expense' || values.account) setPayments(null);
            else if (read && !editManaged) setPayments(read.map((p) => newPaymentRow(generateId(), p.account, p.amount)));
          }}
        />
        <div className="space-y-4 pb-4">
          {editManaged && (
            <div className="flex items-start gap-2.5 text-sm rounded-2xl border border-violet-200 dark:border-violet-800/50 bg-violet-50 dark:bg-violet-900/20 p-3.5">
              <HandCoins className="w-4 h-4 text-violet-600 dark:text-violet-400 mt-0.5 shrink-0" />
              <p className="font-medium text-violet-800 dark:text-violet-300">{t('transactions.managedRowHint')}</p>
            </div>
          )}
          <div className="flex p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-700">
            {(['expense', 'income', 'transfer'] as const).map((tp) => (
              <button key={tp} disabled={editManaged} onClick={() => handleTypeChange(tp)} className={`flex-1 py-2.5 text-sm font-bold rounded-xl transition-all duration-200 ${editManaged ? 'cursor-not-allowed' : ''} ${form.type === tp ? tp === 'expense' ? 'bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 shadow-sm' : tp === 'income' ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm' : 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm' : `text-slate-500 dark:text-slate-400 ${editManaged ? '' : 'hover:text-slate-700 dark:hover:text-slate-300'}`}`}>
                {t(`formFill.v.${tp}`)}
              </button>
            ))}
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1.5">{t('common.amountUsd')}</label>
            <div className="relative flex items-center">
              <span className="absolute left-4 text-2xl font-bold text-slate-400 dark:text-slate-500 pointer-events-none select-none">$</span>
              <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="w-full pl-10 pr-4 py-3.5 text-2xl font-extrabold text-slate-900 dark:text-slate-100 placeholder-slate-300 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label={t('common.date')} type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
            <Input label={t('common.description')} placeholder={t('transactions.phDescription')} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          </div>
          {!editTarget && form.type !== 'transfer' && (
            <PastHint
              description={form.description} type={form.type} transactions={transactions} categories={categories} accounts={accounts}
              free={[...(categoryPicked && form.category ? [] : ['category' as const]), ...(form.account || payments ? [] : ['account' as const]), ...(form.amount ? [] : ['amount' as const])]}
              onUse={(u) => { setForm((f) => ({ ...f, ...u })); setCategoryPicked(true); }}
            />
          )}
          <div>
            <Input
              label={t('transactions.tags')}
              placeholder={t('transactions.tagsPlaceholder')}
              value={form.tags}
              list="nf-tx-tags"
              autoComplete="off"
              onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))}
            />
            {/* Native suggestions from tags already in use (completes the whole
                field, so it's most useful for the first/only tag). */}
            <datalist id="nf-tx-tags">
              {tagTotals.map(([tag]) => <option key={tag} value={tag} />)}
            </datalist>
            <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500 mt-1">{t('transactions.tagsHint')}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {form.type !== 'transfer' && (
              <Select label={t('common.category')} value={form.category} options={orBlank(form.category, categories.map((c) => ({ value: c, label: c })), t('common.selectPlaceholder'))} onChange={(e) => { setForm((f) => ({ ...f, category: e.target.value })); setCategoryPicked(true); }} />
            )}
            {!payments && <Select label={form.type === 'transfer' ? t('transactions.fromAccount') : t('common.account')} value={form.account} disabled={editManaged} className="disabled:opacity-60 disabled:cursor-not-allowed"
              options={[{ value: '', label: t('common.nonePlaceholder') }, ...payFrom]}
              onChange={(e) => setForm((f) => ({ ...f, account: e.target.value }))} />}
          </div>
          {form.type === 'expense' && !editManaged && (
            <PaymentSplit
              rows={payments} total={parseFloat(form.amount) || 0} account={form.account} accounts={payFrom}
              onChange={(rows, account) => { setPayments(rows); if (account !== undefined) setForm((f) => ({ ...f, account })); }}
            />
          )}
          {form.type === 'transfer' && (
            <Select label={t('transactions.toAccount')} value={form.toAccount} disabled={editManaged} className="disabled:opacity-60 disabled:cursor-not-allowed"
              options={[{ value: '', label: t('common.nonePlaceholder') }, ...accounts.filter((a) => a.id !== form.account && a.type !== 'pool').map((a) => ({ value: a.id, label: a.type === 'credit' || a.type === 'loan' ? `${a.name} · Pay off (owed: ${formatCurrency(a.balance)})` : `${a.name} (${formatCurrency(a.balance)})` }))]}
              onChange={(e) => setForm((f) => ({ ...f, toAccount: e.target.value }))} />
          )}
          {form.type === 'transfer' && form.toAccount && (() => {
            const toAcc = accounts.find((a) => a.id === form.toAccount);
            const isDebt = toAcc?.type === 'credit' || toAcc?.type === 'loan';
            const amt = parseFloat(form.amount) || 0;
            if (!toAcc || !amt) return null;
            return (
              <div className="text-sm text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-1">
                {isDebt ? <><p className="text-blue-600 dark:text-blue-400 font-bold text-xs">{t('transactions.previewDebt')}</p><p className="font-medium text-xs">{t('transactions.previewOwed', { amount: formatCurrency(Math.max(0, toAcc.balance - amt)) })}</p></> : <><p className="text-blue-600 dark:text-blue-400 font-bold text-xs">{t('transactions.previewTransfer')}</p><p className="font-medium text-xs">{t('transactions.previewBalance', { account: toAcc.name, amount: formatCurrency(toAcc.balance + amt) })}</p></>}
              </div>
            );
          })()}
          {/* Split / Save-as-template actions (expenses only) */}
          <div className="flex items-center gap-4 flex-wrap">
            {!editTarget && !payments && (
              <button
                type="button"
                onClick={saveAsTemplate}
                className="flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
              >
                <Bookmark className="w-3.5 h-3.5" />
                {t('transactions.saveAsTemplate')}
              </button>
            )}
            {form.type === 'expense' && !editManaged && !payments && !editGroup && (
              <button
                type="button"
                onClick={() => editTarget ? openCatSplitExpense(editTarget) : openNewSplit()}
                className="flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
              >
                <SplitIcon className="w-3.5 h-3.5" />
                {t('transactions.splitByCategory')}
              </button>
            )}
          </div>
        </div>
        <div className="sticky bottom-0 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700/60 -mx-6 sm:-mx-8 px-6 sm:px-8 py-4">
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={closeModal}>{t('common.cancel')}</Button>
            <Button className="flex-1" onClick={handleSave} disabled={saving || !form.amount || !!paid?.issue || (form.type !== 'transfer' && !form.category)}>{saving ? t('common.saving') : editTarget ? t('transactions.saveChanges') : t('transactions.addTransaction')}</Button>
          </div>
        </div>
      </Modal>

      {/* ── Split-by-category Modal ──────────────────────────────────────── */}
      <Modal open={splitMode} onClose={closeSplit} title={splitReplace?.groupId ? t('transactions.editSplit') : t('transactions.splitByCategory')}>
        <FormFill
          kind="category_split" editing={!!splitReplace} accounts={accounts}
          values={{ ...splitShared, total: splitReplace ? String(splitReplace.total) : '' }}
          onFill={(patch, { lines }) => {
            setSplitShared((s) => ({ ...s, ...patch }));
            // Splitting one expense for the first time: its single full-amount line is only a starting point.
            if (lines.length) setSplitLines((rows) => mergeLines(rows, lines, !!splitReplace?.groupId, (category, amount) => ({ id: generateId(), category, amount })));
          }}
        />
        <div className="space-y-4 pb-4">
          <div className="flex items-start gap-2.5 text-sm rounded-2xl border border-indigo-200 dark:border-indigo-800/50 bg-indigo-50 dark:bg-indigo-900/20 p-3.5">
            <SplitIcon className="w-4 h-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
            <p className="font-medium text-indigo-800 dark:text-indigo-300">{t('transactions.splitHint')}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label={t('common.date')} type="date" value={splitShared.date} onChange={(e) => setSplitShared((s) => ({ ...s, date: e.target.value }))} />
            <Input label={t('common.description')} placeholder={t('transactions.phSplitDescription')} value={splitShared.description} onChange={(e) => setSplitShared((s) => ({ ...s, description: e.target.value }))} />
          </div>
          <Select
            label={t('common.account')}
            value={splitShared.account}
            options={[{ value: '', label: t('common.nonePlaceholder') }, ...accounts.filter((a) => a.type !== 'pool').map((a) => ({ value: a.id, label: a.type === 'credit' || a.type === 'loan' ? `${a.name} (owed: ${formatCurrency(a.balance)})` : `${a.name} (${formatCurrency(a.balance)})` }))]}
            onChange={(e) => setSplitShared((s) => ({ ...s, account: e.target.value }))}
          />
          <div className="space-y-2.5">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t('transactions.splitLines')}</label>
            {splitLines.map((line) => (
              <div key={line.id} className="flex gap-2 items-end">
                <div className="flex-1 min-w-0">
                  <Select
                    label={t('common.category')}
                    value={line.category}
                    options={orBlank(line.category, expenseCategories.map((c) => ({ value: c, label: c })), t('common.selectPlaceholder'))}
                    onChange={(e) => updateSplitLine(line.id, { category: e.target.value })}
                  />
                </div>
                <div className="w-28 shrink-0">
                  <Input label={t('common.amountUsd')} type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={line.amount} onChange={(e) => updateSplitLine(line.id, { amount: e.target.value })} />
                </div>
                <Button type="button" variant="secondary" className="shrink-0 px-2.5 mb-px h-[42px]" disabled={splitLines.length <= 2} onClick={() => removeSplitLine(line.id)} title={t('common.delete')}><Trash2 className="w-4 h-4" /></Button>
              </div>
            ))}
            <Button type="button" variant="secondary" className="w-full" onClick={addSplitLine}><Plus className="w-4 h-4" />{t('transactions.addSplitLine')}</Button>
          </div>
          <div className="flex items-center justify-between text-sm font-bold px-1">
            <span className="text-slate-500 dark:text-slate-400">{t('transactions.splitTotal')}</span>
            <span className="text-slate-900 dark:text-slate-100 tabular-nums">{formatCurrency(splitValidation.total)}</span>
          </div>
          {splitReplace?.total != null && Math.abs(splitValidation.remaining) > 0.005 && (
            <p className="text-xs font-bold text-rose-500 dark:text-rose-400 px-1 text-right">
              {splitValidation.remaining > 0
                ? t('transactions.splitUnderBy', { amount: formatCurrency(splitValidation.remaining) })
                : t('transactions.splitOverBy', { amount: formatCurrency(Math.abs(splitValidation.remaining)) })}
              {' '}({t('transactions.splitMustMatch', { total: formatCurrency(splitReplace.total) })})
            </p>
          )}
        </div>
        <div className="sticky bottom-0 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700/60 -mx-6 sm:-mx-8 px-6 sm:px-8 py-4">
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={closeSplit}>{t('common.cancel')}</Button>
            <Button className="flex-1" onClick={handleSaveSplit} disabled={savingSplit || !splitValidation.ok}>{savingSplit ? t('common.saving') : t('transactions.saveSplit')}</Button>
          </div>
        </div>
      </Modal>

      {/* ── Templates Modal ──────────────────────────────────────────────── */}
      <Modal open={showTemplates} onClose={() => setShowTemplates(false)} title={t('transactions.recurringTemplates')}>
        <div className="space-y-2 pb-4">
          {templates.length === 0 ? (
            <div className="text-center py-8 text-slate-500 dark:text-slate-400 font-medium text-sm">{t('transactions.noTemplates')}<br />Use &quot;{t('transactions.saveAsTemplate')}&quot; when adding a transaction.</div>
          ) : templates.map((tpl) => (
            <div key={tpl.id} className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-700/50 border border-slate-100 dark:border-slate-700/60 hover:border-slate-200 dark:hover:border-slate-700 transition-colors">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{tpl.description || tpl.category}</p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">{tpl.category} · {formatCurrency(tpl.amount)}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" className="h-8" onClick={() => applyTemplate(tpl)}>Use</Button>
                <Button variant="ghost" size="icon" aria-label={t('common.delete')} className="h-8 w-8 rounded-xl text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/30" onClick={() => deleteTemplate(tpl.id)}><X className="w-3.5 h-3.5" /></Button>
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* ── Loans / IOUs Modal ───────────────────────────────────────────── */}
      <Modal open={loansOpen} onClose={() => { setLoansOpen(false); setShowAddLoan(false); setEditingLoanId(null); setPaybackFor(null); }} title={t('loans.title')}>
        <div className="space-y-4 pb-4">
          {/* Add loan: button → inline form */}
          {!showAddLoan ? (
            <Button className="w-full" onClick={() => { setShowAddLoan(true); setEditingLoanId(null); setLoanForm(EMPTY_LOAN_FORM); setNewContactName(''); setLoanParticipants([emptyParticipant()]); }}>
              <Plus className="w-4 h-4" />{t('loans.addLoan')}
            </Button>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
              <FormFill
                key={editingLoanId ?? 'new'} kind="loan" editing={!!editingLoanId} accounts={accounts}
                values={{ direction: loanForm.direction, amount: loanForm.amount, date: loanForm.date, account: loanForm.account, category: loanForm.category, note: loanForm.note }}
                onFill={(patch, { people }) => {
                  const who = people.filter((p) => !p.remove);
                  // An existing loan is with one person.
                  const only = editingLoanId && who.length === 1 ? who[0] : null;
                  const contactId = only ? only.id || (only.name ? NEW_CONTACT : '') : '';
                  setLoanForm((f) => ({ ...f, ...patch, ...(contactId ? { contactId } : {}), ...(only?.amount && !patch.amount ? { amount: only.amount } : {}) }) as typeof f);
                  if (only && contactId === NEW_CONTACT) setNewContactName(only.name);
                  if (!editingLoanId) setLoanParticipants((rows) => mergePeople(rows, people, false, generateId));
                }}
              />
              {/* Direction toggle */}
              <div className="flex p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-700">
                {(['lent', 'borrowed'] as const).map((d) => (
                  <button key={d} onClick={() => setLoanForm((f) => ({ ...f, direction: d }))} className={`flex-1 py-2.5 text-sm font-bold rounded-xl transition-all duration-200 ${loanForm.direction === d ? d === 'lent' ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm' : 'bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}>
                    {d === 'lent' ? t('loans.iLent') : t('loans.iBorrowed')}
                  </button>
                ))}
              </div>
              {editingLoanId ? (
                /* Editing an existing loan stays single-contact. */
                <>
                  <Select
                    label={t('loans.contact')}
                    value={loanForm.contactId}
                    options={[
                      { value: '', label: t('bills.selectContact') },
                      ...contacts.map((c) => ({ value: c.id, label: c.name })),
                      { value: NEW_CONTACT, label: t('bills.addNewContact') },
                    ]}
                    onChange={(e) => setLoanForm((f) => ({ ...f, contactId: e.target.value }))}
                  />
                  {loanForm.contactId === NEW_CONTACT && (
                    <div className="flex gap-2 items-end">
                      <div className="flex-1"><Input label={t('bills.newContactName')} placeholder={t('bills.phContactName')} value={newContactName} onChange={(e) => setNewContactName(e.target.value)} /></div>
                      <Button type="button" variant="secondary" className="shrink-0" onClick={handleAddLoanContact} disabled={addingContact || !newContactName.trim()}><UserPlus className="w-4 h-4" />{t('bills.addContact')}</Button>
                    </div>
                  )}
                </>
              ) : (
                /* New loan: one or more people. Per-person amount + auto-divide
                   only appear once a second person is added. */
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2"><Users className="w-4 h-4" />{loanIsGroup ? t('loans.people') : t('loans.contact')}</span>
                    {loanIsGroup && loanHasTotal && <button type="button" onClick={loanSplitEqually} className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline">{t('bills.splitEqually')}</button>}
                  </div>
                  {loanParticipants.map((p) => (
                    <div key={p.key} className="space-y-2">
                      <div className="flex gap-2 items-end">
                        <div className="flex-1 min-w-0">
                          <Select
                            label={t('loans.contact')}
                            value={p.contactId}
                            options={[
                              { value: '', label: t('bills.selectContact') },
                              ...contacts.map((c) => ({ value: c.id, label: c.name })),
                              { value: NEW_CONTACT, label: t('bills.addNewContact') },
                            ]}
                            onChange={(e) => updateLoanParticipant(p.key, { contactId: e.target.value })}
                          />
                        </div>
                        {loanIsGroup && (
                          <div className="w-28 shrink-0">
                            <Input label={loanHasTotal && loanShareByKey.has(p.key) && p.amount.trim() === '' ? t('bills.shareAuto') : t('bills.theirShareShort')} type="number" min="0" step="0.01" placeholder={loanHasTotal && loanShareByKey.has(p.key) ? (loanShareByKey.get(p.key) ?? 0).toFixed(2) : '0.00'} value={p.amount} onChange={(e) => updateLoanParticipant(p.key, { amount: e.target.value })} />
                          </div>
                        )}
                        {loanIsGroup && (
                          <button type="button" onClick={() => removeLoanParticipantRow(p.key)} className="mb-1.5 p-2 text-slate-400 dark:text-slate-500 hover:text-rose-500 dark:hover:text-rose-400 rounded-lg transition-colors" title={t('common.delete')}>
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      {p.contactId === NEW_CONTACT && (
                        <div className="flex gap-2 items-end">
                          <div className="flex-1"><Input label={t('bills.newContactName')} placeholder={t('bills.phContactName')} value={p.newName} onChange={(e) => updateLoanParticipant(p.key, { newName: e.target.value })} /></div>
                          <Button type="button" variant="secondary" className="shrink-0" onClick={() => handleAddLoanParticipantContact(p)} disabled={addingContact || !p.newName.trim()}><UserPlus className="w-4 h-4" />{t('bills.addContact')}</Button>
                        </div>
                      )}
                    </div>
                  ))}
                  <button type="button" onClick={addLoanParticipantRow} className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-500 dark:text-slate-400 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
                    <Plus className="w-4 h-4" />{t('loans.addPerson')}
                  </button>
                  {loanIsGroup && <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500 px-1">{t('bills.splitSmartHint')}</p>}
                  {loanIsGroup && loanUnassigned > 0 && <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400 px-1">{t('loans.unassigned', { amount: formatCurrency(loanUnassigned) })}</p>}
                  {loanOver && <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 px-1">{t('bills.splitExpenseOverTotal')}</p>}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={loanIsGroup && !loanHasTotal && loanTotal > 0 ? t('bills.totalAmountAuto') : loanIsGroup && !editingLoanId ? t('bills.totalAmount') : t('common.amountUsd')}
                  type="number" min="0" step="0.01"
                  placeholder={loanIsGroup && !loanHasTotal && loanTotal > 0 ? loanTotal.toFixed(2) : '0.00'}
                  value={loanForm.amount}
                  onChange={(e) => setLoanForm((f) => ({ ...f, amount: e.target.value }))}
                />
                <Input label={t('common.date')} type="date" value={loanForm.date} onChange={(e) => setLoanForm((f) => ({ ...f, date: e.target.value }))} />
              </div>
              <Select
                label={loanForm.direction === 'lent' ? t('loans.fromAccount') : t('loans.toAccount')}
                value={loanForm.account}
                options={[{ value: '', label: t('loans.noAccount') }, ...accounts.filter((a) => a.type !== 'pool').map((a) => ({ value: a.id, label: `${a.name} (${formatCurrency(a.balance)})` }))]}
                onChange={(e) => setLoanForm((f) => ({ ...f, account: e.target.value }))}
              />
              <Select
                label={t('common.category')}
                value={loanForm.category}
                options={[{ value: '', label: t('common.none') }, ...expenseCategories.map((cat) => ({ value: cat, label: cat }))]}
                onChange={(e) => setLoanForm((f) => ({ ...f, category: e.target.value }))}
              />
              <Input label={t('loans.noteOptional')} placeholder={t('loans.notePlaceholder')} value={loanForm.note} onChange={(e) => setLoanForm((f) => ({ ...f, note: e.target.value }))} />
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">{loanForm.account ? t('loans.cashHelp') : t('loans.noteOnlyHelp')}</p>
              <div className="flex gap-3 pt-1">
                <Button variant="secondary" className="flex-1" onClick={() => { setShowAddLoan(false); setEditingLoanId(null); setLoanForm(EMPTY_LOAN_FORM); setLoanParticipants([emptyParticipant()]); }}>{t('common.cancel')}</Button>
                <Button className="flex-1" onClick={editingLoanId ? handleEditLoan : handleAddLoan} disabled={savingLoan || !loanCanSave || (!editingLoanId && hasUnadded(loanParticipants))}>{savingLoan ? t('common.saving') : editingLoanId ? t('loans.saveChanges') : loanIsGroup ? t('loans.addLoans') : t('loans.addLoan')}</Button>
              </div>
            </div>
          )}

          {/* Totals */}
          {openLoans.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-100 dark:border-emerald-800/50">
                <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">{t('loans.owedToYou')}</p>
                <p className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">{formatCurrency(owedToYou)}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-900/30 border border-rose-100 dark:border-rose-800/50">
                <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider">{t('loans.youOwe')}</p>
                <p className="text-lg font-extrabold text-rose-600 dark:text-rose-400 mt-0.5">{formatCurrency(youOwe)}</p>
              </div>
            </div>
          )}

          {/* Open loans */}
          {openLoans.length === 0 && !showAddLoan && (
            <p className="text-center text-sm text-slate-500 dark:text-slate-400 font-medium py-6">{t('loans.empty')}</p>
          )}
          {openLoanGroups.map((group) => group.isGroup ? renderOpenLoanGroup(group) : renderOpenLoanCard(group.loans[0]))}

          {/* Settled loans — collapsible History, last 10 events (mirrors Splits) */}
          {settledLoans.length > 0 && (
            <div className="pt-1">
              <button
                onClick={() => setShowLoanHistory((v) => !v)}
                className="w-full flex items-center justify-between px-1 py-2 text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
              >
                <span>{t('loans.settledHistory', { n: settledLoans.length })}</span>
                <ChevronDown className={`w-4 h-4 transition-transform ${showLoanHistory ? 'rotate-180' : ''}`} />
              </button>
              {showLoanHistory && (
                <div className="space-y-2 pt-1">
                  {settledLoanGroups.slice(0, 10).map((group) => group.isGroup ? renderSettledLoanGroup(group) : renderSettledLoanCard(group.loans[0]))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* ── Split Bills Modal ────────────────────────────────────────────── */}
      <Modal open={splitsOpen} onClose={() => { setSplitsOpen(false); setShowSplitExpense(false); setEditingGroupKey(null); setEditingGroupSplits([]); }} title={t('splits.title')}>
        <div className="space-y-4 pb-4">
          {/* Split an expense: button → inline form (modal-style inner view).
              Hidden while a group is being edited (its form renders in place below). */}
          {!editingGroupKey && (!showSplitExpense
            ? <Button className="w-full" onClick={openSplitExpense}><Plus className="w-4 h-4" />{t('bills.splitExpenseTitle')}</Button>
            : renderSplitExpenseForm())}

          {/* Total owed */}
          {totalOwedSplits > 0 && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-100 dark:border-emerald-800/50">
              <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">{t('bills.owedToYou')}</p>
              <p className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">{formatCurrency(totalOwedSplits)}</p>
            </div>
          )}

          {/* Pending — grouped by expense, expand a card to see each person */}
          {pendingSplits.length === 0 && !showSplitExpense && (
            <p className="text-center text-sm text-slate-500 dark:text-slate-400 font-medium py-6">{t('bills.sharedEmpty')}</p>
          )}
          {pendingSplitGroups.map((group) => {
            const expanded = expandedSplitGroups.has(group.key);
            const groupRemaining = group.splits.reduce((s, x) => s + splitRemaining(x), 0);
            const subtitle = group.splits.length === 1
              ? `${group.splits[0].contactName} · ${t('bills.owedSince', { date: formatDate(group.date, lang) })}`
              : t('bills.groupOwedSince', { n: group.splits.length, date: formatDate(group.date, lang) });
            // Editing this group: its card is replaced in place by the split form.
            if (editingGroupKey === group.key) {
              return <div key={group.key}>{renderSplitExpenseForm()}</div>;
            }
            return (
              <div key={group.key} className="rounded-2xl bg-white dark:bg-slate-800 border border-emerald-100 dark:border-emerald-800/40 overflow-hidden">
                <div className="flex items-center">
                  <button onClick={() => toggleSplitGroup(group.key)} className="flex-1 min-w-0 flex items-center justify-between px-4 py-3 text-left">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{group.billName}</p>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5 truncate">{subtitle}</p>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 ml-2 shrink-0">{formatCurrency(groupRemaining)}</span>
                  </button>
                  <button aria-label={t('common.edit')} title={t('common.edit')} onClick={() => openEditSplitGroup(group)} className="px-3 py-3 text-slate-300 dark:text-slate-600 hover:text-indigo-500 dark:hover:text-indigo-400 transition-colors shrink-0">
                    <Pencil className="w-4 h-4" />
                  </button>
                </div>
                <Collapsible open={expanded}>
                  <div className="divide-y divide-slate-100 dark:divide-slate-700/60 border-t border-slate-100 dark:border-slate-700/60">
                    {group.splits.map((split) => renderPendingSplitRow(split))}
                  </div>
                </Collapsible>
              </div>
            );
          })}

          {/* History (settled) — collapsible, last 10 events, same grouping */}
          {settledSplits.length > 0 && (
            <div className="pt-1">
              <button
                onClick={() => setShowSplitHistory((v) => !v)}
                className="w-full flex items-center justify-between px-1 py-2 text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
              >
                <span>{t('bills.sharedHistory', { n: settledSplits.length })}</span>
                <ChevronDown className={`w-4 h-4 transition-transform ${showSplitHistory ? 'rotate-180' : ''}`} />
              </button>
              <Collapsible open={showSplitHistory}>
                <div className="space-y-2 pt-1">
                  {settledSplitGroups.slice(0, 10).map((group) => {
                    const expanded = expandedSplitGroups.has(group.key);
                    const subtitle = group.splits.length === 1
                      ? `${group.splits[0].contactName} · ${t('bills.transferredOn', { date: formatDate(group.settledDate || group.date, lang) })}`
                      : t('bills.groupTransferredOn', { n: group.splits.length, date: formatDate(group.settledDate || group.date, lang) });
                    return (
                      <div key={group.key} className="rounded-2xl bg-slate-50 dark:bg-slate-700/40 border border-slate-100 dark:border-slate-700/60 overflow-hidden opacity-90">
                        <button onClick={() => toggleSplitGroup(group.key)} className="w-full flex items-center justify-between px-3.5 py-2.5 text-left">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-700 dark:text-slate-300 truncate">{group.billName}</p>
                              <p className="text-xs font-medium text-slate-400 dark:text-slate-500 mt-0.5 truncate">{subtitle}</p>
                            </div>
                          </div>
                          <span className="text-sm font-bold text-slate-400 dark:text-slate-500 line-through ml-2 shrink-0">{formatCurrency(group.total)}</span>
                        </button>
                        <Collapsible open={expanded}>
                          <div className="divide-y divide-slate-100 dark:divide-slate-700/60 border-t border-slate-100 dark:border-slate-700/60">
                            {group.splits.map((split) => (
                              <div key={split.id} className="flex items-center justify-between px-3.5 py-2">
                                <p className="text-sm font-semibold text-slate-600 dark:text-slate-400 truncate min-w-0">{split.contactName}</p>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-sm font-bold text-slate-400 dark:text-slate-500 line-through">{formatCurrency(split.amount)}</span>
                                  <span title={t('bills.transferred')} className="w-5 h-5 rounded-md bg-emerald-500 text-white flex items-center justify-center shrink-0">
                                    <Check className="w-3.5 h-3.5" />
                                  </span>
                                  <button aria-label={t('common.delete')} title={t('common.delete')} onClick={() => handleDeleteSplit(split)} className="p-1.5 text-slate-300 dark:text-slate-600 hover:text-rose-500 dark:hover:text-rose-400 rounded-lg transition-colors">
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </Collapsible>
                      </div>
                    );
                  })}
                </div>
              </Collapsible>
            </div>
          )}
        </div>
      </Modal>

      {/* ── Filter Sheet (mobile bottom sheet: fixed header + scroll body + sticky footer) ── */}
      <AnimatePresence>
        {filterSheetOpen && (
          <>
            <motion.div
              key="filter-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[200]"
              onClick={() => setFilterSheetOpen(false)}
            />
            <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center sm:p-4 pointer-events-none">
              <motion.div
                key="filter-sheet"
                initial={{ opacity: 0, y: 40, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 40, scale: 0.98 }}
                transition={{ type: 'spring', bounce: 0.18, duration: 0.32 }}
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label={t('transactions.filters')}
                className="pointer-events-auto w-full sm:max-w-md flex flex-col bg-[#F9FAFB] dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl max-h-[92vh] sm:max-h-[88vh] overflow-hidden"
              >
                {/* Header (fixed) */}
                <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-slate-700/80 bg-[#F9FAFB] dark:bg-slate-900">
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">{t('transactions.filters')}</h2>
                  <button onClick={() => setFilterSheetOpen(false)} aria-label={t('common.close')} className="h-9 w-9 rounded-full flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors duration-150 tap-highlight-none shrink-0">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Scrollable filter content */}
                <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 space-y-7">
                  {/* ── Section 1: TYPE (full-width segmented control) ── */}
                  <section>
                    <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2.5">{t('common.type')}</p>
                    <div className="flex p-1 rounded-2xl bg-slate-200/60 dark:bg-slate-800 gap-1">
                      {(['all', 'income', 'expense', 'transfer'] as const).map((f) => (
                        <button
                          key={f}
                          onClick={() => setDraftFilter(f)}
                          aria-pressed={draftFilter === f}
                          className={`flex-1 h-10 rounded-xl text-[13px] font-bold transition-all duration-200 ${draftFilter === f ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}
                        >
                          {filterLabels[f]}
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* ── Section 2: ACCOUNTS ── */}
                  {accounts.length > 0 && (
                    <section>
                      <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2.5">{t('transactions.accountsSection')}</p>
                      {/* Search bar */}
                      <div className="relative mb-4">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500 pointer-events-none" />
                        <input
                          value={cardFilterQuery}
                          onChange={(e) => setCardFilterQuery(e.target.value)}
                          placeholder={t('transactions.searchAccounts')}
                          className="w-full h-11 pl-10 pr-9 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-sm focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 transition-all duration-200"
                        />
                        {cardFilterQuery && (
                          <button onClick={() => setCardFilterQuery('')} aria-label={t('common.clear')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 tap-highlight-none">
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {/* Sub-heading A: Payment Methods */}
                      {paymentMethodAccounts.length > 0 && (
                        <div className="mb-4">
                          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-2">{t('transactions.paymentMethods')}</p>
                          <div className="flex gap-2 flex-wrap">
                            {paymentMethodAccounts.map((a) => (
                              <button
                                key={`pay-${a.id}`}
                                onClick={() => toggleDraftAccount(a.id)}
                                aria-pressed={draftAccountFilters.includes(a.id)}
                                className={`px-4 h-9 rounded-full text-[13px] font-semibold transition-all duration-200 whitespace-nowrap ${draftAccountFilters.includes(a.id) ? 'bg-indigo-600 text-white border border-indigo-600' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}`}
                              >
                                {a.name}{a.last4 ? ` ••${a.last4}` : ''}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Sub-heading B: Custom Accounts (collapsible via "+ View All") */}
                      {customLedgerAccounts.length > 0 && (
                        <div>
                          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-2">{t('transactions.customAccounts')}</p>
                          <div className="flex gap-2 flex-wrap">
                            {(showAllCustomAccounts || cardFilterQuery ? customLedgerAccounts : customLedgerAccounts.slice(0, CUSTOM_COLLAPSE)).map((a) => (
                              <button
                                key={`cust-${a.id}`}
                                onClick={() => toggleDraftAccount(a.id)}
                                aria-pressed={draftAccountFilters.includes(a.id)}
                                className={`px-4 h-9 rounded-full text-[13px] font-semibold transition-all duration-200 whitespace-nowrap ${draftAccountFilters.includes(a.id) ? 'bg-indigo-600 text-white border border-indigo-600' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}`}
                              >
                                {a.name}{a.last4 ? ` ••${a.last4}` : ''}
                              </button>
                            ))}
                            {!showAllCustomAccounts && !cardFilterQuery && customLedgerAccounts.length > CUSTOM_COLLAPSE && (
                              <button
                                onClick={() => setShowAllCustomAccounts(true)}
                                className="px-4 h-9 rounded-full text-[13px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-100 dark:border-indigo-800/50 transition-all duration-200 whitespace-nowrap"
                              >
                                + {t('transactions.viewAll')}
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {paymentMethodAccounts.length === 0 && customLedgerAccounts.length === 0 && (
                        <p className="text-sm font-medium text-slate-400 dark:text-slate-500 py-1.5">{t('transactions.noCardsMatch')}</p>
                      )}
                    </section>
                  )}

                  {/* ── Section 3: CATEGORIES (split into Expense / Income groups so the
                       two don't blur together; each group keeps its own heading even
                       when only one type is shown) ── */}
                  {showDraftCategories && (
                    <section className="space-y-5">
                      {showDraftExpenseCats && (
                        <div>
                          <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2.5">{t('transactions.expenseCategories')}</p>
                          <div className="flex gap-2 flex-wrap">
                            {[...expenseCategories, ...archivedExpenseCategories].map((c) => {
                              const archived = archivedExpenseCategories.includes(c);
                              const selected = draftCategoryFilters.includes(c);
                              return (
                                <button
                                  key={`exp-${c}`}
                                  onClick={() => toggleDraftCategory(c)}
                                  aria-pressed={selected}
                                  title={archived ? t('categories.archivedHint') : undefined}
                                  className={`px-4 h-9 rounded-full text-[13px] font-semibold transition-all duration-200 whitespace-nowrap inline-flex items-center gap-1 ${selected ? 'bg-slate-700 text-white border border-slate-700' : archived ? 'bg-transparent text-slate-400 dark:text-slate-500 border border-dashed border-slate-300 dark:border-slate-600' : 'bg-transparent text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600'}`}
                                >
                                  {archived && <Archive className="w-3 h-3" />}{c}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {showDraftIncomeCats && (
                        <div>
                          <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2.5">{t('transactions.incomeCategories')}</p>
                          <div className="flex gap-2 flex-wrap">
                            {[...incomeCategories, ...archivedIncomeCategories].map((c) => {
                              const archived = archivedIncomeCategories.includes(c);
                              const selected = draftCategoryFilters.includes(c);
                              return (
                                <button
                                  key={`inc-${c}`}
                                  onClick={() => toggleDraftCategory(c)}
                                  aria-pressed={selected}
                                  title={archived ? t('categories.archivedHint') : undefined}
                                  className={`px-4 h-9 rounded-full text-[13px] font-semibold transition-all duration-200 whitespace-nowrap inline-flex items-center gap-1 ${selected ? 'bg-slate-700 text-white border border-slate-700' : archived ? 'bg-transparent text-slate-400 dark:text-slate-500 border border-dashed border-slate-300 dark:border-slate-600' : 'bg-transparent text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600'}`}
                                >
                                  {archived && <Archive className="w-3 h-3" />}{c}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  {/* ── TAGS (one at a time, with each tag's total spend) ── */}
                  {tagTotals.length > 0 && (
                    <section>
                      <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2.5">{t('transactions.tagsSection')}</p>
                      <div className="flex gap-2 flex-wrap">
                        {tagTotals.map(([tag, spent]) => (
                          <button
                            key={`tag-${tag}`}
                            onClick={() => setDraftTag((cur) => (cur === tag ? '' : tag))}
                            aria-pressed={draftTag === tag}
                            title={t('transactions.tagSpent', { amount: formatCurrency(spent) })}
                            className={`px-4 h-9 rounded-full text-[13px] font-semibold transition-all duration-200 whitespace-nowrap inline-flex items-center gap-1.5 ${draftTag === tag ? 'bg-indigo-600 text-white border border-indigo-600' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}`}
                          >
                            #{tag}
                            <span className={`text-[11px] font-bold ${draftTag === tag ? 'text-indigo-100' : 'text-slate-400 dark:text-slate-500'}`}>{formatCompact(spent)}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* ── Section 4: DATE RANGE + AMOUNT ── */}
                  <section className="space-y-5">
                    <div>
                      <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2.5">{t('transactions.dateRange')}</p>
                      <div className="grid grid-cols-2 gap-3">
                        {(['from', 'to'] as const).map((k) => (
                          <label key={k} className="block min-w-0">
                            <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">{k === 'from' ? t('transactions.dateFrom') : t('transactions.dateTo')}</span>
                            <input
                              type="date"
                              value={draftRange[k]}
                              min={k === 'to' ? draftRange.from || undefined : undefined}
                              max={k === 'from' ? draftRange.to || undefined : undefined}
                              onChange={(e) => setDraftRange((r) => ({ ...r, [k]: e.target.value }))}
                              className={RANGE_INPUT}
                            />
                          </label>
                        ))}
                      </div>
                      <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500 mt-1.5">{t('transactions.dateRangeHint')}</p>
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2.5">{t('transactions.amountRange')}</p>
                      <div className="grid grid-cols-2 gap-3">
                        {(['min', 'max'] as const).map((k) => (
                          <label key={k} className="block min-w-0">
                            <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">{k === 'min' ? t('transactions.amountMin') : t('transactions.amountMax')}</span>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.01"
                              placeholder="$"
                              value={draftRange[k]}
                              onChange={(e) => setDraftRange((r) => ({ ...r, [k]: e.target.value }))}
                              className={RANGE_INPUT}
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  </section>
                </div>

                {/* Fixed action footer */}
                <div
                  className="shrink-0 flex items-center gap-3 px-5 pt-4 border-t border-slate-200/80 dark:border-slate-700/80 bg-[#F9FAFB] dark:bg-slate-900"
                  style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 1rem)' }}
                >
                  <button
                    onClick={clearAllDraft}
                    disabled={draftFilterCount === 0}
                    className="shrink-0 px-2 py-2 text-sm font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed tap-highlight-none transition-colors"
                  >
                    {t('transactions.clearAll')}
                  </button>
                  <Button onClick={applyFilters} className="flex-1">
                    {draftFilterCount > 0 ? `${t('transactions.applyFilters')} (${draftFilterCount})` : t('transactions.applyFilters')}
                  </Button>
                </div>
              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Swipeable transaction row ──────────────────────────────────────────────────

type SwipeRowProps = {
  tx: Transaction;
  accountName: (id: string) => string;
  onEdit: (tx: Transaction) => void;
  onDelete: (id: string) => void;
  /** Loan/split-owned row: delete is managed from Loans/Splits, so it's locked here. */
  managed?: boolean;
  /** Only one part of a payment with several accounts is on screen: all of its parts. */
  partOf?: Transaction[];
  /** When set, shows a "split into categories" button (eligible expenses only). */
  onSplit?: (tx: Transaction) => void;
};

function SwipeableRow({ tx, accountName, onEdit, onDelete, managed, partOf, onSplit }: SwipeRowProps) {
  const { t, lang } = useTranslation();
  return (
    <SwipeToDelete onDelete={() => onDelete(tx.id)} disabled={managed}>
      <div className="flex items-center gap-3 px-4 py-3 bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700/60 rounded-3xl select-none">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <CategoryIconBadge category={tx.category} type={tx.type} className="w-11 h-11 rounded-2xl shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 wrap-anywhere">{tx.description || tx.category}</p>
            <div className="flex items-center gap-1 mt-0.5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate min-w-0">
                {tx.category}{tx.account ? ` · ${accountName(tx.account)}` : ''}{tx.type === 'transfer' && tx.toAccount ? ` → ${accountName(tx.toAccount)}` : ''}
              </p>
            </div>
            {partOf && <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">{t('payment.partOf', { total: formatCurrency(roundCents(partOf.reduce((s, x) => s + x.amount, 0))) })} · {t('payment.paidWith', { n: paymentsOf(partOf).length })}</p>}
            {tx.tags && tx.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1 min-w-0">
                {tx.tags.map((tag) => (
                  <span key={tag} className="text-[11px] leading-4 font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 inline-block max-w-full wrap-anywhere">#{tag}</span>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-end sm:items-center gap-x-1.5 shrink-0">
          <span className={`text-sm font-extrabold whitespace-nowrap ${tx.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : tx.type === 'transfer' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-900 dark:text-slate-100'}`}>
            {tx.type === 'income' ? '+' : tx.type === 'transfer' ? '' : '-'}{formatCurrency(tx.amount)}
          </span>
          <div className="flex items-center -mr-2 -mb-1.5 sm:m-0">
          {onSplit && (
            <Button variant="ghost" size="icon" aria-label={t('transactions.splitIntoCategories')} title={t('transactions.splitIntoCategories')} className="text-slate-400 dark:text-slate-500 h-9 w-9 rounded-xl hover:text-indigo-600 dark:hover:text-indigo-400" onClick={(e) => { e.stopPropagation(); onSplit(tx); }}>
              <SplitIcon className="w-3.5 h-3.5" />
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label={t('common.edit')} className="text-slate-400 dark:text-slate-500 h-9 w-9 rounded-xl" onClick={(e) => { e.stopPropagation(); onEdit(tx); }}>
            <Pencil className="w-3.5 h-3.5" />
          </Button>
          </div>
        </div>
      </div>
    </SwipeToDelete>
  );
}

// One collapsed ledger entry for a category split, or for a purchase paid with several
// accounts: shows the merchant + combined total with a count badge; expands to list
// each category (or account). Edit re-opens the
// split editor; swipe (or the implicit group delete) removes every row at once.
function SplitGroupRow({ group, managed, accountName, expanded, onToggle, onEdit, onDelete }: {
  group: SplitGroupView;
  /** The user's own share of a split with people: changed there. */
  managed: boolean;
  accountName: (id: string) => string;
  expanded: boolean;
  onToggle: () => void;
  /** Left out when the entry can't be changed here. */
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const { t, lang } = useTranslation();
  const first = group.transactions[0];
  const n = group.transactions.length;
  const paid = paidWithSeveral(group.transactions) ? paymentsOf(group.transactions) : null;
  const own = group.transactions.find((x) => x.type === 'expense') ?? first;
  return (
    <SwipeToDelete onDelete={() => onDelete?.()} disabled={!onDelete}>
      <div className="bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700/60 rounded-3xl select-none overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3">
          <button type="button" onClick={onToggle} className="flex items-center gap-3 flex-1 min-w-0 text-left tap-highlight-none">
            <span className="grid place-items-center w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-100 dark:border-indigo-800/50 text-indigo-600 dark:text-indigo-400 shrink-0">
              {paid ? <Wallet className="w-5 h-5" /> : <SplitIcon className="w-5 h-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 wrap-anywhere">{first.description || (paid ? own.category : `${n} categories`)}</p>
              <div className="flex items-center gap-1 mt-0.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate min-w-0">
                  {paid
                    ? <>{own.category} · <span className="text-indigo-600 dark:text-indigo-400 font-bold">{t('payment.paidWith', { n: paid.length })}</span></>
                    : <><span className="text-indigo-600 dark:text-indigo-400 font-bold">{n}-way split</span>{first.account ? ` · ${accountName(first.account)}` : ''}</>}
                </p>
                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
              </div>
              {!!first.tags?.length && (
                <div className="flex flex-wrap gap-1 mt-1 min-w-0">
                  {first.tags.map((tag) => (
                    <span key={tag} className="text-[11px] leading-4 font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 inline-block max-w-full wrap-anywhere">#{tag}</span>
                  ))}
                </div>
              )}
            </div>
          </button>
          <div className="flex flex-col sm:flex-row items-end sm:items-center gap-x-1.5 shrink-0">
            <span className="text-sm font-extrabold whitespace-nowrap text-slate-900 dark:text-slate-100">-{formatCurrency(group.total)}</span>
            {onEdit && <Button variant="ghost" size="icon" aria-label={t('common.edit')} className="text-slate-400 dark:text-slate-500 h-9 w-9 rounded-xl" onClick={(e) => { e.stopPropagation(); onEdit(); }}>
              <Pencil className="w-3.5 h-3.5" />
            </Button>}
          </div>
        </div>
        {expanded && (
          <div className="px-4 pb-3 -mt-1 space-y-1.5">
            {paid?.map((p) => (
              <div key={p.account} className="flex items-center justify-between gap-3 pl-14 pr-1">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate">{p.account ? accountName(p.account) : '—'}</span>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">-{formatCurrency(p.amount)}</span>
              </div>
            ))}
            {isTabGroup(group.splitGroupId) && <p className="pl-14 pr-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">{t('payment.tabLocked')}</p>}
            {managed && <p className="pl-14 pr-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">{t('payment.splitLocked')}</p>}
            {!paid && group.transactions.map((g) => (
              <div key={g.id} className="flex items-center justify-between gap-3 pl-14 pr-1">
                <div className="flex items-center gap-2 min-w-0">
                  <CategoryIconBadge category={g.category} type="expense" className="w-7 h-7 rounded-lg" />
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate">{g.category}</span>
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">{formatCurrency(g.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </SwipeToDelete>
  );
}
