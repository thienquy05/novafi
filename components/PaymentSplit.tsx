'use client';
import { useId } from 'react';
import { AlertTriangle, Check, Plus, Wallet, X } from 'lucide-react';
import { CompactInput, CompactSelect } from '@/components/ui/CompactField';
import { useTranslation } from '@/lib/i18n/context';
import { newPaymentRow, resolvePayments, type PaymentRow } from '@/lib/paymentSplit';
import { cn, formatCurrency, generateId } from '@/lib/utils';

const LINK = 'hit-area inline-flex items-center gap-1.5 h-9 px-1 rounded-lg text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 focus-visible:outline-2 focus-visible:outline-indigo-500';

/**
 * "Pay with more than one account": a link under a form's account field that turns into
 * one line per account. The form hides its own account field while `rows` is set.
 * Read the result with `resolvePayments`; it can be saved when its `issue` is null.
 */
export function PaymentSplit({ rows, total, account, accounts, onChange, className }: {
  /** null = paid with one account. */
  rows: PaymentRow[] | null;
  total: number;
  /** The single account chosen so far: it becomes the first line. */
  account: string;
  accounts: { value: string; label: string }[];
  /** `account` is given when going back to a single one. */
  onChange: (rows: PaymentRow[] | null, account?: string) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const status = useId();
  if (!rows) {
    if (accounts.length < 2) return null;
    return (
      <div className={className}>
        <button type="button" className={LINK} onClick={() => onChange([newPaymentRow(generateId(), account), newPaymentRow(generateId())])}>
          <Wallet className="w-3.5 h-3.5 shrink-0" aria-hidden />{t('payment.start')}
        </button>
      </div>
    );
  }

  const { parts, left, issue } = resolvePayments(total, rows);
  const set = (id: string, patch: Partial<PaymentRow>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const wrong = issue === 'sum' || issue === 'same' || issue === 'zero';
  const message = issue === 'sum' ? t(left > 0 ? 'payment.left' : 'payment.over', { amount: formatCurrency(Math.abs(left)) })
    : issue ? t(`payment.issue_${issue}`)
    : t('payment.adds', { amount: formatCurrency(total) });

  return (
    <fieldset aria-describedby={status} className={cn('min-w-0 rounded-2xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-2.5', className)}>
      <legend className="sr-only">{t('payment.title')}</legend>
      <div className="flex items-center justify-between gap-2 pl-1">
        <span aria-hidden className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"><Wallet className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />{t('payment.title')}</span>
        <button type="button" className={LINK} onClick={() => onChange(null, rows.find((r) => r.account)?.account ?? '')}>{t('payment.one')}</button>
      </div>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={r.id} className="flex items-center gap-2">
            <CompactSelect
              className="flex-1" label={t('payment.account', { n: i + 1 })} value={r.account}
              // An account another line has can't be chosen twice.
              options={[...(r.account && accounts.some((a) => a.value === r.account) ? [] : [{ value: r.account, label: t('common.selectPlaceholder') }]), ...accounts.filter((a) => a.value === r.account || !rows.some((x) => x.account === a.value))]}
              onChange={(e) => set(r.id, { account: e.target.value })}
            />
            <CompactInput
              className="w-28 shrink-0" label={t('payment.amount')} type="number" inputMode="decimal" min="0" step="0.01"
              placeholder={parts[i].amount.toFixed(2)} value={r.amount} onChange={(e) => set(r.id, { amount: e.target.value })}
            />
            {rows.length > 2 && (
              <button type="button" aria-label={t('payment.remove', { n: i + 1 })} onClick={() => onChange(rows.filter((x) => x.id !== r.id))} className="hit-area shrink-0 grid place-items-center w-8 h-11 rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 focus-visible:outline-2 focus-visible:outline-indigo-500"><X className="w-4 h-4" /></button>
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 pl-1 pt-1">
        <p id={status} aria-live="polite" className={cn('flex items-center gap-1.5 min-h-9 text-xs font-bold', wrong ? 'text-rose-600 dark:text-rose-400' : issue ? 'text-slate-500 dark:text-slate-400' : 'text-emerald-700 dark:text-emerald-400')}>
          {wrong ? <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden /> : !issue && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden />}
          <span>{message}</span>
        </p>
        {rows.length < accounts.length && (
          <button type="button" className={LINK} onClick={() => onChange([...rows, newPaymentRow(generateId())])}><Plus className="w-3.5 h-3.5" aria-hidden />{t('payment.add')}</button>
        )}
      </div>
      <p className="pl-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">{t('payment.hint')}</p>
    </fieldset>
  );
}
