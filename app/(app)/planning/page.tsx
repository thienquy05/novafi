'use client';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Plus, Trash2, Target, PiggyBank, Pencil, TrendingUp, TrendingDown, Zap, GripVertical, ChevronDown, ChevronLeft, ChevronRight, Scale, Wand2 } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { NovaTip } from '@/components/NovaTip';
import { LoadError } from '@/components/ui/LoadError';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FitText } from '@/components/ui/FitText';
import { ExpandableCard } from '@/components/ui/ExpandableCard';
import { Collapsible } from '@/components/ui/Collapsible';
import { Button } from '@/components/ui/Button';
import { HelpHint } from '@/components/ui/HelpHint';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { FormFill, orBlank } from '@/components/FormFill';
import { Suggestions } from '@/components/Suggestions';
import { useSuggestionDismissals } from '@/hooks/useSuggestionDismissals';
import { MAX_SUGGESTIONS, findTightBudgets } from '@/lib/suggestions';
import { SwipeToDelete } from '@/components/ui/SwipeToDelete';
import { PlanningSkeleton } from '@/components/ui/Skeleton';
import { formatCurrency, formatDate, generateId, zonedNow, dateLocale, today as localToday } from '@/lib/utils';
import {
  calcRolloverDeficit, calcEffectiveSpent, isSpendableAccount,
  suggestBudgetReallocations, denormalizeMonthlyBudget, calcPredictionReadiness, type BudgetReallocation,
  buildBucketSnapshot, buildBucketBudgetPlan, type BucketSnapshot, type BucketAllocation,
} from '@/lib/calculations';
import type { Budget, Goal, Transaction, Account, PaycheckEntry, TaxSettings } from '@/types';
import { useCategories } from '@/hooks/useCategories';
import { Reorder, useDragControls } from 'framer-motion';
import { useToast } from '@/lib/toast';
import { PullToRefresh } from '@/components/PullToRefresh';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { useTranslation } from '@/lib/i18n/context';
import { peekCache, ensureResources } from '@/lib/client/store';

const PERIODS: Budget['period'][] = ['monthly', 'weekly', 'yearly'];

function monthlyAmount(b: Budget): number {
  if (b.period === 'monthly') return b.amount;
  if (b.period === 'weekly') return b.amount * 4.33;
  return b.amount / 12;
}

const GOAL_ICONS = ['🎯', '🏠', '🚗', '✈️', '💍', '📱', '🎓', '💻', '🏋️', '🌴', '🐾', '💰', '🆘', '🏦'];

const EMPTY_BUDGET_FORM = {
  category: 'Food',
  amount: '',
  period: 'monthly' as Budget['period'],
};

const EMPTY_GOAL_FORM = {
  name: '',
  targetAmount: '',
  currentAmount: '',
  deadline: '',
  icon: '🎯',
  linkedAccountId: '',
};

export default function PlanningPage() {
  const { t, lang } = useTranslation();
  const [budgets, setBudgets] = useState<Budget[]>(() => peekCache(['budgets'])?.budgets ?? []);
  const [goals, setGoals] = useState<Goal[]>(() => peekCache(['goals'])?.goals ?? []);
  const [transactions, setTransactions] = useState<Transaction[]>(() => peekCache(['transactions'])?.transactions ?? []);
  const [accounts, setAccounts] = useState<Account[]>(() => peekCache(['accounts'])?.accounts ?? []);
  const [rolloverEnabled, setRolloverEnabled] = useState(() => peekCache(['settings'])?.settings?.budgetRollover === true);
  const [paychecks, setPaychecks] = useState<PaycheckEntry[]>(() => peekCache(['paychecks'])?.paychecks ?? []);
  const [settings, setSettings] = useState<TaxSettings | null>(() => peekCache(['settings'])?.settings ?? null);
  const [planOpen, setPlanOpen] = useState(false);
  const [planRows, setPlanRows] = useState<BucketAllocation[]>([]);
  const [planChecked, setPlanChecked] = useState<Record<string, boolean>>({});

  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [editBudget, setEditBudget] = useState<Budget | null>(null);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editGoal, setEditGoal] = useState<Goal | null>(null);

  const [budgetForm, setBudgetForm] = useState(EMPTY_BUDGET_FORM);
  // Opened for one category ("Set limit"), so the category is already the user's choice.
  const [budgetPicked, setBudgetPicked] = useState(false);
  const [goalForm, setGoalForm] = useState(EMPTY_GOAL_FORM);
  const [loading, setLoading] = useState(() => peekCache(['budgets', 'goals', 'transactions', 'accounts', 'settings', 'paychecks']) === null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const toast = useToast();
  const { expenseCategories } = useCategories();

  const load = useCallback(async (force = false) => {
    setError(false);
    try {
      // One /api/batch round trip; served from the client cache when fresh.
      const { budgets, goals, transactions, accounts, settings, paychecks } =
        await ensureResources(['budgets', 'goals', 'transactions', 'accounts', 'settings', 'paychecks'], { force });
      setBudgets(budgets); setGoals(goals); setTransactions(transactions); setAccounts(accounts);
      setPaychecks(paychecks); setSettings(settings);
      setRolloverEnabled(settings?.budgetRollover === true);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useAutoRefresh(() => load(true));

  // TZ-aware "today" (nf_tz cookie) so "this month" matches the dashboard.
  const today = zonedNow();
  const currentMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const todayDaysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const todayDaysLeft = todayDaysInMonth - today.getDate();
  // Month navigation for the budget section: 0 = this month, -1 = last month, …
  // A past month is evaluated as of its last day — final totals, no pace guess.
  const [monthOffset, setMonthOffset] = useState(0);
  const now = monthOffset === 0 ? today : new Date(today.getFullYear(), today.getMonth() + monthOffset + 1, 0);
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysElapsed = now.getDate();
  const daysLeft = daysInMonth - daysElapsed;
  const viewMonthLabel = new Intl.DateTimeFormat(dateLocale(lang), { month: 'long', year: 'numeric' }).format(now);

  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonthKey = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

  const monthExpenses = useMemo(
    () => transactions.filter((tx) => tx.date.startsWith(thisMonth) && tx.type === 'expense'),
    [transactions, thisMonth]
  );
  const prevMonthExpenses = useMemo(
    () => transactions.filter((tx) => tx.date.startsWith(prevMonthKey) && tx.type === 'expense'),
    [transactions, prevMonthKey]
  );

  const categorySpendMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tx of monthExpenses) map[tx.category] = (map[tx.category] ?? 0) + tx.amount;
    return map;
  }, [monthExpenses]);

  const prevCategorySpendMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tx of prevMonthExpenses) map[tx.category] = (map[tx.category] ?? 0) + tx.amount;
    return map;
  }, [prevMonthExpenses]);

  // 3-month rolling average: average spend per category across the 3 months prior to current
  const rolling3MonthAvgMap = useMemo(() => {
    const keys = [0, 1, 2].map((offset) => {
      const d = new Date(now.getFullYear(), now.getMonth() - 1 - offset, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
    const monthMaps: Record<string, number>[] = keys.map((key) => {
      const map: Record<string, number> = {};
      for (const tx of transactions) {
        if (tx.type === 'expense' && tx.date.startsWith(key)) {
          map[tx.category] = (map[tx.category] ?? 0) + tx.amount;
        }
      }
      return map;
    });
    const allCats = new Set(monthMaps.flatMap((m) => Object.keys(m)));
    const avg: Record<string, number> = {};
    for (const cat of allCats) {
      const values = monthMaps.map((m) => m[cat] ?? 0);
      avg[cat] = values.reduce((s, v) => s + v, 0) / 3;
    }
    return avg;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, thisMonth]);

  // Total spend this month for category %
  const totalMonthSpend = useMemo(
    () => monthExpenses.reduce((s, tx) => s + tx.amount, 0),
    [monthExpenses]
  );

  // ─── 50/30/20 ─────────────────────────────────────────────────────────────
  const bucketSnapshot = useMemo<BucketSnapshot | null>(() => {
    if (!settings) return null;
    return buildBucketSnapshot({ transactions, accounts, goals, paychecks, monthKey: thisMonth, settings });
  }, [settings, transactions, accounts, goals, paychecks, thisMonth]);

  // Turn the rule into concrete rows, then let the user vet them before anything
  // is written — the generator can touch every budget at once.
  function openRulePlan() {
    if (!settings || !bucketSnapshot?.hasIncome) return;
    const { allocations } = buildBucketBudgetPlan({
      budgets, transactions, accounts, goals, paychecks, settings,
      categories: expenseCategories, monthKey: currentMonthKey, today: zonedNow(),
    });
    setPlanRows(allocations);
    // A category with no recent spending is allocated $0, and a $0 budget reads as
    // instantly over-budget — so those start unchecked rather than silently applied.
    setPlanChecked(Object.fromEntries(allocations.map((a) => [a.category, a.suggestedMonthly > 0])));
    setPlanOpen(true);
  }

  async function applyRulePlan() {
    const picked = planRows.filter((a) => planChecked[a.category]);
    if (picked.length === 0) return;
    setSaving(true);

    const next: Budget[] = picked.map((a) => ({
      id: a.budgetId ?? generateId(),
      category: a.category,
      amount: a.suggestedAmount,
      period: a.period,
      position: budgets.find((b) => b.id === a.budgetId)?.position,
    }));

    // Optimistic: replace matching rows, append the new ones.
    setBudgets((prev) => {
      const byId = new Map(next.map((b) => [b.id, b]));
      const merged = prev.map((b) => byId.get(b.id) ?? b);
      const seen = new Set(merged.map((b) => b.id));
      return [...merged, ...next.filter((b) => !seen.has(b.id))];
    });
    setPlanOpen(false);
    setSaving(false);

    try {
      const res = await fetch('/api/budgets/bulk', {
        method: 'POST',
        body: JSON.stringify({ budgets: next }),
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) throw new Error();
      toast(t('planning.toastRuleApplied', { count: String(next.length) }), 'success');
      await load(true);
    } catch {
      toast(t('planning.toastRuleFailed'), 'error');
      await load(true);
    }
  }

  function spentForCategory(cat: string): number { return categorySpendMap[cat] ?? 0; }
  function prevSpentForCategory(cat: string): number { return prevCategorySpendMap[cat] ?? 0; }
  function rolling3AvgForCategory(cat: string): number { return rolling3MonthAvgMap[cat] ?? 0; }

  // ─── Budget CRUD ──────────────────────────────────────────────────────────
  function openAddBudget() {
    setEditBudget(null);
    setBudgetForm(EMPTY_BUDGET_FORM);
    setBudgetPicked(false);
    setBudgetModalOpen(true);
  }

  function openEditBudgetFn(budget: Budget) {
    setEditBudget(budget);
    setBudgetForm({ category: budget.category, amount: String(budget.amount), period: budget.period });
    setBudgetModalOpen(true);
  }

  async function saveBudget() {
    if (!budgetForm.amount) return;
    setSaving(true);
    const sameCategory = budgets.find((b) => b.category === budgetForm.category && b.id !== editBudget?.id);
    const base = editBudget ?? sameCategory;
    const budget: Budget = {
      id: base?.id ?? generateId(),
      category: budgetForm.category,
      amount: parseFloat(budgetForm.amount),
      period: budgetForm.period,
      position: base?.position,
    };
    // Optimistic
    const isExisting = budgets.some((b) => b.id === budget.id);
    setBudgets((prev) => isExisting ? prev.map((b) => b.id === budget.id ? budget : b) : [...prev, budget]);
    setBudgetModalOpen(false);
    setBudgetForm(EMPTY_BUDGET_FORM);
    setEditBudget(null);
    setSaving(false);
    try {
      const res = await fetch('/api/budgets', { method: 'POST', body: JSON.stringify(budget), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      toast(editBudget ? t('planning.toastBudgetUpdated') : t('planning.toastBudgetSaved'), 'success');
    } catch {
      toast(t('planning.toastBudgetFailed'), 'error');
      await load();
    }
  }

  async function deleteBudget(id: string) {
    if (!confirm(t('planning.confirmDeleteBudget'))) return;
    const prev = budgets;
    setBudgets((b) => b.filter((x) => x.id !== id));
    try {
      await fetch('/api/budgets', { method: 'DELETE', body: JSON.stringify({ id }), headers: { 'Content-Type': 'application/json' } });
      toast(t('planning.toastBudgetRemoved'), 'success');
    } catch {
      setBudgets(prev);
      toast(t('planning.toastBudgetDeleteFailed'), 'error');
    }
  }

  // ─── Goal CRUD ────────────────────────────────────────────────────────────
  function openAddGoal() {
    setEditGoal(null);
    setGoalForm(EMPTY_GOAL_FORM);
    setGoalModalOpen(true);
  }

  function openEditGoal(goal: Goal) {
    setEditGoal(goal);
    setGoalForm({
      name: goal.name,
      targetAmount: String(goal.targetAmount),
      currentAmount: String(goal.currentAmount),
      deadline: goal.deadline,
      icon: goal.icon,
      linkedAccountId: goal.linkedAccountId ?? '',
    });
    setGoalModalOpen(true);
  }

  async function saveGoal() {
    if (!goalForm.name || !goalForm.targetAmount) return;
    setSaving(true);
    const goal: Goal = {
      id: editGoal?.id ?? generateId(),
      name: goalForm.name,
      targetAmount: parseFloat(goalForm.targetAmount),
      currentAmount: parseFloat(goalForm.currentAmount) || 0,
      deadline: goalForm.deadline,
      icon: goalForm.icon,
      linkedAccountId: goalForm.linkedAccountId || undefined,
    };
    // Optimistic
    setGoals((prev) => editGoal ? prev.map((g) => g.id === goal.id ? goal : g) : [...prev, goal]);
    setGoalModalOpen(false);
    setGoalForm(EMPTY_GOAL_FORM);
    setEditGoal(null);
    setSaving(false);
    try {
      const res = await fetch('/api/goals', { method: 'POST', body: JSON.stringify(goal), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      toast(editGoal ? t('planning.toastGoalUpdated') : t('planning.toastGoalAdded'), 'success');
    } catch {
      toast(t('planning.toastGoalFailed'), 'error');
      await load();
    }
  }

  // ─── Add money to a goal ──────────────────────────────────────────────────
  // Linked goal: a real transfer into the linked account (balances + net worth
  // update everywhere). Manual goal: bump its saved amount.
  const [contribFor, setContribFor] = useState<Goal | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [contribFrom, setContribFrom] = useState('');
  const contribSources = accounts.filter((a) => isSpendableAccount(a) && a.id !== contribFor?.linkedAccountId);
  function openContribute(goal: Goal) {
    setContribFor(goal);
    setContribAmount('');
    setContribFrom(contribSources.find((a) => a.type === 'checking')?.id ?? contribSources[0]?.id ?? '');
  }
  async function submitContribute() {
    const goal = contribFor;
    const amount = parseFloat(contribAmount);
    if (!goal || !(amount > 0)) return;
    const linked = goal.linkedAccountId;
    if (linked && !contribFrom) return;
    setSaving(true);
    try {
      const res = linked
        ? await fetch('/api/transactions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: generateId(), date: localToday(), description: goal.name, amount, type: 'transfer',
              category: 'Transfer', account: contribFrom, toAccount: linked, createdAt: new Date().toISOString(),
            } satisfies Transaction),
          })
        : await fetch('/api/goals', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...goal, currentAmount: Math.round((goal.currentAmount + amount) * 100) / 100 } satisfies Goal),
          });
      if (!res.ok) throw new Error();
      setContribFor(null);
      toast(t('planning.toastAddedMoney', { amount: formatCurrency(amount), name: goal.name }), 'success');
      await load(true);
    } catch {
      toast(t('planning.toastAddMoneyFailed'), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function deleteGoal(id: string) {
    if (!confirm(t('planning.confirmDeleteGoal'))) return;
    const prev = goals;
    setGoals((g) => g.filter((x) => x.id !== id));
    try {
      await fetch('/api/goals', { method: 'DELETE', body: JSON.stringify({ id }), headers: { 'Content-Type': 'application/json' } });
      toast(t('planning.toastGoalRemoved'), 'success');
    } catch {
      setGoals(prev);
      toast(t('planning.toastGoalDeleteFailed'), 'error');
    }
  }

  // ─── Reorder ──────────────────────────────────────────────────────────────
  const budgetReorderTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const goalReorderTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleBudgetReorder(newOrder: Budget[]) {
    setBudgets(newOrder);
    if (budgetReorderTimer.current) clearTimeout(budgetReorderTimer.current);
    budgetReorderTimer.current = setTimeout(() => {
      fetch('/api/budgets', {
        method: 'PATCH',
        body: JSON.stringify(newOrder.map((b, i) => ({ id: b.id, position: i }))),
        headers: { 'Content-Type': 'application/json' },
      }).catch(() => toast(t('planning.toastOrderFailed'), 'error'));
    }, 600);
  }

  function handleGoalReorder(newOrder: Goal[]) {
    setGoals(newOrder);
    if (goalReorderTimer.current) clearTimeout(goalReorderTimer.current);
    goalReorderTimer.current = setTimeout(() => {
      fetch('/api/goals', {
        method: 'PATCH',
        body: JSON.stringify(newOrder.map((g, i) => ({ id: g.id, position: i }))),
        headers: { 'Content-Type': 'application/json' },
      }).catch(() => toast(t('planning.toastOrderFailed'), 'error'));
    }, 600);
  }

  // ─── Rollover helper ─────────────────────────────────────────────────────
  // When the Budget Rollover setting is on, the cap stays FIXED and only last
  // month's OVERSPEND carries into this month's usage (returns ≥ 0). An
  // underspend carries nothing — a new month starts at 0 used.
  function rolledOverDeficit(budget: Budget): number {
    if (!rolloverEnabled) return 0;
    return calcRolloverDeficit(monthlyAmount(budget), prevSpentForCategory(budget.category));
  }

  // ─── Derived stats ───────────────────────────────────────────────────────
  const totalBudgeted = budgets.reduce((s, b) => s + monthlyAmount(b), 0);
  // "Spent" = effective usage across budgeted categories: this month's real spend
  // PLUS each category's rolled-over deficit (last month's overspend carried in).
  // This matches the per-category cards below (each shows `usage`) and the
  // over-budget count, so the summary total equals the sum of the bars.
  const totalSpent = budgets.reduce(
    (s, b) => s + calcEffectiveSpent(spentForCategory(b.category), rolledOverDeficit(b)),
    0,
  );
  const overBudgetCount = budgets.filter(
    (b) => calcEffectiveSpent(spentForCategory(b.category), rolledOverDeficit(b)) > monthlyAmount(b)
  ).length;

  // Total effective usage = this month's real spend + every category's rolled-over
  // deficit. Used as the denominator for each category's "% of spend" share so the
  // chip is measured against the same effective usage its amount/bar already show —
  // otherwise the share ignored rollover while the amount beside it included it.
  const totalRolledOver = budgets.reduce((s, b) => s + rolledOverDeficit(b), 0);
  const totalUsage = totalMonthSpend + totalRolledOver;

  const totalGoalTarget = goals.reduce((s, g) => s + g.targetAmount, 0);
  const totalGoalSaved = goals.reduce((s, g) => {
    const linked = g.linkedAccountId ? accounts.find((a) => a.id === g.linkedAccountId) : null;
    return s + (linked ? linked.balance : g.currentAmount);
  }, 0);

  const savingsAccounts = accounts.filter((a) => a.type === 'savings');
  const budgetedCategories = useMemo(() => new Set(budgets.map((b) => b.category)), [budgets]);
  // Budget reallocation is a 3-month-average suggestion, so it stays hidden until
  // there's enough history to be meaningful (same gate as the dashboard forecasts).
  const predictionReady = useMemo(() => calcPredictionReadiness(transactions).ready, [transactions]);
  const reallocations = useMemo(
    () => (predictionReady ? suggestBudgetReallocations(budgets, transactions, zonedNow()) : []),
    [predictionReady, budgets, transactions],
  );

  // Budgets that keep being too small. One shown (or dismissed) here isn't offered again by the card below.
  const { dismissed, dismiss } = useSuggestionDismissals();
  const tightBudgets = useMemo(() => findTightBudgets(budgets, transactions, zonedNow()), [budgets, transactions]);
  const handled = new Set([
    ...tightBudgets.filter((x) => dismissed?.includes(x.key)),
    ...(dismissed ? tightBudgets.filter((x) => !dismissed.includes(x.key)).slice(0, MAX_SUGGESTIONS) : []),
  ].map((x) => x.budget.id));
  const otherReallocations = reallocations.filter((r) => r.direction !== 'increase' || !handled.has(r.budgetId));

  // Reset a chronically over/under budget to match real spending, in its own period.
  async function applyReallocation(r: BudgetReallocation) {
    const existing = budgets.find((b) => b.id === r.budgetId);
    if (!existing) return;
    const updated: Budget = { ...existing, amount: denormalizeMonthlyBudget(r.suggestedMonthly, existing.period) };
    setBudgets((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    try {
      const res = await fetch('/api/budgets', { method: 'POST', body: JSON.stringify(updated), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error();
      toast(t('planning.toastBudgetUpdated'), 'success');
    } catch {
      toast(t('planning.toastBudgetFailed'), 'error');
      await load(true);
    }
  }
  const unbudgetedWithSpending = useMemo(
    () => expenseCategories.filter((c) => !budgetedCategories.has(c) && (categorySpendMap[c] ?? 0) > 0),
    [expenseCategories, budgetedCategories, categorySpendMap]
  );

  return (
    <div className="page-shell max-w-5xl space-y-6 sm:space-y-8">
      <PullToRefresh onRefresh={() => load(true)} />
      {/* Header */}
      <PageHeader
        icon={Target}
        tone="purple"
        className="mb-4 md:mb-6"
        title={t('planning.title')}
        subtitle={t('planning.subtitle', { daysLeft: todayDaysLeft })}
      />
      <NovaTip page="planning" />
      <Suggestions
        dismissed={dismissed} onDismiss={dismiss}
        items={tightBudgets.map(({ key, budget, monthsOver, amount }) => ({
          key, action: t('suggest.budgetAction'), text: t('suggest.budget', { category: budget.category, n: monthsOver, from: formatCurrency(budget.amount), to: formatCurrency(amount) }),
          onOpen: () => { openEditBudgetFn(budget); setBudgetForm({ category: budget.category, amount: String(amount), period: budget.period }); },
        }))}
      />

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="min-w-0 p-4 sm:p-5">
          <p className="stat-label text-slate-500 dark:text-slate-400">{t('planning.budgetedPerMonth')}</p>
          <FitText loading={loading} maxSize={20} minSize={12} className={`font-extrabold text-slate-900 dark:text-slate-100 mt-1.5 tracking-tight`}>{formatCurrency(totalBudgeted)}</FitText>
        </Card>
        <Card className="min-w-0 p-4 sm:p-5">
          <p className="stat-label text-slate-500 dark:text-slate-400">{t('planning.spent')}</p>
          <FitText loading={loading} maxSize={20} minSize={12} className={`font-extrabold mt-1.5 tracking-tight ${totalSpent > totalBudgeted ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>{formatCurrency(totalSpent)}</FitText>
        </Card>
        <Card className="min-w-0 p-4 sm:p-5 border-emerald-100 dark:border-emerald-800/50">
          <p className="stat-label text-slate-500 dark:text-slate-400">{t('planning.goalsSaved')}</p>
          <FitText loading={loading} maxSize={20} minSize={12} className={`font-extrabold text-emerald-600 dark:text-emerald-400 mt-1.5 tracking-tight`}>{formatCurrency(totalGoalSaved)}</FitText>
          <p className="text-xs font-bold text-slate-400 dark:text-slate-500 mt-0.5 [overflow-wrap:anywhere]">{loading ? '\u00a0' : t('planning.ofTarget', { amount: formatCurrency(totalGoalTarget) })}</p>
        </Card>
        <Card className={`p-4 sm:p-5 ${overBudgetCount > 0 ? 'border-rose-100 dark:border-rose-800/50' : ''}`}>
          <p className="stat-label text-slate-500 dark:text-slate-400">{t('planning.overBudget')}</p>
          <p className={`text-xl font-extrabold mt-1.5 tracking-tight ${overBudgetCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
            {overBudgetCount} <span className="text-sm font-bold opacity-80">{overBudgetCount === 1 ? t('planning.cat') : t('planning.cats')}</span>
          </p>
        </Card>
      </div>

      {!loading && !error && bucketSnapshot && (
        <BucketRuleCard snapshot={bucketSnapshot} onApply={openRulePlan} t={t} />
      )}

      {loading ? (
        <PlanningSkeleton />
      ) : error ? (
        <LoadError onRetry={() => load(true)} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-7">
          {/* ── BUDGETS ──────────────────────────────────────────────────── */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('planning.budgets')}</h2>
                <HelpHint label={t('planning.helpTitle')} align="left">
                  <p className="font-bold mb-2">{t('planning.helpTitle')}</p>
                  <ul className="space-y-1.5 list-none">
                    <li>{t('planning.helpOvershoot', { amount: 'X' })}</li>
                    <li>{t('planning.helpOnPace')}</li>
                    <li>{t('planning.helpOver', { amount: 'X' })}</li>
                    <li>{t('planning.helpVsLastMo', { amount: 'X' })}</li>
                  </ul>
                  <p className="mt-2 text-slate-300">{t('planning.helpProjection')}</p>
                </HelpHint>
              </div>
              <Button size="sm" onClick={openAddBudget} className="shadow-sm">
                <Plus className="w-4 h-4" /> {t('planning.setBudget')}
              </Button>
            </div>
            {/* Month switcher — browse how past months' budgets ended up. */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => setMonthOffset((o) => o - 1)} aria-label={t('planning.prevMonth')} className="hit-area h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100 min-w-[8.5rem] text-center capitalize">{viewMonthLabel}</span>
                <button type="button" onClick={() => setMonthOffset((o) => Math.min(0, o + 1))} disabled={monthOffset === 0} aria-label={t('planning.nextMonth')} className="hit-area h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30">
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              {monthOffset !== 0 && (
                <button type="button" onClick={() => setMonthOffset(0)} className="text-xs font-bold text-indigo-600 dark:text-indigo-400 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-900/30">
                  {t('planning.thisMonth')}
                </button>
              )}
            </div>
            {monthOffset !== 0 && (
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 -mt-2">{t('planning.viewingPast', { month: viewMonthLabel })}</p>
            )}

            {budgets.length === 0 ? (
              <EmptyState icon={Target} title={t('planning.noBudgetsYet')} body={t('planning.noBudgetsBody')} action={<Button onClick={openAddBudget} className="shadow-sm">{t('planning.setBudget')}</Button>} size="sm" />
            ) : (
              <Reorder.Group axis="y" values={budgets} onReorder={handleBudgetReorder} className="space-y-3 list-none">
                {budgets.map((budget) => {
                  const monthly = monthlyAmount(budget);            // fixed cap (rollover never changes it)
                  const rolledOver = rolledOverDeficit(budget);     // ≥ 0, last month's overspend carried in
                  const spent = spentForCategory(budget.category);  // actual spend this month
                  const usage = calcEffectiveSpent(spent, rolledOver); // bar usage incl. rolled-over deficit
                  const prevSpent = prevSpentForCategory(budget.category);
                  const rollingAvg = rolling3AvgForCategory(budget.category);
                  const categoryPct = totalUsage > 0 && usage > 0 ? (usage / totalUsage) * 100 : 0;
                  // Compare last month against this month's effective usage — the
                  // rolled-over deficit counts as current-month usage, so the
                  // "vs last mo" figure reflects the bar the user actually sees.
                  const momDiff = usage - prevSpent;
                  const pct = monthly > 0 ? Math.min(100, (usage / monthly) * 100) : 0;
                  const over = usage > monthly;
                  const remaining = monthly - usage;
                  const projected = daysElapsed > 0 ? (spent / daysElapsed) * daysInMonth + rolledOver : null;
                  const willOvershoot = projected !== null && projected > monthly && !over;
                  const overshootAmt = projected ? projected - monthly : 0;

                  return (
                    <BudgetItem
                      key={budget.id}
                      budget={budget}
                      monthly={monthly}
                      rolledOver={rolledOver}
                      spent={spent}
                      usage={usage}
                      prevSpent={prevSpent}
                      rollingAvg={rollingAvg}
                      categoryPct={categoryPct}
                      momDiff={momDiff}
                      pct={pct}
                      over={over}
                      remaining={remaining}
                      willOvershoot={willOvershoot}
                      overshootAmt={overshootAmt}
                      daysLeft={daysLeft}
                      onEdit={openEditBudgetFn}
                      onDelete={deleteBudget}
                    />
                  );
                })}
              </Reorder.Group>
            )}

            {/* Unbudgeted categories with spending — collapsible */}
            {unbudgetedWithSpending.length > 0 && (
              <UnbudgetedSpendingSection
                categories={unbudgetedWithSpending}
                spentFor={spentForCategory}
                onSetLimit={(c) => { setBudgetForm((f) => ({ ...f, category: c })); setBudgetPicked(true); setBudgetModalOpen(true); }}
              />
            )}
          </div>

          {/* ── BUDGET REALITY CHECK (dynamic reallocation) ──────────────── */}
          {otherReallocations.length > 0 && (
            <BudgetRealityCard suggestions={otherReallocations} onApply={applyReallocation} />
          )}

          {/* ── GOALS ────────────────────────────────────────────────────── */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('planning.goals')}</h2>
              <Button size="sm" onClick={openAddGoal} className="shadow-sm">
                <Plus className="w-4 h-4" /> {t('planning.addGoal')}
              </Button>
            </div>

            {goals.length === 0 ? (
              <EmptyState icon={PiggyBank} title={t('planning.noGoalsYet')} body={t('planning.noGoalsBody')} action={<Button onClick={openAddGoal} className="shadow-sm">{t('planning.addFirstGoal')}</Button>} size="sm" />
            ) : (
              <Reorder.Group axis="y" values={goals} onReorder={handleGoalReorder} className="space-y-3 list-none">
                {goals.map((goal) => {
                  const linked = goal.linkedAccountId
                    ? accounts.find((a) => a.id === goal.linkedAccountId)
                    : null;
                  const current = linked ? linked.balance : goal.currentAmount;
                  // Raw % can go negative when a linked account is overdrawn — keep the sign for display.
                  const rawPct = goal.targetAmount > 0 ? (current / goal.targetAmount) * 100 : 0;
                  const pct = Math.max(-100, Math.min(100, rawPct));
                  const remaining = goal.targetAmount - current;
                  const achieved = current >= goal.targetAmount;
                  const daysToDeadline = goal.deadline
                    ? Math.ceil((new Date(goal.deadline).getTime() - today.getTime()) / 86400000)
                    : null;
                  const monthsLeft = daysToDeadline && daysToDeadline > 0 ? daysToDeadline / 30.44 : null;
                  const monthlyNeeded = monthsLeft && remaining > 0 ? remaining / monthsLeft : null;
                  const onTrack =
                    achieved ? 'done'
                    : !goal.deadline ? 'nodl'
                    : daysToDeadline && daysToDeadline <= 0 ? 'overdue'
                    : pct >= (today.getDate() / todayDaysInMonth) * 100 ? 'ontarget'
                    : 'behind';

                  return (
                    <GoalItem
                      key={goal.id}
                      goal={goal}
                      linked={linked ?? null}
                      current={current}
                      pct={pct}
                      remaining={remaining}
                      achieved={achieved}
                      daysToDeadline={daysToDeadline}
                      monthlyNeeded={monthlyNeeded ?? null}
                      onTrack={onTrack}
                      onEdit={openEditGoal}
                      onDelete={deleteGoal}
                      onContribute={openContribute}
                    />
                  );
                })}
              </Reorder.Group>
            )}
          </div>
        </div>
      )}

      {/* ── 50/30/20 PREVIEW MODAL ────────────────────────────────────────────── */}
      {/* Nothing is written until Apply — the generator can touch every budget at
          once, so the user vets each row (and the per-bucket subtotals) first. */}
      <Modal
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        title={t('planning.rulePreviewTitle')}
      >
        <div className="space-y-5 pb-4">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
            {t('planning.rulePreviewBody', { takeHome: formatCurrency(bucketSnapshot?.takeHome.takeHome ?? 0) })}
          </p>

          {(['needs', 'wants', 'savings'] as const).map((bucket) => {
            const rows = planRows.filter((a) => a.bucket === bucket);
            if (rows.length === 0) return null;
            const bar = bucketSnapshot?.bars.find((b) => b.bucket === bucket);
            const pickedTotal = rows
              .filter((a) => planChecked[a.category])
              .reduce((sum, a) => sum + a.suggestedMonthly, 0);
            return (
              <div key={bucket}>
                <div className="flex items-baseline justify-between gap-2 mb-2">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {t(BUCKET_LABEL_KEY[bucket])}
                  </p>
                  <p className="text-xs font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                    {t('planning.ruleBucketSubtotal', {
                      amount: formatCurrency(pickedTotal),
                      target: formatCurrency(bar?.targetAmount ?? 0),
                    })}
                  </p>
                </div>
                <div className="space-y-1.5">
                  {rows.map((a) => (
                    <label
                      key={a.category}
                      className="flex items-center justify-between gap-3 py-1.5 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-700/50 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-indigo-600 shrink-0"
                          checked={planChecked[a.category] ?? false}
                          onChange={(e) => setPlanChecked((prev) => ({ ...prev, [a.category]: e.target.checked }))}
                        />
                        <span className="text-sm font-bold text-slate-700 dark:text-slate-300 truncate">{a.category}</span>
                      </span>
                      <span className="text-xs font-bold tabular-nums text-slate-500 dark:text-slate-400 text-right">
                        {a.currentMonthly === null
                          ? t('planning.ruleRowNew')
                          : formatCurrency(a.currentMonthly)}
                        {' → '}
                        <span className="text-slate-900 dark:text-slate-100">{formatCurrency(a.suggestedAmount)}</span>
                        {a.period !== 'monthly' && <span className="opacity-70">/{a.period === 'weekly' ? 'wk' : 'yr'}</span>}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}

          {planRows.length === 0 && (
            <p className="text-sm font-bold text-amber-600 dark:text-amber-400">{t('planning.ruleNoCategories')}</p>
          )}
          {planRows.some((a) => a.evenSplit) && (
            <p className="text-xs font-medium text-slate-400 dark:text-slate-500">{t('planning.ruleEvenSplit')}</p>
          )}
        </div>
        <div className="sticky bottom-0 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700/60 -mx-6 sm:-mx-8 px-6 sm:px-8 py-4">
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => setPlanOpen(false)}>{t('common.cancel')}</Button>
            <Button
              className="flex-1 shadow-sm"
              onClick={applyRulePlan}
              disabled={saving || planRows.every((a) => !planChecked[a.category])}
            >
              {t('planning.ruleApplyN', { count: String(planRows.filter((a) => planChecked[a.category]).length) })}
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── BUDGET MODAL ──────────────────────────────────────────────────────── */}
      <Modal
        open={budgetModalOpen}
        onClose={() => { setBudgetModalOpen(false); setBudgetForm(EMPTY_BUDGET_FORM); setEditBudget(null); }}
        title={editBudget ? t('planning.editBudget') : t('planning.setBudget')}
      >
        <FormFill
          kind="budget" editing={!!editBudget || budgetPicked} locked={editBudget ? ['category'] : undefined} values={budgetForm}
          onFill={(patch) => setBudgetForm((f) => ({ ...f, ...patch }) as typeof f)}
        />
        <div className="space-y-5 pb-4">
          <Select
            label={t('common.category')}
            value={budgetForm.category}
            options={orBlank(budgetForm.category, expenseCategories.map((c) => ({ value: c, label: c })), t('common.selectPlaceholder'))}
            onChange={(e) => setBudgetForm((f) => ({ ...f, category: e.target.value }))}
            disabled={!!editBudget}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('common.period')}
              value={budgetForm.period}
              options={PERIODS.map((p) => ({ value: p, label: t(`formFill.v.${p}`) }))}
              onChange={(e) => setBudgetForm((f) => ({ ...f, period: e.target.value as Budget['period'] }))}
            />
            <Input
              label={t('planning.limitPerPeriod', { period: t(`formFill.v.${budgetForm.period}`) })}
              type="number"
              min="0"
              step="10"
              placeholder="0.00"
              value={budgetForm.amount}
              onChange={(e) => setBudgetForm((f) => ({ ...f, amount: e.target.value }))}
            />
          </div>
          {!editBudget && budgets.find((b) => b.category === budgetForm.category) && (
            <p className="text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 p-3 rounded-xl border border-amber-100 dark:border-amber-800/50">
              {t('planning.replaceBudget', { category: budgetForm.category })}
            </p>
          )}
        </div>
        <div className="sticky bottom-0 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700/60 -mx-6 sm:-mx-8 px-6 sm:px-8 py-4">
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => { setBudgetModalOpen(false); setBudgetForm(EMPTY_BUDGET_FORM); setEditBudget(null); }}>{t('common.cancel')}</Button>
            <Button className="flex-1 shadow-sm" onClick={saveBudget} disabled={saving || !budgetForm.amount || !budgetForm.category}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── ADD MONEY TO GOAL ─────────────────────────────────────────────────── */}
      <Modal open={contribFor !== null} onClose={() => setContribFor(null)} title={contribFor ? t('planning.addMoneyTitle', { name: contribFor.name }) : ''}>
        {contribFor && (
          <>
            <div className="space-y-4 pb-4">
              <Input
                label={t('common.amountUsd')}
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={contribAmount}
                onChange={(e) => setContribAmount(e.target.value)}
                autoFocus
              />
              {contribFor.linkedAccountId ? (
                <>
                  <Select
                    label={t('planning.addMoneyFrom')}
                    value={contribFrom}
                    options={contribSources.map((a) => ({ value: a.id, label: `${a.name} (${formatCurrency(a.balance)})` }))}
                    onChange={(e) => setContribFrom(e.target.value)}
                  />
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {t('planning.addMoneyLinkedHint', { account: accounts.find((a) => a.id === contribFor.linkedAccountId)?.name ?? '' })}
                  </p>
                </>
              ) : (
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('planning.addMoneyManualHint')}</p>
              )}
            </div>
            <div className="sticky bottom-0 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700/60 -mx-6 sm:-mx-8 px-6 sm:px-8 py-4">
              <div className="flex gap-3">
                <Button variant="secondary" className="flex-1" onClick={() => setContribFor(null)}>{t('common.cancel')}</Button>
                <Button className="flex-1 shadow-sm" onClick={submitContribute} disabled={saving || !(parseFloat(contribAmount) > 0) || (!!contribFor.linkedAccountId && !contribFrom)}>
                  {saving ? t('common.saving') : t('planning.addMoney')}
                </Button>
              </div>
            </div>
          </>
        )}
      </Modal>

      {/* ── GOAL MODAL ────────────────────────────────────────────────────────── */}
      <Modal
        open={goalModalOpen}
        onClose={() => { setGoalModalOpen(false); setGoalForm(EMPTY_GOAL_FORM); setEditGoal(null); }}
        title={editGoal ? t('planning.editGoal') : t('planning.addGoal')}
      >
        <FormFill
          kind="goal" editing={!!editGoal} accounts={accounts}
          values={{ name: goalForm.name, targetAmount: goalForm.targetAmount, currentAmount: goalForm.currentAmount, deadline: goalForm.deadline, linkedAccountId: goalForm.linkedAccountId }}
          onFill={(patch) => setGoalForm((f) => ({ ...f, ...patch }))}
        />
        <div className="space-y-5 pb-4">
          <div>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">{t('common.icon')}</p>
            <div className="flex gap-2 flex-wrap">
              {GOAL_ICONS.map((ic) => (
                <button
                  key={ic}
                  onClick={() => setGoalForm((f) => ({ ...f, icon: ic }))}
                  className={`text-xl w-11 h-11 rounded-2xl border-2 transition-all flex items-center justify-center hover:scale-110 ${
                    goalForm.icon === ic ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/30' : 'border-transparent bg-white dark:bg-slate-800 hover:border-slate-200 dark:hover:border-slate-700'
                  }`}
                >
                  {ic}
                </button>
              ))}
            </div>
          </div>
          <Input
            label={t('planning.goalName')}
            placeholder={t('planning.phGoalName')}
            value={goalForm.name}
            onChange={(e) => setGoalForm((f) => ({ ...f, name: e.target.value }))}
          />
          <Input
            label={t('planning.targetAmount')}
            type="number"
            min="0"
            step="100"
            placeholder="e.g. 10000"
            value={goalForm.targetAmount}
            onChange={(e) => setGoalForm((f) => ({ ...f, targetAmount: e.target.value }))}
          />
          {savingsAccounts.length > 0 ? (
            <Select
              label={t('planning.linkToSavings')}
              value={goalForm.linkedAccountId}
              options={[
                { value: '', label: t('planning.trackManually') },
                ...savingsAccounts.map((a) => ({ value: a.id, label: `${a.name} (${formatCurrency(a.balance)})` })),
              ]}
              onChange={(e) => setGoalForm((f) => ({ ...f, linkedAccountId: e.target.value }))}
            />
          ) : null}
          {!goalForm.linkedAccountId && (
            <Input
              label={t('planning.currentAmount')}
              type="number"
              min="0"
              step="100"
              placeholder={t('planning.howMuchSaved')}
              value={goalForm.currentAmount}
              onChange={(e) => setGoalForm((f) => ({ ...f, currentAmount: e.target.value }))}
            />
          )}
          {goalForm.linkedAccountId && (
            <p className="text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-100 dark:border-indigo-800/50 rounded-xl px-4 py-3">
              Progress will automatically use the linked account&apos;s balance.
            </p>
          )}
          <Input
            label={t('planning.targetDate')}
            type="date"
            value={goalForm.deadline}
            onChange={(e) => setGoalForm((f) => ({ ...f, deadline: e.target.value }))}
          />
        </div>
        <div className="sticky bottom-0 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700/60 -mx-6 sm:-mx-8 px-6 sm:px-8 py-4">
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => { setGoalModalOpen(false); setGoalForm(EMPTY_GOAL_FORM); setEditGoal(null); }}>{t('common.cancel')}</Button>
            <Button className="flex-1 shadow-sm" onClick={saveGoal} disabled={saving || !goalForm.name || !goalForm.targetAmount}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ── Draggable Budget Card ──────────────────────────────────────────────────────
// ── Unbudgeted spending (collapsible inset) ───────────────────────────────────
// Lives inside the Budgets card, so it's a lightweight collapsible disclosure
// rather than a full card. Lists categories that have spending but no budget.
function UnbudgetedSpendingSection({ categories, spentFor, onSetLimit }: {
  categories: string[];
  spentFor: (c: string) => number;
  onSetLimit: (c: string) => void;
}) {
  const { t, lang } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-4 py-3 text-left"
      >
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex-1">{t('planning.unbudgetedSpending')}</p>
        <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">{categories.length}</span>
        <ChevronDown className={`w-4 h-4 text-slate-400 dark:text-slate-500 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>
      <Collapsible open={open}>
        <div className="px-3 pb-3 space-y-2">
          {categories.map((c) => {
            const spent = spentFor(c);
            return (
              <div key={c} className="flex items-center justify-between px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-700/50">
                <p className="text-sm font-bold text-slate-700 dark:text-slate-300">{c}</p>
                <div className="flex items-center gap-3">
                  <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">{formatCurrency(spent)}</p>
                  <button
                    onClick={() => onSetLimit(c)}
                    className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-400 transition-colors bg-indigo-50 dark:bg-indigo-900/30 px-3 py-1.5 rounded-lg"
                  >
                    {t('planning.setLimit')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </Collapsible>
    </div>
  );
}

// ── Budget reality check (dynamic reallocation) ───────────────────────────────
// Surfaces budgets that chronically miss actual spending and offers a one-tap
// reset to the real average (logic in suggestBudgetReallocations).
// ── 50/30/20 snapshot ─────────────────────────────────────────────────────────
// Tailwind v4 can't build class names from variables, so each bucket's colours are
// spelled out in full (same convention as components/ui/Card.tsx).
const BUCKET_FILL: Record<'needs' | 'wants' | 'savings', string> = {
  needs: 'bg-indigo-500',
  wants: 'bg-amber-500',
  savings: 'bg-emerald-500',
};
const BUCKET_LABEL_KEY: Record<'needs' | 'wants' | 'savings', string> = {
  needs: 'planning.ruleNeeds',
  wants: 'planning.ruleWants',
  savings: 'planning.ruleSavings',
};

function BucketRuleCard({ snapshot, onApply, t }: {
  snapshot: BucketSnapshot;
  onApply: () => void;
  t: (key: string, params?: Record<string, string>) => string;
}) {
  const { bars, takeHome, spend, savingsMoved, savingsUnspent } = snapshot;

  return (
    <Card tone="indigo" className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-indigo-500 dark:text-indigo-400 shrink-0">
            <Scale className="w-4 h-4" />
          </span>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {bars.map((b) => b.targetPct).join('/')}
          </h2>
          <HelpHint label={t('planning.ruleHelpTitle')} align="left">
            <p className="font-bold mb-2">{t('planning.ruleHelpTitle')}</p>
            <p className="mb-2">{t('planning.ruleHelpBody')}</p>
            <p>{t('planning.ruleHelpGoals')}</p>
          </HelpHint>
        </div>
        {snapshot.hasIncome && (
          <Button size="sm" onClick={onApply} className="shadow-sm">
            <Wand2 className="w-4 h-4" /> {t('planning.ruleApply')}
          </Button>
        )}
      </div>

      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-4">
        {takeHome.taxSetAside > 0
          ? t('planning.ruleSubtitleTax', { takeHome: formatCurrency(takeHome.takeHome), tax: formatCurrency(takeHome.taxSetAside) })
          : t('planning.ruleSubtitle', { takeHome: formatCurrency(takeHome.takeHome) })}
      </p>

      {!snapshot.hasIncome ? (
        <div className="py-6 text-center">
          <p className="text-slate-900 dark:text-slate-100 font-bold text-sm mb-1">{t('planning.ruleNoIncome')}</p>
          <p className="text-slate-500 dark:text-slate-400 font-medium text-xs">{t('planning.ruleNoIncomeBody')}</p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {bars.map((bar) => {
            const over = bar.bucket === 'savings' ? bar.deltaAmount < 0 : bar.deltaAmount > 0;
            const fillPct = Math.min(100, Math.max(0, bar.actualPct));
            return (
              <div key={bar.bucket}>
                <div className="flex items-baseline justify-between gap-2 mb-1 flex-wrap">
                  <span className="text-sm font-bold text-slate-700 dark:text-slate-300">
                    {t(BUCKET_LABEL_KEY[bar.bucket])}
                    <span className="ml-1.5 text-xs font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                      {bar.actualPct.toFixed(0)}% / {bar.targetPct}%
                    </span>
                  </span>
                  {/* Pieces stay whole; the line may break between them on small screens. */}
                  <span className="text-xs font-bold tabular-nums text-slate-500 dark:text-slate-400 flex flex-wrap justify-end gap-x-1.5 min-w-0">
                    <span className="whitespace-nowrap">{formatCurrency(bar.actualAmount)} / {formatCurrency(bar.targetAmount)}</span>
                    {Math.abs(bar.deltaAmount) >= 1 && (
                      <span className={`whitespace-nowrap ${over ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {bar.deltaAmount > 0
                          ? t('planning.ruleOver', { amount: formatCurrency(Math.abs(bar.deltaAmount)) })
                          : t('planning.ruleUnder', { amount: formatCurrency(Math.abs(bar.deltaAmount)) })}
                      </span>
                    )}
                  </span>
                </div>
                {/* The tick marks the target, so the bar reads against it at a glance. */}
                <div className="relative w-full bg-slate-100 dark:bg-slate-700 rounded-full h-2.5 overflow-hidden">
                  <div className={`h-full rounded-full ${BUCKET_FILL[bar.bucket]}`} style={{ width: `${fillPct}%` }} />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900/40 dark:bg-white/50"
                    style={{ left: `${Math.min(100, bar.targetPct)}%` }}
                  />
                </div>
                {bar.bucket === 'savings' && (
                  <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 mt-1 tabular-nums">
                    {t('planning.ruleSavingsMoved', { amount: formatCurrency(savingsMoved) })}
                    {' · '}
                    {t('planning.ruleSavingsUnspent', { amount: formatCurrency(savingsUnspent) })}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {spend.unassignedCategories.length > 0 && (
        <div className="mt-4 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-100 dark:border-amber-800/50">
          <p className="text-xs font-bold text-amber-600 dark:text-amber-400">
            {t('planning.ruleUnassigned', {
              count: String(spend.unassignedCategories.length),
              amount: formatCurrency(spend.unassigned),
            })}
          </p>
          <p className="text-[11px] font-medium text-amber-500 dark:text-amber-400/80 mt-0.5">
            {spend.unassignedCategories.join(', ')} — <Link href="/settings" className="underline">{t('planning.ruleUnassignedCta')}</Link>
          </p>
        </div>
      )}
    </Card>
  );
}

function BudgetRealityCard({ suggestions, onApply }: {
  suggestions: BudgetReallocation[];
  onApply: (r: BudgetReallocation) => void;
}) {
  const { t, lang } = useTranslation();
  return (
    <ExpandableCard
      icon={<Zap className="w-5 h-5" />}
      iconWrapClass="bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400"
      className="self-start w-full"
      title={t('planning.reallocTitle')}
      subtitle={t('planning.reallocSub', { months: suggestions[0].windowMonths })}
      badge={<span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">{suggestions.length}</span>}
    >
      <div className="space-y-2.5">
        {suggestions.map((r) => {
          const inc = r.direction === 'increase';
          const Icon = inc ? TrendingUp : TrendingDown;
          return (
            <div key={r.budgetId} className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 dark:bg-slate-700/40 border border-slate-100 dark:border-slate-700/60 p-3">
              <div className="min-w-0">
                <p className="font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Icon className={`w-4 h-4 shrink-0 ${inc ? 'text-rose-500' : 'text-emerald-500'}`} />
                  <span className="truncate">{r.category}</span>
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                  {inc
                    ? t('planning.reallocIncrease', { amount: formatCurrency(Math.abs(r.delta)) })
                    : t('planning.reallocDecrease', { amount: formatCurrency(Math.abs(r.delta)) })}
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                  {t('planning.reallocFromTo', { from: formatCurrency(r.currentMonthly), to: formatCurrency(r.suggestedMonthly) })}
                </p>
              </div>
              <Button size="sm" variant="secondary" className="shrink-0" onClick={() => onApply(r)}>
                {t('planning.reallocApply')}
              </Button>
            </div>
          );
        })}
      </div>
    </ExpandableCard>
  );
}

function BudgetItem({ budget, monthly, rolledOver, spent, usage, prevSpent, rollingAvg, categoryPct, momDiff, pct, over, remaining, willOvershoot, overshootAmt, daysLeft, onEdit, onDelete }: {
  budget: Budget;
  monthly: number; rolledOver: number; spent: number; usage: number; prevSpent: number; rollingAvg: number; categoryPct: number; momDiff: number;
  pct: number; over: boolean; remaining: number; willOvershoot: boolean; overshootAmt: number; daysLeft: number;
  onEdit: (b: Budget) => void; onDelete: (id: string) => void;
}) {
  const { t, lang } = useTranslation();
  const controls = useDragControls();
  const [showStats, setShowStats] = useState(false);
  return (
    <Reorder.Item value={budget} dragListener={false} dragControls={controls} className="list-none">
      <SwipeToDelete onDelete={() => onDelete(budget.id)}>
      <Card className={`transition-all p-4 sm:p-5 ${over ? 'border-rose-100 dark:border-rose-800/50' : willOvershoot ? 'border-amber-100 dark:border-amber-800/50' : ''}`}>
        {/* Header: grip · category · spent/limit · edit — wraps the amounts onto
            their own line when they don't fit (big numbers on small phones). */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-2">
          <button
            className="touch-none cursor-grab active:cursor-grabbing text-slate-300 dark:text-slate-600 shrink-0 p-1 -ml-1"
            onPointerDown={(e) => { e.stopPropagation(); controls.start(e); }}
            aria-label="Reorder budget"
          >
            <GripVertical className="w-4 h-4" />
          </button>
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate flex-1 min-w-0">{budget.category}</p>
          {/* Each amount stays whole; the pair may break before "/" on tiny screens. */}
          <p className="text-sm font-extrabold ml-auto text-right tabular-nums flex flex-wrap justify-end items-baseline gap-x-1 min-w-0">
            <span className={`whitespace-nowrap ${over ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>{formatCurrency(usage)}</span>
            <span className="text-slate-400 dark:text-slate-500 font-bold text-xs whitespace-nowrap">/ {formatCurrency(monthly)}</span>
          </p>
          <Button variant="ghost" size="icon" aria-label={t('common.edit')} className="text-slate-400 dark:text-slate-500 h-8 w-8 rounded-xl shrink-0" onClick={(e) => { e.stopPropagation(); onEdit(budget); }}>
            <Pencil className="w-4 h-4" />
          </Button>
        </div>

        {/* Meta: budget amount per period + rolled-over deficit note, aligned under the name */}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 mb-3 pl-6 text-xs font-medium text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">{formatCurrency(budget.amount)} · {t(`formFill.v.${budget.period}`)}</span>
          {budget.period !== 'monthly' && (
            <>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span className="tabular-nums whitespace-nowrap">{formatCurrency(monthly)}/{t('charts.monthsShort')}</span>
            </>
          )}
          {rolledOver > 0 && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums whitespace-nowrap bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400">
              +{formatCurrency(rolledOver)} {t('planning.rolledOver')}
            </span>
          )}
        </div>

        <div className="w-full bg-slate-100 dark:bg-slate-700 rounded-full h-2.5 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-700 ${over ? 'bg-rose-500' : pct > 80 ? 'bg-amber-500' : 'bg-indigo-500'}`}
            style={{ width: `${Math.min(100, pct)}%` }}
          />
        </div>

        {/* Headline: what's left / over, and the overall % used — one clean row. */}
        <div className="flex items-center justify-between gap-3 mt-2">
          <p className="text-xs font-bold min-w-0 [overflow-wrap:anywhere]">
            {over
              ? <span className="text-rose-600 dark:text-rose-400">{formatCurrency(Math.abs(remaining))} {t('charts.over')}</span>
              : <span className="text-slate-500 dark:text-slate-400">{formatCurrency(remaining)} {t('charts.left')} · {daysLeft}{t('planning.daysLeft')}</span>
            }
          </p>
          <span className="text-xs font-bold text-slate-400 dark:text-slate-500 shrink-0">{pct.toFixed(0)}%</span>
        </div>

        {/* Secondary metrics — a tidy 2-column labeled grid so nothing collides. */}
        {(() => {
          const showVsLast = prevSpent > 0 && Math.abs(momDiff) >= 0.5;
          const showOnTrack = !over && !willOvershoot && pct > 0 && !prevSpent;
          if (!showVsLast && !willOvershoot && !showOnTrack && !(categoryPct > 0) && !(rollingAvg > 0)) return null;
          return (
            <>
            <button
              type="button"
              onClick={() => setShowStats((v) => !v)}
              aria-expanded={showStats}
              className="mt-1 -mb-1 py-1.5 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              {t('planning.details')}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showStats ? 'rotate-180' : ''}`} />
            </button>
            <Collapsible open={showStats} className="mt-2">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-700/60">
              {showVsLast && (
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">{t('charts.vsLastMo')}</p>
                  <p className={`text-xs font-bold flex flex-wrap items-center gap-1 mt-0.5 [overflow-wrap:anywhere] ${momDiff > 0 ? 'text-rose-500 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {momDiff > 0 ? <TrendingUp className="w-3 h-3 shrink-0" /> : <TrendingDown className="w-3 h-3 shrink-0" />}
                    {momDiff > 0 ? '+' : ''}{formatCurrency(momDiff)}
                  </p>
                </div>
              )}
              {willOvershoot && (
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">{t('planning.overshoot')}</p>
                  <p className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-0.5">
                    <TrendingUp className="w-3 h-3 shrink-0" />~{formatCurrency(overshootAmt)}
                  </p>
                </div>
              )}
              {showOnTrack && (
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">Pace</p>
                  <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
                    <Zap className="w-3 h-3 shrink-0" />{t('planning.onTrack')}
                  </p>
                </div>
              )}
              {categoryPct > 0 && (
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">% of spend</p>
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mt-0.5">{categoryPct.toFixed(0)}%</p>
                </div>
              )}
              {rollingAvg > 0 && (
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">{t('planning.avg3mo')}</p>
                  <p className={`text-xs font-bold mt-0.5 ${spent > rollingAvg * 1.1 ? 'text-rose-500 dark:text-rose-400' : spent < rollingAvg * 0.9 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'}`}>{formatCurrency(rollingAvg)}</p>
                </div>
              )}
            </div>
            </Collapsible>
            </>
          );
        })()}
      </Card>
      </SwipeToDelete>
    </Reorder.Item>
  );
}

// ── Draggable Goal Card ────────────────────────────────────────────────────────
function GoalItem({ goal, linked, current, pct, remaining, achieved, daysToDeadline, monthlyNeeded, onTrack, onEdit, onDelete, onContribute }: {
  goal: Goal; linked: { name: string } | null; current: number; pct: number; remaining: number;
  achieved: boolean; daysToDeadline: number | null; monthlyNeeded: number | null;
  onTrack: string; onEdit: (g: Goal) => void; onDelete: (id: string) => void; onContribute: (g: Goal) => void;
}) {
  const { t, lang } = useTranslation();
  const controls = useDragControls();
  return (
    <Reorder.Item value={goal} dragListener={false} dragControls={controls} className="list-none">
      <Card className={`transition-all p-4 sm:p-5 ${achieved ? 'border-emerald-200 dark:border-emerald-800/50 bg-emerald-50/30' : ''}`}>
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <button
              className="touch-none cursor-grab active:cursor-grabbing text-slate-300 dark:text-slate-600 shrink-0 p-1 -ml-1"
              onPointerDown={(e) => controls.start(e)}
            >
              <GripVertical className="w-4 h-4" />
            </button>
            <div className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-800 flex items-center justify-center text-xl shrink-0 shadow-sm border border-slate-100 dark:border-slate-700/60">
              {goal.icon}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                {goal.name}
                {achieved && <span className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/40 px-1.5 py-0.5 rounded-md font-bold">{t('planning.done')}</span>}
                {onTrack === 'behind' && (
                  <span className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/30 px-1.5 py-0.5 rounded-md font-bold flex items-center gap-0.5">
                    <TrendingDown className="w-2.5 h-2.5" /> {t('planning.behind')}
                  </span>
                )}
                {onTrack === 'ontarget' && !achieved && (
                  <span className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-1.5 py-0.5 rounded-md font-bold flex items-center gap-0.5">
                    <TrendingUp className="w-2.5 h-2.5" /> {t('planning.onTrack')}
                  </span>
                )}
              </p>
              {linked && <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5 wrap-anywhere [overflow-wrap:anywhere]">{t('planning.linked')} {linked.name}</p>}
              {goal.deadline && daysToDeadline !== null && (
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {daysToDeadline > 0 ? `${daysToDeadline}${t('planning.daysLeft')} · ` : `${t('planning.deadlinePassed')} · `}
                  {formatDate(goal.deadline, lang)}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0 ml-2">
            <Button variant="ghost" size="icon" aria-label={t('common.edit')} className="text-slate-400 dark:text-slate-500 h-9 w-9 rounded-xl" onClick={() => onEdit(goal)}>
              <Pencil className="w-4 h-4" />
            </Button>
            <Button variant="ghost" size="icon" aria-label={t('common.delete')} className="text-slate-400 dark:text-slate-500 h-9 w-9 rounded-xl" onClick={() => onDelete(goal.id)}>
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="w-full bg-slate-100 dark:bg-slate-700 rounded-full h-2.5 mb-2 overflow-hidden relative">
          {current < 0 ? (
            // Inverted red bar: anchored to the right, width proportional to how far below zero.
            <div
              className="absolute right-0 top-0 h-full rounded-full transition-all duration-700 bg-rose-500"
              style={{ width: `${Math.min(100, Math.abs(pct))}%` }}
              aria-label="Deficit"
            />
          ) : (
            <div
              className={`h-full rounded-full transition-all duration-700 ${achieved ? 'bg-emerald-500' : 'bg-indigo-500'}`}
              style={{ width: `${Math.max(0, pct)}%` }}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex items-baseline gap-1.5">
            <span className={`text-base font-extrabold ${achieved ? 'text-emerald-600 dark:text-emerald-400' : current < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
              {formatCurrency(current)}
            </span>
            <span className="text-xs font-bold text-slate-400 dark:text-slate-500">/ {formatCurrency(goal.targetAmount)}</span>
          </div>
          <span className={`text-xs font-extrabold px-2.5 py-1 rounded-lg ${achieved ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300' : current < 0 ? 'bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300' : 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300'}`}>
            {pct.toFixed(0)}%
          </span>
        </div>

        {!achieved && remaining > 0 && (
          <div className="flex flex-wrap justify-between items-center gap-x-3 gap-y-2 mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-700/60">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">{formatCurrency(remaining)} {t('planning.toGo')}</p>
            <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
              {monthlyNeeded && (
                <p className="text-xs font-bold text-slate-400 dark:text-slate-500">{formatCurrency(monthlyNeeded)}{t('planning.moNeeded')}</p>
              )}
              <Button size="sm" variant="secondary" className="h-8 px-3 text-xs" onClick={() => onContribute(goal)}>
                <Plus className="w-3.5 h-3.5" />{t('planning.addMoney')}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </Reorder.Item>
  );
}
