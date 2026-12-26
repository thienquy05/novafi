'use client';
import { useState } from 'react';
import { ChevronDown, Plus, Trash2, UserPlus } from 'lucide-react';
import { CompactInput } from '@/components/ui/CompactField';
import { amountText, type Bill, type BillLine, type BillResult, type Unit } from '@/lib/billSplit';
import { useTranslation } from '@/lib/i18n/context';
import { cn, formatCurrency, generateId } from '@/lib/utils';

// Items + tax + tip, one short row per item. Starts with one row per person, so typing
// each person's subtotal is enough; shared items are added with a tap. Holds no money
// maths: lib/billSplit.ts works out `result` and the parent decides what to save.

export type BillPerson = { id: string; name: string };

const TONES = ['bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200', 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-200', 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200', 'bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-200', 'bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-200', 'bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-200'];

export function PersonDot({ name, index, className }: { name: string; index: number; className?: string }) {
  return <span aria-hidden className={cn('h-7 w-7 shrink-0 flex items-center justify-center rounded-full text-[11px] font-extrabold ring-2 ring-white dark:ring-slate-800', TONES[index % TONES.length], className)}>{[...name.trim()].slice(0, 2).join('')}</span>;
}

const ROW_INPUT = 'h-11 min-w-0 bg-transparent text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none';

/** $ / % switch at the right end of a compact field. */
function UnitButton({ unit, label, onChange }: { unit: Unit; label: string; onChange: (u: Unit) => void }) {
  return (
    <button type="button" aria-label={label} onClick={() => onChange(unit === '%' ? '$' : '%')} className="absolute right-0 inset-y-0 w-14 flex items-center justify-center rounded-r-2xl focus-visible:outline-2 focus-visible:outline-indigo-500">
      <span className="flex rounded-lg bg-slate-200/70 dark:bg-slate-700 p-0.5 text-[11px] font-extrabold" aria-hidden>
        {(['%', '$'] as const).map((u) => <span key={u} className={cn('px-1.5 py-0.5 rounded-md', u === unit ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-300' : 'text-slate-500 dark:text-slate-400')}>{u}</span>)}
      </span>
    </button>
  );
}

export function BillCalculator({ people, bill, result, onChange, needsTax, lastTax }: {
  people: BillPerson[];
  bill: Bill;
  result: BillResult;
  onChange: (bill: Bill) => void;
  /** Tax was mentioned without a rate: ask for it on the field. */
  needsTax?: boolean;
  /** The rate used last time here, offered with one tap. */
  lastTax?: string;
}) {
  const { t } = useTranslation();
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const showMore = more || !!bill.discount || !!bill.fee || bill.taxIncluded || bill.tipAfterTax;
  const set = (change: Partial<Bill>) => onChange({ ...bill, ...change });
  const setLine = (id: string, change: Partial<BillLine>) => set({ lines: bill.lines.map((l) => (l.id === id ? { ...l, ...change } : l)) });
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '';

  function addItem() {
    const id = generateId();
    set({ lines: [...bill.lines, { id, label: '', price: '', people: people.map((p) => p.id), taxRate: '' }] });
    setOpenLine(id);
  }

  return (
    <div className="space-y-2">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700">
        {bill.lines.map((line) => {
          const who = people.filter((p) => line.people.includes(p.id));
          const label = line.label || (who.length === 1 ? who[0].name : t('bill.item'));
          const lost = !who.length && Number(line.price) > 0;
          return (
            <div key={line.id}>
              <div className="flex items-center gap-1 pr-3">
                <button
                  type="button"
                  aria-expanded={openLine === line.id}
                  aria-label={t('bill.whoHad', { item: label, people: who.map((p) => p.name).join(', ') || t('bill.nobody') })}
                  onClick={() => setOpenLine(openLine === line.id ? null : line.id)}
                  className="min-h-11 min-w-11 pl-2 shrink-0 flex items-center -space-x-2 rounded-xl focus-visible:outline-2 focus-visible:outline-indigo-500"
                >
                  {who.slice(0, who.length > 3 ? 2 : 3).map((p) => <PersonDot key={p.id} name={p.name} index={people.indexOf(p)} />)}
                  {who.length > 3 && <PersonDot name={`+${who.length - 2}`} index={0} />}
                  {!who.length && <span className={cn('h-7 w-7 flex items-center justify-center rounded-full', lost ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/60 dark:text-rose-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-700')}><UserPlus className="w-3.5 h-3.5" aria-hidden /></span>}
                  <ChevronDown className={cn('!ml-0.5 w-3 h-3 text-slate-400 transition-transform', openLine === line.id && 'rotate-180')} aria-hidden />
                </button>
                <input aria-label={t('bill.itemName')} placeholder={who.length === 1 ? who[0].name : t('bill.item')} value={line.label} maxLength={60} onChange={(e) => setLine(line.id, { label: e.target.value })} className={cn(ROW_INPUT, 'flex-1 pl-1 text-ellipsis', who.length === 1 && 'placeholder:text-slate-600 dark:placeholder:text-slate-300')} />
                {line.taxRate && bill.taxUnit === '%' && <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{t('bill.taxTag', { rate: line.taxRate })}</span>}
                <input aria-label={t('bill.priceOf', { item: label })} inputMode="decimal" placeholder="0.00" value={line.price} onChange={(e) => setLine(line.id, { price: amountText(e.target.value) })} className={cn(ROW_INPUT, 'w-20 text-right font-bold tabular-nums')} />
              </div>
              {openLine === line.id && (
                <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2.5">
                  {people.map((p, i) => {
                    const on = line.people.includes(p.id);
                    return (
                      <button key={p.id} type="button" aria-pressed={on} onClick={() => setLine(line.id, { people: on ? line.people.filter((x) => x !== p.id) : [...line.people, p.id] })}
                        className={cn('h-9 pl-1 pr-3 max-w-full flex items-center gap-1.5 rounded-full border text-xs font-bold focus-visible:outline-2 focus-visible:outline-indigo-500', on ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-200' : 'border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-400')}>
                        <PersonDot name={p.name} index={i} className={on ? '' : 'opacity-40'} /><span className="truncate">{p.name}</span>
                      </button>
                    );
                  })}
                  {bill.taxUnit === '%' && (
                    <label className="h-9 px-3 flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-600 text-xs font-bold text-slate-500 dark:text-slate-400 focus-within:border-indigo-500">
                      {t('bill.ownTax')}
                      <input inputMode="decimal" placeholder={bill.tax || '0'} value={line.taxRate} onChange={(e) => setLine(line.id, { taxRate: amountText(e.target.value) })} className="w-10 h-9 bg-transparent text-right text-base text-slate-900 dark:text-slate-100 focus:outline-none" />%
                    </label>
                  )}
                  <button type="button" aria-label={t('bill.removeItem', { item: label })} onClick={() => set({ lines: bill.lines.filter((l) => l.id !== line.id) })} className="h-9 w-9 ml-auto flex items-center justify-center rounded-full text-slate-400 hover:text-rose-600 focus-visible:outline-2 focus-visible:outline-indigo-500"><Trash2 className="w-4 h-4" aria-hidden /></button>
                </div>
              )}
            </div>
          );
        })}
        <div className="flex items-center gap-x-4 px-3 text-xs font-bold text-indigo-600 dark:text-indigo-400">
          <button type="button" onClick={addItem} className="hit-area h-9 flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-indigo-500"><Plus className="w-3.5 h-3.5" aria-hidden />{t('bill.addShared')}</button>
          {lastTax && !bill.tax && bill.taxUnit === '%' && <button type="button" onClick={() => set({ tax: lastTax })} className="hit-area h-9 focus-visible:outline-2 focus-visible:outline-indigo-500">{t('bill.lastTax', { rate: lastTax })}</button>}
          {!showMore && <button type="button" onClick={() => setMore(true)} className="hit-area h-9 ml-auto truncate focus-visible:outline-2 focus-visible:outline-indigo-500">{t('bill.more')}</button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <CompactInput label={t('bill.tax')} error={needsTax && !bill.tax && !bill.taxIncluded ? t('bill.taxMissing') : undefined} inputMode="decimal" placeholder="0" value={bill.tax} onChange={(e) => set({ tax: amountText(e.target.value) })} inputClassName="pr-14">
          <UnitButton unit={bill.taxUnit} label={t('bill.unitTax', { unit: bill.taxUnit })} onChange={(taxUnit) => set({ taxUnit })} />
        </CompactInput>
        <CompactInput label={t(bill.tipUnit === '%' ? (bill.tipAfterTax ? 'bill.tipAfter' : 'bill.tipBefore') : 'bill.tip')} inputMode="decimal" placeholder="0" value={bill.tip} onChange={(e) => set({ tip: amountText(e.target.value) })} inputClassName="pr-14">
          <UnitButton unit={bill.tipUnit} label={t('bill.unitTip', { unit: bill.tipUnit })} onChange={(tipUnit) => set({ tipUnit })} />
        </CompactInput>
        {showMore && (
          <>
            <CompactInput label={t('bill.discount')} error={result.error ? t('bill.discountOver') : undefined} inputMode="decimal" placeholder="0" value={bill.discount} onChange={(e) => set({ discount: amountText(e.target.value) })} inputClassName="pr-14">
              <UnitButton unit={bill.discountUnit} label={t('bill.unitDiscount', { unit: bill.discountUnit })} onChange={(discountUnit) => set({ discountUnit })} />
            </CompactInput>
            <CompactInput label={t('bill.fee')} inputMode="decimal" placeholder="0" value={bill.fee} onChange={(e) => set({ fee: amountText(e.target.value) })} />
          </>
        )}
      </div>
      {showMore && (
        <div className="flex flex-wrap items-center gap-x-4 ml-1 text-xs font-bold text-slate-600 dark:text-slate-300">
          <label className="min-h-9 flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={bill.taxIncluded} onChange={(e) => { setMore(true); set({ taxIncluded: e.target.checked }); }} />{t('bill.taxIncluded')}</label>
          {bill.tipUnit === '%' && <label className="min-h-9 flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={bill.tipAfterTax} onChange={(e) => { setMore(true); set({ tipAfterTax: e.target.checked }); }} />{t('bill.tipOnTax')}</label>}
        </div>
      )}

      {result.total > 0 && (
        <ul aria-label={t('bill.each')} className="px-1 space-y-0.5 text-[13px] tabular-nums">
          {result.rows.map((r) => (
            <li key={r.id} className="flex items-baseline gap-2">
              <span className="min-w-0 truncate font-bold text-slate-700 dark:text-slate-200">{nameOf(r.id)}</span>
              <span className="min-w-0 flex-1 text-right text-[11px] text-slate-500 dark:text-slate-400">
                {r.total > 0 && [t('bill.partItems', { x: r.items.toFixed(2) }), r.other && `${r.other > 0 ? '+' : '−'} ${t('bill.partOther', { x: Math.abs(r.other).toFixed(2) })}`, r.tax && `+ ${t('bill.partTax', { x: r.tax.toFixed(2) })}`, r.tip && `+ ${t('bill.partTip', { x: r.tip.toFixed(2) })}`].filter(Boolean).join(' ')}
              </span>
              <span className="font-extrabold text-slate-900 dark:text-white">{formatCurrency(r.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
