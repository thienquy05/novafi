'use client';
import { useState } from 'react';
import { AlertTriangle, Check, Pencil } from 'lucide-react';
import { BillCalculator, PersonDot } from '@/components/BillCalculator';
import { PaymentSplit } from '@/components/PaymentSplit';
import { SmartFill } from '@/components/SmartFill';
import { Button } from '@/components/ui/Button';
import { CompactInput, CompactSelect, Segmented } from '@/components/ui/CompactField';
import { amountText, calcBill, emptyBill, typedNumber, type Bill } from '@/lib/billSplit';
import { roundCents } from '@/lib/calculations';
import { defaultMyShare, fillShares, hasCustomShares, isRealPool, poolRemaining, shareKey, spendOtherShares, spendPayments, splitCents, type FundingSpend, type SpendInput } from '@/lib/funding';
import { newPaymentRow, paymentRows, resolvePayments, samePayments, type PaymentRow } from '@/lib/paymentSplit';
import { useTranslation } from '@/lib/i18n/context';
import type { BillFill } from '@/lib/smartFill';
import { cn, formatCurrency, formatDate, generateId, today } from '@/lib/utils';
import type { Funding } from '@/types';

// Record or edit one spending of a group tab. An open tab splits it Equally, by Amounts,
// or by Items + tax + tip; only the final amount per person is saved. A tab with fixed
// pledges and a real pool only need the user's own part.

type Mode = 'equal' | 'amounts' | 'items';
type Option = { value: string; label: string };

// The last tax rate of each tab, kept on this device only.
const TAX_KEY = 'nf_tab_tax_v1';
const taxRates = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(TAX_KEY) ?? '{}') ?? {}; } catch { return {}; } };
const rememberTax = (tab: string, rate: string) => { try { localStorage.setItem(TAX_KEY, JSON.stringify({ ...taxRates(), [tab]: rate })); } catch { /* storage off: just not remembered */ } };

const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function SpendForm({ tab, spend, accounts, categories, defaultAccount, saving, onSave, onClose }: {
  tab: Funding;
  /** The spending being edited; null = a new one. */
  spend: FundingSpend | null;
  accounts: Option[];
  categories: Option[];
  defaultAccount: string;
  saving: boolean;
  /** False = it could not be confirmed as saved. */
  onSave: (input: SpendInput) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const open = !!tab.autoSplit;
  // Everyone who can have a part. The user is always listed; when they aren't one of the tab's people their part starts at 0.
  const others = tab.participants.filter((p) => !p.isMe);
  const meIn = tab.participants.some((p) => p.isMe);
  const people = [{ id: 'me', name: t('funding.me'), inTab: meIn }, ...others.map((p) => ({ id: shareKey(p), name: p.name, inTab: true }))];
  const ids = people.map((p) => p.id);
  const equalShares = (amount: number) => {
    const mine = defaultMyShare(tab, amount);
    return [mine, ...splitCents(roundCents(amount - mine), others.length)];
  };
  const before = spend && open ? [spend.myShare, ...spendOtherShares(tab, spend.key, roundCents(spend.amount - spend.myShare))] : null;

  const [initial] = useState(() => ({
    amount: spend ? String(spend.amount) : '',
    account: spend?.chargedAccount || defaultAccount,
    category: spend ? (spend.category ?? 'Other') : (tab.defaultCategory || 'Other'),
    date: spend?.date ?? today(),
    note: spend?.description ?? '',
    mine: spend?.myShare ? String(spend.myShare) : '',
  }));
  const [amount, setAmount] = useState(initial.amount);
  const [account, setAccount] = useState(initial.account);
  // Paid with several accounts; null = just `account`.
  const [payments, setPayments] = useState<PaymentRow[] | null>(() => (spend?.payments ? paymentRows(spend.payments, generateId) : null));
  const [category, setCategory] = useState(initial.category);
  const [date, setDate] = useState(initial.date);
  const [note, setNote] = useState(initial.note);
  const [mine, setMine] = useState(initial.mine); // fixed-pledge tabs and real pools
  const [mode, setMode] = useState<Mode>(before && !same(before, equalShares(spend!.amount)) ? 'amounts' : 'equal');
  const noAmounts = () => Object.fromEntries(people.map((p) => [p.id, p.inTab ? '' : '0']));
  const [amounts, setAmounts] = useState<Record<string, string>>(() => (before ? Object.fromEntries(ids.map((id, i) => [id, String(before[i])])) : noAmounts()));
  const [bill, setBill] = useState<Bill>(() => emptyBill(people.filter((p) => p.inTab).map((p) => p.id)));
  const [needsTax, setNeedsTax] = useState(false);
  const [lastTax] = useState(() => (open ? taxRates()[tab.id] : undefined));
  const [details, setDetails] = useState(!initial.account || !!spend?.payments);
  const [failed, setFailed] = useState(false);

  // ── Who pays what ──
  const typed = roundCents(typedNumber(amount));
  const result = calcBill(bill, ids);
  const billTotal = result.total;
  const total = open && mode === 'items' ? typed || billTotal : typed;
  const parts = fillShares(typed, ids.map((id) => (amounts[id]?.trim() ? roundCents(typedNumber(amounts[id])) : null)));
  const shares = !open ? [] : mode === 'equal' ? equalShares(typed) : mode === 'amounts' ? parts.shares : result.rows.map((r) => r.total);
  const left = mode === 'amounts' ? parts.left : mode === 'items' ? roundCents(total - billTotal) : 0;

  let problem = '';
  if (open && total > 0) {
    if (mode === 'items' && result.unassigned > 0) problem = t('bill.unassigned', { amount: formatCurrency(result.unassigned) });
    else if (mode === 'items' && result.error) problem = t('bill.discountOver');
    else if (mode === 'items' && needsTax && !bill.tax && !bill.taxIncluded) problem = t('bill.taxMissing');
    else if (left) problem = t(mode === 'items' ? (left > 0 ? 'bill.itemsShort' : 'bill.itemsOver') : (left > 0 ? 'bill.left' : 'bill.over'), { amount: formatCurrency(Math.abs(left)), items: formatCurrency(billTotal) });
  } else if (open && mode === 'items' && result.unassigned > 0) problem = t('bill.unassigned', { amount: formatCurrency(result.unassigned) });
  const paid = payments ? resolvePayments(total, payments) : null;
  const canSave = !saving && total > 0 && (paid ? !paid.issue : !!account) && !!date && !problem;

  async function save() {
    if (!canSave) return;
    const myPart = open ? shares[0] : Math.min(roundCents(typedNumber(mine)), total);
    const partsChanged = open && (!before || !same(before, shares));
    if (spend && !partsChanged && total === spend.amount && myPart === spend.myShare && samePayments(paid?.parts ?? [{ account, amount: total }], spendPayments(spend)) && category === initial.category && date === initial.date && note.trim() === initial.note.trim()) {
      onClose(); // nothing changed: write nothing
      return;
    }
    setFailed(false);
    // A new equal spending needs no parts of its own; an edited one keeps its own unless they changed.
    const own = open && (spend ? partsChanged && (mode !== 'equal' || hasCustomShares(tab, spend.key)) : mode !== 'equal');
    const ok = await onSave({
      amount: total, mine: myPart, account: paid?.parts[0].account ?? account, ...(paid ? { payments: paid.parts } : {}), category, date,
      description: note.trim() || t('funding.spendDefault', { desc: tab.description }),
      ...(own ? { otherShares: shares.slice(1) } : {}),
    });
    if (!ok) { setFailed(true); return; }
    if (open && mode === 'items' && bill.taxUnit === '%' && typedNumber(bill.tax)) rememberTax(tab.id, bill.tax);
  }

  function fillBill(b: BillFill) {
    const meId = tab.participants.find((p) => p.isMe);
    const idOf = (id: string) => (meId && id === shareKey(meId) ? 'me' : id);
    // The amount and the split are one reading: nothing of an earlier bill may stay behind.
    setAmount(b.amount);
    setMode(b.mode);
    setAmounts({ ...noAmounts(), ...Object.fromEntries(Object.entries(b.amounts).map(([id, x]) => [idOf(id), x])) });
    const { lines, ...rest } = b.bill;
    setBill({ ...rest, lines: lines.length ? lines.map((l) => ({ ...l, id: generateId(), people: l.people.map(idOf) })) : emptyBill(people.filter((p) => p.inTab).map((p) => p.id)).lines });
    setNeedsTax(b.needsTax);
    if (b.description) setNote(b.description);
    if (b.payments) {
      setPayments(b.payments.map((p) => newPaymentRow(generateId(), accounts.some((a) => a.value === p.account) ? p.account : '', p.amount)));
      setDetails(true); // what each one paid must be in view
    } else if (b.account && accounts.some((a) => a.value === b.account)) { setAccount(b.account); setPayments(null); }
    if (b.category) setCategory(b.category);
    if (b.date) setDate(b.date);
  }

  const amountField = (
    <CompactInput
      label={open && mode === 'items' ? t('bill.receiptTotal') : t('funding.amount')}
      type="text" inputMode="decimal" placeholder={mode === 'items' && billTotal > 0 ? billTotal.toFixed(2) : '0.00'}
      value={amount} onChange={(e) => setAmount(amountText(e.target.value))} inputClassName="text-xl font-extrabold"
    />
  );
  const noteField = <CompactInput label={t('funding.noteOptional')} placeholder={t('funding.notePlaceholder')} value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} />;
  const accountField = <CompactSelect label={t('funding.chargeFrom')} value={account} options={account ? accounts : [{ value: '', label: t('common.selectPlaceholder') }, ...accounts]} onChange={(e) => setAccount(e.target.value)} />;
  const splitField = <PaymentSplit className="col-span-2" rows={payments} total={total} account={account} accounts={accounts} onChange={(rows, one) => { setPayments(rows); if (one !== undefined) setAccount(one); }} />;
  const categoryField = <CompactSelect label={t('funding.spendCategory')} value={category} options={categories.some((c) => c.value === category) ? categories : [...categories, { value: category, label: category }]} onChange={(e) => setCategory(e.target.value)} />;
  const dateField = <CompactInput label={t('funding.date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />;
  const labelOf = (list: Option[], value: string) => list.find((x) => x.value === value)?.label ?? value;

  const footer = (
    <div className="sticky bottom-0 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700/60 -mx-6 sm:-mx-8 px-6 sm:px-8 py-3">
      {failed && <p role="alert" className="mb-2 text-xs font-bold text-rose-600 dark:text-rose-400">{t('bill.saveFailed')}</p>}
      {open && total > 0 && (
        <p aria-live="polite" className={cn('mb-2 flex flex-wrap items-center gap-x-1.5 text-xs font-bold', problem ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400')}>
          {problem ? <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden /> : <Check className="w-3.5 h-3.5 shrink-0" aria-hidden />}
          <span>{problem || t('bill.adds', { amount: formatCurrency(total) })}</span>
          {mode === 'items' && typed > 0 && left !== 0 && billTotal > 0 && !result.unassigned && (
            <button type="button" onClick={() => setAmount('')} className="h-8 underline underline-offset-2">{t('bill.useItems', { amount: formatCurrency(billTotal) })}</button>
          )}
        </p>
      )}
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={onClose}>{t('common.cancel')}</Button>
        <Button className="flex-1 shadow-sm" onClick={() => void save()} disabled={!canSave}>{saving ? t('common.saving') : spend ? t('common.save') : t('funding.recordSpend')}</Button>
      </div>
    </div>
  );

  if (!open) {
    const real = isRealPool(tab);
    // The accounts the pool will owe: not its own.
    const charged = (paid?.parts.map((p) => p.account) ?? [account]).filter((a) => a && a !== tab.poolAccountId).map((a) => labelOf(accounts, a)).join(', ');
    return (
      <>
        <div className="space-y-2.5 pt-1 pb-3">
          <p className="ml-1 text-xs font-bold text-slate-500 dark:text-slate-400">{t('funding.spendingFrom', { desc: tab.description, remaining: formatCurrency(poolRemaining(tab)) })}</p>
          <div className="grid grid-cols-2 gap-2.5">
            {amountField}
            <CompactInput label={t('funding.myShare')} type="text" inputMode="decimal" placeholder="0.00" value={mine} onChange={(e) => setMine(amountText(e.target.value))} />
          </div>
          {!real && tab.participants.length > 1 && (
            <button type="button" onClick={() => { if (typed > 0) setMine(String(roundCents(typed / tab.participants.length))); }} className="h-9 px-2 text-xs font-bold text-indigo-600 dark:text-indigo-400 rounded-xl focus-visible:outline-2 focus-visible:outline-indigo-500">{t('funding.splitEqually', { n: tab.participants.length })}</button>
          )}
          <p className="ml-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">{t('funding.myShareHint')}</p>
          {!payments && accountField}
          {splitField}
          {real && charged && <p className="ml-1 text-xs font-medium text-amber-700 dark:text-amber-400">{t('funding.owedBackHint', { account: charged, pool: labelOf(accounts, tab.poolAccountId ?? '') })}</p>}
          <div className="grid grid-cols-2 gap-2.5">{categoryField}{dateField}</div>
          {noteField}
        </div>
        {footer}
      </>
    );
  }

  return (
    <div className="pt-1">
      <SmartFill tab={tab.id} onBill={fillBill} placeholder={t('bill.placeholder')}>
        <div className="space-y-2 pb-2">
          <div className="grid grid-cols-2 gap-2">{amountField}{noteField}</div>
          {details ? (
            <div className="grid grid-cols-2 gap-2.5">{!payments && accountField}{categoryField}<div className={payments ? undefined : 'col-span-2'}>{dateField}</div>{splitField}</div>
          ) : (
            <button type="button" onClick={() => setDetails(true)} aria-label={t('bill.editDetails')} className="hit-area w-full h-8 px-3.5 flex items-center gap-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-xs font-bold text-slate-600 dark:text-slate-300 focus-visible:outline-2 focus-visible:outline-indigo-500">
              <span className="min-w-0 truncate">{payments ? payments.map((p) => labelOf(accounts, p.account)).join(' + ') : labelOf(accounts, account)}</span>
              <span className="shrink-0">· {labelOf(categories, category)} · {date === today() ? t('bill.today') : formatDate(date)}</span>
              <Pencil className="w-3.5 h-3.5 ml-auto shrink-0 text-slate-400" aria-hidden />
            </button>
          )}
          <Segmented
            label={t('bill.how')} value={mode} onChange={setMode}
            options={[{ value: 'equal', label: t('bill.equal') }, { value: 'amounts', label: t('bill.amounts') }, { value: 'items', label: t('bill.items') }]}
          />
          {mode === 'items' ? (
            <BillCalculator people={people} bill={bill} result={result} onChange={setBill} needsTax={needsTax} lastTax={lastTax} />
          ) : (
            <>
              <ul className="rounded-2xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700">
                {people.map((p, i) => (mode === 'equal' && !p.inTab ? null : (
                  <li key={p.id} className="flex items-center gap-2.5 h-11 px-2.5">
                    <PersonDot name={p.name} index={i} />
                    {mode === 'equal' ? (
                      <>
                        <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-700 dark:text-slate-200">{p.name}</span>
                        <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{formatCurrency(shares[i])}</span>
                      </>
                    ) : (
                      <>
                        <label htmlFor={`part-${p.id}`} className="min-w-0 flex-1 truncate text-sm font-bold text-slate-700 dark:text-slate-200">{p.name}</label>
                        <input
                          id={`part-${p.id}`} inputMode="decimal" placeholder={parts.shares[i].toFixed(2)} value={amounts[p.id] ?? ''}
                          onChange={(e) => setAmounts({ ...amounts, [p.id]: amountText(e.target.value) })}
                          className="h-11 w-28 min-w-0 bg-transparent text-right text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 placeholder:font-medium placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus-visible:underline"
                        />
                      </>
                    )}
                  </li>
                )))}
              </ul>
              {mode === 'amounts' && <p className="ml-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">{t('bill.amountsHint')}</p>}
            </>
          )}
        </div>
        {footer}
      </SmartFill>
    </div>
  );
}
