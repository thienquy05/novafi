'use client';
import Link from 'next/link';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { RefreshCw, BarChart3, TrendingUp, TrendingDown, DollarSign, Calendar, Download, Printer, X, Share } from 'lucide-react';
import { LoadError } from '@/components/ui/LoadError';
import { PageHeader } from '@/components/ui/PageHeader';
import { NovaTip } from '@/components/NovaTip';
import { PullToRefresh } from '@/components/PullToRefresh';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ExpandableCard } from '@/components/ui/ExpandableCard';
import { FitText } from '@/components/ui/FitText';
import { formatCurrency, zonedNow, monthShort } from '@/lib/utils';
import { mergePaymentSplits } from '@/lib/paymentSplit';
import { reportToCsv, reportToHtml, type ReportExportData } from '@/lib/report-export';
import type { Transaction, Budget } from '@/types';
import { calcSpendingPace, calcRolloverDeficit, normalizeMonthlyBudget, calcSavingsRate } from '@/lib/calculations';
import { SpendingPaceWidget } from '../dashboard/SpendingPaceWidget';
import { useTranslation } from '@/lib/i18n/context';
import { motion, useReducedMotion } from 'framer-motion';
import { peekCache, ensureResources } from '@/lib/client/store';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { dynamicChart } from '@/lib/dynamicChart';

// Recharts loads lazily so it stays out of the reports route's first-load JS.
const MonthlyComparisonChart = dynamicChart(() => import('./MonthlyComparisonChart'));
const TopMerchantsChart = dynamicChart(() => import('./TopMerchantsChart'));

const CATEGORY_COLORS: Record<string, string> = {
  Food: '#f59e0b', Grocery: '#10b981', Entertainment: '#8b5cf6',
  Bills: '#ef4444', Shopping: '#06b6d4', Transportation: '#6366f1',
  Health: '#ec4899', Transfer: '#64748b', Other: '#94a3b8',
};
const DEFAULT_COLOR = '#6366f1';

export default function ReportsPage() {
  const { t } = useTranslation();
  const [transactions, setTransactions] = useState<Transaction[]>(() => peekCache(['transactions'])?.transactions ?? []);
  const [budgets, setBudgets] = useState<Budget[]>(() => peekCache(['budgets'])?.budgets ?? []);
  const [budgetRollover, setBudgetRollover] = useState(() => peekCache(['settings'])?.settings?.budgetRollover === true);
  const [loading, setLoading] = useState(() => peekCache(['transactions', 'budgets', 'settings']) === null);
  const [error, setError] = useState(false);
  const [selectedYear, setSelectedYear] = useState(() => zonedNow().getFullYear());
  // HTML of the printable report while its preview is open (null = closed).
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const previewFrame = useRef<HTMLIFrameElement>(null);
  const reduced = useReducedMotion();

  const load = useCallback(async (force = false) => {
    setError(false);
    try {
      // One /api/batch round trip instead of three separate Sheets reads;
      // served from the client cache when fresh (no skeleton on revisit).
      const { transactions, budgets, settings } = await ensureResources(['transactions', 'budgets', 'settings'], { force });
      setTransactions(transactions);
      setBudgets(budgets);
      setBudgetRollover(settings?.budgetRollover === true);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useAutoRefresh(() => load(true));

  // Derive available years (memoized so it only recalculates when transactions change)
  const years = useMemo(() => {
    const y = [...new Set(transactions.map((tx) => Number(tx.date.slice(0, 4))))]
      .filter((year) => Number.isInteger(year) && year > 1000)
      .sort((a, b) => b - a);
    if (y.length === 0) y.push(zonedNow().getFullYear());
    return y;
  }, [transactions]);

  // All derived data in a single pass over the selected year's transactions
  const reportData = useMemo(() => {
    const yearStr = String(selectedYear);
    const monthTotals: Array<{ income: number; expenses: number }> =
      Array.from({ length: 12 }, () => ({ income: 0, expenses: 0 }));
    const categorySpend: Record<string, number> = {};
    const merchantSpend: Record<string, { total: number; count: number }> = {};
    let yearIncome = 0, yearExpense = 0;

    for (const tx of mergePaymentSplits(transactions)) {
      if (!tx.date.startsWith(yearStr)) continue;
      const monthIdx = Number(tx.date.slice(5, 7)) - 1;
      if (tx.type === 'income') {
        monthTotals[monthIdx].income += tx.amount;
        yearIncome += tx.amount;
      } else if (tx.type === 'expense') {
        monthTotals[monthIdx].expenses += tx.amount;
        yearExpense += tx.amount;
        categorySpend[tx.category] = (categorySpend[tx.category] ?? 0) + tx.amount;
        if (tx.description) {
          const key = tx.description.toLowerCase().trim();
          if (!merchantSpend[key]) merchantSpend[key] = { total: 0, count: 0 };
          merchantSpend[key].total += tx.amount;
          merchantSpend[key].count += 1;
        }
      }
    }

    // Localized month labels (nf_lang cookie) so charts read naturally in Vietnamese.
    const monthlyData = Array.from({ length: 12 }, (_, i) => ({ month: monthShort(i), ...monthTotals[i] }));
    const categoryData = Object.entries(categorySpend)
      .sort((a, b) => b[1] - a[1])
      .map(([name, value]) => ({ name, value }));
    const topMerchants = Object.entries(merchantSpend)
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 10)
      .map(([name, { total, count }]) => ({ name, total, count }));

    const yearSavings = yearIncome - yearExpense;
    // Shared helper (clamps at 0) so the yearly rate can never disagree in kind
    // with the dashboard's savings-rate concept.
    const savingsRate = calcSavingsRate(yearIncome, yearExpense);

    const monthsWithData = monthlyData.filter((m) => m.income > 0 || m.expenses > 0);
    const bestSavingsMonth = monthsWithData.length > 0
      ? monthsWithData.reduce((best, m) => (m.income - m.expenses) > (best.income - best.expenses) ? m : best, monthsWithData[0])
      : null;
    const highestSpendMonth = monthsWithData.length > 0
      ? monthsWithData.reduce((worst, m) => m.expenses > worst.expenses ? m : worst, monthsWithData[0])
      : null;

    return { yearIncome, yearExpense, yearSavings, savingsRate, monthlyData, categoryData, topMerchants, bestSavingsMonth, highestSpendMonth };
  }, [transactions, selectedYear]);

  const { yearIncome, yearExpense, yearSavings, savingsRate, monthlyData, categoryData, topMerchants, bestSavingsMonth, highestSpendMonth } = reportData;

  // Spending pace — always reflects the current month regardless of selected year
  const { spendingPace, paceDaysLeft } = useMemo(() => {
    // TZ-aware "now" (nf_tz cookie) so the pace month matches the dashboard.
    const now = zonedNow();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const daysElapsed = now.getDate();
    const categorySpend: Record<string, number> = {};
    const prevCategorySpend: Record<string, number> = {};
    for (const tx of transactions) {
      if (tx.type !== 'expense') continue;
      if (tx.date.startsWith(monthKey)) {
        categorySpend[tx.category] = (categorySpend[tx.category] ?? 0) + tx.amount;
      } else if (tx.date.startsWith(prevMonthKey)) {
        prevCategorySpend[tx.category] = (prevCategorySpend[tx.category] ?? 0) + tx.amount;
      }
    }
    // When rollover is on, carry last month's overspend per category into the
    // pace so an already-over rolled-over budget no longer reads "on track".
    const rolloverDeficit: Record<string, number> = {};
    if (budgetRollover) {
      for (const b of budgets) {
        const monthly = normalizeMonthlyBudget(b.amount, b.period);
        rolloverDeficit[b.category] = calcRolloverDeficit(monthly, prevCategorySpend[b.category] ?? 0);
      }
    }
    return {
      spendingPace: calcSpendingPace(budgets, categorySpend, daysElapsed, daysInMonth, rolloverDeficit),
      paceDaysLeft: daysInMonth - daysElapsed,
    };
  }, [transactions, budgets, budgetRollover]);

  const exportData: ReportExportData = { year: selectedYear, yearIncome, yearExpense, yearSavings, savingsRate, monthlyData, categoryData, topMerchants };
  const noData = yearIncome === 0 && yearExpense === 0;

  function handleExportCsv() {
    const csv = reportToCsv(exportData);
    // Leading BOM so Excel reads UTF-8 (localized category names) correctly.
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `novafi-report-${selectedYear}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportPdf() {
    const html = reportToHtml(exportData, {
      title: t('reports.annualReport'),
      generatedOn: t('reports.generatedOn'),
      totalIncome: t('reports.totalIncome'),
      totalSpent: t('reports.totalSpent'),
      netSaved: t('reports.netSaved'),
      savingsRate: t('reports.savingsRate'),
      monthlyBreakdown: t('reports.monthlyBreakdown'),
      month: t('reports.tableMonth'),
      income: t('reports.tableIncome'),
      spent: t('reports.tableSpent'),
      saved: t('reports.tableSaved'),
      total: t('reports.tableTotal'),
      spendingByCategory: t('reports.spendingByCategory'),
      category: t('reports.exportCategory'),
      amount: t('reports.exportAmount'),
      share: t('reports.exportShare'),
      topMerchants: t('reports.topMerchants'),
      merchant: t('reports.exportMerchant'),
      visits: t('reports.exportVisits'),
    });
    // Show the report in a full-screen preview first. Printing a hidden zero-size
    // iframe does nothing in an iPhone home-screen app, so the user gets a visible
    // page with Print and Share buttons (iOS's share sheet also offers Print/Save).
    setPreviewHtml(html);
  }

  function handlePrintPreview() {
    try {
      const win = previewFrame.current?.contentWindow;
      if (win) { win.focus(); win.print(); } else window.print();
    } catch {
      window.print();
    }
  }

  async function handleSharePreview() {
    if (!previewHtml) return;
    const file = new File([previewHtml], `novafi-report-${selectedYear}.html`, { type: 'text/html' });
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `${t('reports.annualReport')} ${selectedYear}` });
      } catch {
        // Cancelled by the user, or sharing failed — the preview stays open.
      }
      return;
    }
    // No file sharing (most desktops) — save the report file instead.
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="page-shell max-w-5xl space-y-6 sm:space-y-8">
      <PullToRefresh onRefresh={() => load(true)} />
      <PageHeader
        icon={BarChart3}
        tone="indigo"
        title={t('reports.title')}
        subtitle={t('reports.subtitle')}
        action={
          // One compact toolbar row (year · export · refresh), all 44px tall.
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-11 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-sm">
              {years.map((y) => (
                <button
                  key={y}
                  onClick={() => setSelectedYear(y)}
                  aria-pressed={selectedYear === y}
                  className={`px-4 h-full text-sm font-bold transition-colors duration-150 ${selectedYear === y ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'}`}
                >
                  {y}
                </button>
              ))}
            </div>
            <Button variant="secondary" onClick={handleExportCsv} disabled={noData} className="h-11 px-3.5 sm:px-4" title={t('reports.exportCsv')} aria-label={t('reports.exportCsv')}>
              <Download className="w-4 h-4" /><span className="hidden sm:inline">CSV</span>
            </Button>
            <Button variant="secondary" onClick={handleExportPdf} disabled={noData} className="h-11 px-3.5 sm:px-4" title={t('reports.exportPdf')} aria-label={t('reports.exportPdf')}>
              <Printer className="w-4 h-4" /><span className="hidden sm:inline">PDF</span>
            </Button>
            <Button variant="secondary" onClick={() => load(true)} className="h-11 px-3.5" title={t('common.refresh')} aria-label={t('common.refresh')}>
              <RefreshCw className="w-4 h-4" />
            </Button>
          </div>
        }
      />
      <NovaTip page="reports" />

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => <div key={i} className="h-24 rounded-3xl shimmer" />)}
        </div>
      ) : error ? (
        <LoadError title={t('reports.errorTitle')} onRetry={() => load(true)} />
      ) : (
        <>
          {/* Summary stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="border-emerald-100 dark:border-emerald-800/50 min-w-0">
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/30"><TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /></div>
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{t('reports.totalIncome')}</p>
              </div>
              <FitText maxSize={24} minSize={13} className="font-extrabold text-emerald-600 dark:text-emerald-400">{formatCurrency(yearIncome)}</FitText>
            </Card>
            <Card className="border-rose-100 dark:border-rose-800/50 min-w-0">
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-900/30"><TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" /></div>
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{t('reports.totalSpent')}</p>
              </div>
              <FitText maxSize={24} minSize={13} className="font-extrabold text-rose-600 dark:text-rose-400">{formatCurrency(yearExpense)}</FitText>
            </Card>
            <Card className={`min-w-0 ${yearSavings >= 0 ? 'border-indigo-100 dark:border-indigo-800/50' : 'border-rose-100 dark:border-rose-800/50'}`}>
              <div className="flex items-center gap-3 mb-2">
                <div className={`p-2 rounded-xl ${yearSavings >= 0 ? 'bg-indigo-50 dark:bg-indigo-900/30' : 'bg-rose-50 dark:bg-rose-900/30'}`}><DollarSign className={`w-4 h-4 ${yearSavings >= 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-rose-600 dark:text-rose-400'}`} /></div>
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{t('reports.netSaved')}</p>
              </div>
              <FitText maxSize={24} minSize={13} className={`font-extrabold ${yearSavings >= 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-rose-600 dark:text-rose-400'}`}>{formatCurrency(yearSavings)}</FitText>
            </Card>
            <Card className="min-w-0">
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-900/30"><BarChart3 className="w-4 h-4 text-purple-600 dark:text-purple-400" /></div>
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{t('reports.savingsRate')}</p>
              </div>
              <FitText maxSize={24} minSize={13} className={`font-extrabold ${savingsRate >= 20 ? 'text-emerald-600 dark:text-emerald-400' : savingsRate >= 10 ? 'text-indigo-600 dark:text-indigo-400' : 'text-rose-600 dark:text-rose-400'}`}>{`${savingsRate.toFixed(1)}%`}</FitText>
            </Card>
          </div>

          {/* Highlights */}
          {(bestSavingsMonth || highestSpendMonth) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {bestSavingsMonth && (
                <div className="flex items-center gap-4 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-100 dark:border-emerald-800/50">
                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800 shadow-sm"><Calendar className="w-5 h-5 text-emerald-600 dark:text-emerald-400" /></div>
                  <div>
                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">{t('reports.bestSavingsMonth')}</p>
                    <p className="text-base font-extrabold text-emerald-900">{bestSavingsMonth.month} · {formatCurrency(bestSavingsMonth.income - bestSavingsMonth.expenses)} {t('reports.saved')}</p>
                  </div>
                </div>
              )}
              {highestSpendMonth && (
                <div className="flex items-center gap-4 p-4 rounded-2xl bg-rose-50 dark:bg-rose-900/30 border border-rose-100 dark:border-rose-800/50">
                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800 shadow-sm"><Calendar className="w-5 h-5 text-rose-600 dark:text-rose-400" /></div>
                  <div>
                    <p className="text-xs font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider">{t('reports.highestSpendMonth')}</p>
                    <p className="text-base font-extrabold text-rose-900">{highestSpendMonth.month} · {formatCurrency(highestSpendMonth.expenses)} {t('reports.spent')}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Spending pace (current month) */}
          {spendingPace.length > 0 && (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-100 dark:border-amber-800/50">
                    <TrendingUp className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  </div>
                  <div>
                    <CardTitle>{t('dashboard.spendingPace')}</CardTitle>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">{t('dashboard.spendingPaceSubtitle')}</p>
                  </div>
                </div>
              </CardHeader>
              <div className="mt-4">
                <SpendingPaceWidget data={spendingPace} daysLeft={paceDaysLeft} />
              </div>
            </Card>
          )}

          {/* Monthly cash flow chart */}
          <Card>
            <CardHeader>
              <CardTitle>{t('reports.monthlyCashFlow', { year: selectedYear })}</CardTitle>
            </CardHeader>
            <figure className="h-64 w-full mt-4" role="img" aria-label={t('reports.monthlyCashFlow', { year: selectedYear })}>
              <MonthlyComparisonChart data={monthlyData} year={selectedYear} />
            </figure>
            <table className="sr-only">
              <caption>{t('reports.monthlyCashFlow', { year: selectedYear })}</caption>
              <thead><tr><th scope="col">{t('common.month')}</th><th scope="col">{t('common.income')}</th><th scope="col">{t('common.expenses')}</th></tr></thead>
              <tbody>
                {monthlyData.map((m) => (
                  <tr key={m.month}><th scope="row">{m.month}</th><td>{formatCurrency(m.income)}</td><td>{formatCurrency(m.expenses)}</td></tr>
                ))}
              </tbody>
            </table>
          </Card>

          {/* Category breakdown + Top merchants */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card>
              <CardHeader><CardTitle>{t('reports.spendingByCategory')}</CardTitle></CardHeader>
              {categoryData.length === 0 ? (
                <p className="text-slate-400 dark:text-slate-500 font-medium text-sm py-8 text-center">{t('reports.noExpenseData', { year: selectedYear })}</p>
              ) : (
                <div className="mt-4 space-y-3 max-h-72 overflow-y-auto hide-scrollbar pr-1">
                  {categoryData.map((c) => {
                    const pct = yearExpense > 0 ? (c.value / yearExpense) * 100 : 0;
                    // Tap a category to open that year's transactions in it.
                    return (
                      <Link
                        key={c.name}
                        href={`/transactions?${new URLSearchParams({ from: `${selectedYear}-01-01`, to: `${selectedYear}-12-31`, category: c.name, type: 'expense' })}`}
                        className="block rounded-xl -mx-2 px-2 py-1 hover:bg-slate-50 dark:hover:bg-slate-700/40 transition-colors"
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: CATEGORY_COLORS[c.name] ?? DEFAULT_COLOR }} />
                            <span className="text-sm font-bold text-slate-800 dark:text-slate-200">{c.name}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-400 dark:text-slate-500">{pct.toFixed(0)}%</span>
                            <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100 min-w-20 text-right whitespace-nowrap tabular-nums">{formatCurrency(c.value)}</span>
                          </div>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-slate-700 rounded-full h-1.5 overflow-hidden">
                          <motion.div
                            className="h-full rounded-full"
                            initial={{ width: 0 }}
                            animate={{ width: `${pct}%` }}
                            transition={{ duration: reduced ? 0 : 0.7, ease: 'easeOut' }}
                            style={{ backgroundColor: CATEGORY_COLORS[c.name] ?? DEFAULT_COLOR }}
                          />
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader><CardTitle>{t('reports.topMerchants')}</CardTitle></CardHeader>
              {topMerchants.length === 0 ? (
                <p className="text-slate-400 dark:text-slate-500 font-medium text-sm py-8 text-center">{t('reports.noMerchantData', { year: selectedYear })}</p>
              ) : (
                <figure
                  className="w-full mt-4"
                  style={{ height: Math.max(160, topMerchants.length * 38) }}
                  role="img"
                  aria-label={t('reports.topMerchants')}
                >
                  <TopMerchantsChart data={topMerchants} />
                </figure>
              )}
            </Card>
          </div>

          {/* Monthly table */}
          <ExpandableCard title={t('reports.monthlyBreakdown')}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-700/60">
                    <th className="text-left py-2 px-3 text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{t('reports.tableMonth')}</th>
                    <th className="text-right py-2 px-3 text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">{t('reports.tableIncome')}</th>
                    <th className="text-right py-2 px-3 text-xs font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider">{t('reports.tableSpent')}</th>
                    <th className="text-right py-2 px-3 text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">{t('reports.tableSaved')}</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyData.map((m) => {
                    const saved = m.income - m.expenses;
                    const hasData = m.income > 0 || m.expenses > 0;
                    return (
                      <tr key={m.month} className={`border-b border-slate-50 dark:border-slate-700/60 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors ${!hasData ? 'opacity-30' : ''}`}>
                        <td className="py-2.5 px-3 font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">{m.month}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{m.income > 0 ? formatCurrency(m.income) : '—'}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">{m.expenses > 0 ? formatCurrency(m.expenses) : '—'}</td>
                        <td className={`py-2.5 px-3 text-right font-extrabold whitespace-nowrap ${!hasData ? 'text-slate-300 dark:text-slate-600' : saved >= 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {hasData ? formatCurrency(saved) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-700/50">
                    <td className="py-2.5 px-3 font-extrabold text-slate-900 dark:text-slate-100 whitespace-nowrap">{t('reports.tableTotal')}</td>
                    <td className="py-2.5 px-3 text-right font-extrabold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">{formatCurrency(yearIncome)}</td>
                    <td className="py-2.5 px-3 text-right font-extrabold text-rose-700 dark:text-rose-300 whitespace-nowrap">{formatCurrency(yearExpense)}</td>
                    <td className={`py-2.5 px-3 text-right font-extrabold whitespace-nowrap ${yearSavings >= 0 ? 'text-indigo-700 dark:text-indigo-300' : 'text-rose-700 dark:text-rose-300'}`}>{formatCurrency(yearSavings)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </ExpandableCard>
        </>
      )}

      {/* Printable report preview — full screen, above the nav. */}
      {previewHtml !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('reports.previewTitle')}
          className="fixed inset-0 z-[100] flex flex-col bg-slate-100 dark:bg-slate-900"
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
            <Button variant="secondary" onClick={() => setPreviewHtml(null)} title={t('common.close')} aria-label={t('common.close')}>
              <X className="w-4 h-4" />
            </Button>
            <p className="flex-1 min-w-0 text-sm font-bold text-slate-900 dark:text-slate-100 wrap-anywhere">{t('reports.previewTitle')} · {selectedYear}</p>
            <Button variant="secondary" onClick={handleSharePreview} title={t('reports.share')} aria-label={t('reports.share')}>
              <Share className="w-4 h-4" /><span className="hidden sm:inline">{t('reports.share')}</span>
            </Button>
            <Button onClick={handlePrintPreview} title={t('reports.print')}>
              <Printer className="w-4 h-4" /><span>{t('reports.print')}</span>
            </Button>
          </div>
          <iframe
            ref={previewFrame}
            srcDoc={previewHtml}
            title={t('reports.previewTitle')}
            className="flex-1 w-full border-0 bg-white"
          />
        </div>
      )}
    </div>
  );
}
