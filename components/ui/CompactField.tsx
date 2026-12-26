'use client';
import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

// Fields with the label inside the box, for pop-ups that should fit one phone screen.
// The whole box is the control, so it stays an easy tap target. `error` takes the label's
// place, so a missing field never makes the form longer.

type Shell = { label: string; error?: string; /** Smart Fill put this value here. */ filled?: boolean; className?: string };

const BOX = 'relative min-w-0 h-14 rounded-2xl border bg-slate-50/50 dark:bg-slate-900/50 shadow-sm transition-[border-color,box-shadow] duration-150 focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/10 dark:focus-within:border-indigo-400';
const CONTROL = 'absolute inset-0 h-full w-full min-w-0 appearance-none rounded-2xl bg-transparent px-3.5 pt-5 text-base font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none text-ellipsis';

function Box({ label, error, filled, className, id, children }: Shell & { id: string; children: ReactNode }) {
  return (
    <div className={cn(BOX, error ? 'border-rose-500' : filled ? 'border-indigo-300 dark:border-indigo-600' : 'border-slate-200 dark:border-slate-700', className)}>
      {children}
      <label htmlFor={id} className={cn('pointer-events-none absolute left-3.5 right-3 top-1.5 flex items-center gap-1 text-[11px] font-bold leading-4', error ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400')}>
        <span className="truncate">{error || label}</span>
        {filled && !error && <Sparkles className="w-3 h-3 shrink-0 text-indigo-500 dark:text-indigo-400" aria-hidden />}
      </label>
    </div>
  );
}

export function CompactInput({ label, error, filled, className, inputClassName, children, ...props }: Shell & { inputClassName?: string; /** A small control on the right. */ children?: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'className'>) {
  const auto = useId();
  const id = props.id ?? auto;
  return (
    <Box label={label} error={error} filled={filled} className={className} id={id}>
      <input id={id} aria-invalid={error ? true : undefined} className={cn(CONTROL, props.type === 'date' && 'text-left [&::-webkit-date-and-time-value]:text-left', inputClassName)} {...props} />
      {children}
    </Box>
  );
}

export function CompactSelect({ label, error, filled, className, options, ...props }: Shell & { options: { value: string; label: string }[] } & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'>) {
  const auto = useId();
  const id = props.id ?? auto;
  return (
    <Box label={label} error={error} filled={filled} className={className} id={id}>
      <select id={id} aria-invalid={error ? true : undefined} className={cn(CONTROL, 'pr-8 dark:[&>option]:bg-slate-800')} {...props}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden />
    </Box>
  );
}

/** Two to four choices in one row. */
export function Segmented<V extends string>({ value, options, onChange, label }: { value: V; options: { value: V; label: string; tone?: string }[]; onChange: (v: V) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex p-1 rounded-2xl bg-slate-100 dark:bg-slate-700">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn('hit-area min-w-0 flex-1 h-9 px-2 truncate text-sm font-bold rounded-xl transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-indigo-500',
            value === o.value ? cn('bg-white dark:bg-slate-800 shadow-sm', o.tone ?? 'text-indigo-600 dark:text-indigo-400') : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
