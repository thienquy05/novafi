'use client';
import { useState, useEffect, useId } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { SmartFill, askText } from '@/components/SmartFill';
import { clearFill, mergeFill, type FillAsk, type FillForm } from '@/lib/smartFill';
import { generateId, today, formatCurrency, parseTagInput } from '@/lib/utils';
import { evaluatePaymentSafety, isOverdraftAssessable } from '@/lib/calculations';
import type { Account, Bill, Transaction } from '@/types';
import { useCategories } from '@/hooks/useCategories';
import { useTranslation } from '@/lib/i18n/context';
import { Haptics } from '@/lib/haptics';
import { useToast } from '@/lib/toast';

// A function, so the date is today's when the form opens — not when the app was loaded.
// The category starts empty: the user (or Smart Fill) picks one, never a silent "Food".
const emptyForm = () => ({
  date: today(),
  description: '',
  amount: '',
  type: 'expense' as Transaction['type'],
  category: '',
  account: '',
  toAccount: '',
  tags: '',
});

type QuickAddVariant = 'header' | 'fab' | 'sidebar' | 'navFab';

export function QuickAddTransaction({ accounts: accountsProp, bills: billsProp, variant = 'header' }: { accounts?: Account[]; bills?: Bill[]; variant?: QuickAddVariant }) {
  const router = useRouter();
  const amountId = useId();
  const { t } = useTranslation();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // Fields still holding a Smart Fill value, and what it couldn't find.
  const [filled, setFilled] = useState<ReadonlySet<string>>(new Set());
  const [asks, setAsks] = useState<FillAsk[]>([]);
  const [accounts, setAccounts] = useState<Account[]>(accountsProp ?? []);
  const [bills, setBills] = useState<Bill[]>(billsProp ?? []);
  const { expenseCategories, incomeCategories } = useCategories();

  // Keep in sync when a parent supplies accounts (e.g. dashboard server data).
  useEffect(() => { if (accountsProp) setAccounts(accountsProp); }, [accountsProp]);
  useEffect(() => { if (billsProp) setBills(billsProp); }, [billsProp]);

  // Persistent nav usage (sidebar / bottom bar) gets no accounts prop — fetch
  // them lazily the first time the modal is opened. The nav stays mounted across
  // navigations, so this runs at most once per session (like useBadges). Bills are
  // fetched alongside so the low-balance safeguard can warn before a payment.
  useEffect(() => {
    if (!open || accountsProp || accounts.length > 0) return;
    fetch('/api/accounts')
      .then((r) => r.json())
      .then((data: Account[]) => setAccounts(data))
      .catch(() => {});
  }, [open, accountsProp, accounts.length]);

  useEffect(() => {
    if (!open || billsProp || bills.length > 0) return;
    fetch('/api/bills')
      .then((r) => r.json())
      .then((data: Bill[]) => setBills(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, [open, billsProp, bills.length]);

  const categories = form.type === 'expense' ? expenseCategories : incomeCategories;

  // Payment safeguard: for a spend leaving the selected account (an expense, or
  // the FROM side of a transfer), check whether it would breach that account's
  // safety line once upcoming bills are accounted for. Covers every assessable
  // account — deposit accounts (overdraft / below buffer) and credit cards with a
  // limit (over the credit limit) — so the warning fires however the spend is
  // entered, matching the dashboard prediction alert.
  const safety = (() => {
    if (form.type === 'income') return null;
    const amount = parseFloat(form.amount) || 0;
    if (!form.account || amount <= 0) return null;
    const account = accounts.find((a) => a.id === form.account);
    if (!account || !isOverdraftAssessable(account)) return null;
    const result = evaluatePaymentSafety({ account, amount, bills });
    return result.status === 'ok' ? null : result;
  })();

  function handleTypeChange(type: Transaction['type']) {
    if (type === form.type) return;
    setForm((f) => ({ ...f, type, category: '' }));
  }

  /** The user typed or chose this one: Smart Fill no longer owns it. */
  function edit(field: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [field]: value }));
    if (filled.has(field)) setFilled(new Set([...filled].filter((x) => x !== field)));
  }

  function handleFill(fill: FillForm, missing: FillAsk[]) {
    const next = mergeFill(form, fill, filled, today());
    setForm(next.form);
    setFilled(next.filled);
    setAsks(missing);
  }

  function handleCards() {
    setForm(clearFill(form, filled, today()));
    setFilled(new Set());
    setAsks([]);
  }

  /** "Which account?" under a field Smart Fill couldn't find, until it has a value. */
  const missingText = (field: 'amount' | 'category' | 'account' | 'toAccount') => {
    const ask = form[field] ? undefined : asks.find((a) => a.field === (field === 'toAccount' ? 'to' : field));
    return ask && (field !== 'category' || form.type !== 'transfer') ? askText(t, ask, form.type === 'transfer') : undefined;
  };
  const amountMissing = missingText('amount');

  function handleOpen() {
    setForm(emptyForm());
    setOpen(true);
  }

  function handleClose() {
    setOpen(false);
    setForm(emptyForm());
    setFilled(new Set());
    setAsks([]);
    setSaveFailed(false);
  }

  const canSave = !saving && parseFloat(form.amount) > 0 && !!form.account && !!form.date && (form.type === 'transfer' ? !!form.toAccount : !!form.category);

  async function handleSave() {
    if (!canSave) return;
    setSaving(true);
    setSaveFailed(false);
    const tx: Transaction = {
      id: generateId(),
      date: form.date,
      description: form.description,
      amount: parseFloat(form.amount) || 0,
      type: form.type,
      category: form.type === 'transfer' ? 'Transfer' : form.category,
      account: form.account,
      toAccount: form.type === 'transfer' ? form.toAccount : undefined,
      createdAt: new Date().toISOString(),
      tags: parseTagInput(form.tags),
    };

    try {
      const res = await fetch('/api/transactions', {
        method: 'POST',
        body: JSON.stringify(tx),
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) throw new Error();
      Haptics.success();
      // Undo deletes the row again (the API also reverses its balance effects).
      toast(t('transactions.toastAdded'), 'success', {
        label: t('common.undo'),
        onClick: () => {
          fetch('/api/transactions', { method: 'DELETE', body: JSON.stringify({ id: tx.id }), headers: { 'Content-Type': 'application/json' } })
            .then((r) => {
              if (!r.ok) throw new Error();
              toast(t('transactions.toastUndone'), 'success');
              router.refresh();
            })
            .catch(() => toast(t('transactions.toastFailedUndo'), 'error'));
        },
      });
      // Badge/notification invalidation is handled by the global write-guard in
      // lib/client/store (fires on every successful API write).
    } catch {
      // Keep everything typed. The row may still have been written before the error, so say so.
      setSaveFailed(true);
      setSaving(false);
      return;
    }
    handleClose();
    setSaving(false);
    router.refresh();
  }

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          onClick={handleOpen}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm transition-colors duration-150 tap-highlight-none"
        >
          <Plus className="w-4 h-4" />
          {t('quickAdd.quickAddBtn')}
        </button>
      ) : variant === 'navFab' ? (
        <button
          onClick={handleOpen}
          aria-label={t('quickAdd.quickAddBtn')}
          className="flex items-center justify-center w-14 h-14 -mt-7 shrink-0 rounded-full bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white shadow-[0_6px_20px_rgba(79,70,229,0.45)] transition-all duration-150 tap-highlight-none"
        >
          <Plus className="w-7 h-7" />
        </button>
      ) : variant === 'fab' ? (
        <Button
          onClick={() => { Haptics.light(); handleOpen(); }}
          size="icon"
          aria-label={t('quickAdd.quickAddBtn')}
          className="h-14 w-14 rounded-full shadow-[0_8px_30px_rgb(79,70,229,0.3)] bg-indigo-600 hover:bg-indigo-700 text-white"
        >
          <Plus className="w-6 h-6" />
        </Button>
      ) : (
        <Button onClick={handleOpen} size="md" className="hidden md:flex">
          <Plus className="w-4 h-4" />
          {t('quickAdd.quickAddBtn')}
        </Button>
      )}

      <Modal open={open} onClose={handleClose} title={t('quickAdd.title')}>
        <div className="space-y-4 pt-1 pb-4">
          <SmartFill onForm={handleFill} onCards={handleCards} onSaved={() => router.refresh()} />

          {/* Expense / Income / Transfer toggle */}
          <div className="flex p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-700">
            {(['expense', 'income', 'transfer'] as const).map((tp) => (
              <button
                key={tp}
                type="button"
                aria-pressed={form.type === tp}
                onClick={() => handleTypeChange(tp)}
                className={`flex-1 py-2.5 text-sm font-bold rounded-xl transition-all duration-200 ${
                  form.type === tp
                    ? tp === 'expense'
                      ? 'bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 shadow-sm'
                      : tp === 'income'
                        ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                        : 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                {tp === 'expense' ? t('quickAdd.expenseLabel') : tp === 'income' ? t('quickAdd.incomeLabel') : t('common.transfer')}
              </button>
            ))}
          </div>

          {/* Amount */}
          <div>
            <label htmlFor={amountId} className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1.5">
              {t('quickAdd.amountLabel')}
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-4 text-2xl font-bold text-slate-400 dark:text-slate-500 pointer-events-none select-none">$</span>
              <input
                id={amountId}
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={form.amount}
                onChange={(e) => edit('amount', e.target.value)}
                className="w-full pl-10 pr-4 py-3.5 text-2xl font-extrabold text-slate-900 dark:text-slate-100 placeholder-slate-300 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
              />
            </div>
            {amountMissing && <p className="mt-1.5 ml-1 text-xs font-bold text-rose-500 dark:text-rose-400">{amountMissing}</p>}
          </div>

          {/* Date + Description */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={t('common.date')}
              type="date"
              value={form.date}
              onChange={(e) => edit('date', e.target.value)}
            />
            <Input
              label={t('common.description')}
              placeholder={t('transactions.phDescription')}
              value={form.description}
              onChange={(e) => edit('description', e.target.value)}
            />
          </div>

          <div>
            <Input
              label={t('transactions.tags')}
              placeholder={t('transactions.tagsPlaceholder')}
              value={form.tags}
              autoComplete="off"
              onChange={(e) => edit('tags', e.target.value)}
            />
            <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500 mt-1">{t('transactions.tagsHint')}</p>
          </div>

          {/* Category + Account (or From/To for transfers) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {form.type !== 'transfer' && (
              <Select
                label={t('common.category')}
                value={form.category}
                options={[{ value: '', label: t('common.selectPlaceholder') }, ...categories.map((c) => ({ value: c, label: c }))]}
                error={missingText('category')}
                onChange={(e) => edit('category', e.target.value)}
              />
            )}
            <Select
              label={form.type === 'transfer' ? t('transactions.fromAccount') : t('common.account')}
              value={form.account}
              error={missingText('account')}
              options={[
                { value: '', label: t('common.selectPlaceholder') },
                ...accounts.filter((a) => a.type !== 'pool').map((a) => ({ value: a.id, label: a.type === 'credit' || a.type === 'loan' ? t('quickAdd.optionOwed', { name: a.name, amount: formatCurrency(a.balance) }) : `${a.name} (${formatCurrency(a.balance)})` })),
              ]}
              onChange={(e) => edit('account', e.target.value)}
            />
            {form.type === 'transfer' && (
              <Select
                label={t('transactions.toAccount')}
                value={form.toAccount}
                error={missingText('toAccount')}
                options={[
                  { value: '', label: t('common.selectPlaceholder') },
                  ...accounts.filter((a) => a.id !== form.account && a.type !== 'pool').map((a) => ({ value: a.id, label: a.type === 'credit' || a.type === 'loan' ? t('quickAdd.optionPayOff', { name: a.name, amount: formatCurrency(a.balance) }) : `${a.name} (${formatCurrency(a.balance)})` })),
                ]}
                onChange={(e) => edit('toAccount', e.target.value)}
              />
            )}
          </div>

          {form.type === 'transfer' && form.toAccount && (() => {
            const toAcc = accounts.find((a) => a.id === form.toAccount);
            const isDebt = toAcc?.type === 'credit' || toAcc?.type === 'loan';
            const amt = parseFloat(form.amount) || 0;
            if (!toAcc || !amt) return null;
            return (
              <div className="text-sm text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-1">
                {isDebt ? <><p className="text-blue-600 dark:text-blue-400 font-bold text-xs">{t('quickAdd.creditPayoff')}</p><p className="font-medium text-xs">{t('quickAdd.balanceAfter')} <span className="text-slate-900 dark:text-slate-100 font-bold">{t('quickAdd.owedAmount', { amount: formatCurrency(Math.max(0, toAcc.balance - amt)) })}</span></p></> : <><p className="text-blue-600 dark:text-blue-400 font-bold text-xs">{t('quickAdd.transferPreview')}</p><p className="font-medium text-xs">{t('quickAdd.accountAfter', { name: toAcc.name })} <span className="text-slate-900 dark:text-slate-100 font-bold">{formatCurrency(toAcc.balance + amt)}</span></p></>}
              </div>
            );
          })()}

          {/* Payment safeguard — warns before the spend overdraws a deposit
              account, eats into the buffer you set, or runs a credit card past
              its limit. `severe` (overdraft / over-limit) shows red, a buffer dip
              shows amber. */}
          {safety && (() => {
            const severe = safety.status === 'overdraft' || safety.status === 'overLimit';
            const title =
              safety.status === 'overdraft' ? t('quickAdd.safeguardOverdraftTitle')
              : safety.status === 'overLimit' ? t('quickAdd.safeguardOverLimitTitle')
              : t('quickAdd.safeguardBufferTitle');
            const detail = safety.kind === 'credit'
              ? (safety.upcomingTotal > 0
                  ? t('quickAdd.safeguardCreditDetailWithBills', { projected: formatCurrency(safety.projectedBalance), limit: formatCurrency(safety.threshold), bills: formatCurrency(safety.upcomingTotal) })
                  : t('quickAdd.safeguardCreditDetail', { projected: formatCurrency(safety.projectedBalance), limit: formatCurrency(safety.threshold) }))
              : (safety.upcomingTotal > 0
                  ? t('quickAdd.safeguardDetailWithBills', { projected: formatCurrency(safety.projectedBalance), bills: formatCurrency(safety.upcomingTotal) })
                  : t('quickAdd.safeguardDetail', { projected: formatCurrency(safety.projectedBalance) }));
            return (
              <div className={`flex items-start gap-3 px-4 py-3 rounded-2xl border ${
                severe
                  ? 'bg-rose-50 dark:bg-rose-900/30 border-rose-200 dark:border-rose-800/50'
                  : 'bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800/50'
              }`}>
                <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${severe ? 'text-rose-500 dark:text-rose-400' : 'text-amber-500 dark:text-amber-400'}`} />
                <div className="min-w-0">
                  <p className={`text-sm font-bold ${severe ? 'text-rose-700 dark:text-rose-300' : 'text-amber-700 dark:text-amber-300'}`}>
                    {title}
                  </p>
                  <p className={`text-xs font-medium mt-0.5 ${severe ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {detail}
                    {safety.status === 'belowBuffer' ? ` ${t('quickAdd.safeguardBufferNote', { buffer: formatCurrency(safety.threshold) })}` : ''}
                  </p>
                </div>
              </div>
            );
          })()}
        </div>

        <div className="sticky bottom-0 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700/60 -mx-6 sm:-mx-8 px-6 sm:px-8 py-4">
          {saveFailed && <p role="alert" className="mb-3 text-xs font-bold text-rose-600 dark:text-rose-400">{t('quickAdd.saveFailed')}</p>}
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={handleClose}>
              {t('common.cancel')}
            </Button>
            <Button
              className="flex-1"
              onClick={handleSave}
              disabled={!canSave}
            >
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
