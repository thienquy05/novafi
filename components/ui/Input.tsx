'use client';
import { cn } from '@/lib/utils';
import { InputHTMLAttributes, forwardRef, useId } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, id, ...props }, ref) => {
    // Always link the label to the field (screen readers + tap-the-label focus);
    // most callers don't pass an id.
    const autoId = useId();
    const fieldId = id ?? autoId;
    return (
      <div className="flex flex-col gap-1.5 min-w-0">
        {label && (
          <label htmlFor={fieldId} className="text-sm font-bold text-slate-700 dark:text-slate-300 ml-1">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={fieldId}
          className={cn(
            'h-12 w-full rounded-2xl border border-slate-200 bg-slate-50/50 px-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-800 transition-[border-color,background-color,box-shadow] duration-150 shadow-sm',
            // iPhone Safari draws date/time fields at their own (wider) size and
            // ignores w-full, which made forms slide sideways. appearance-none +
            // min-w-0 make them fit the column like any other field.
            (props.type === 'date' || props.type === 'time' || props.type === 'datetime-local' || props.type === 'month') &&
              'min-w-0 appearance-none text-left [&::-webkit-date-and-time-value]:text-left',
            error && 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/20',
            className
          )}
          {...props}
        />
        {error && <p className="text-xs text-rose-500 dark:text-rose-400 font-bold ml-1">{error}</p>}
      </div>
    );
  }
);
Input.displayName = 'Input';