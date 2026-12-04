import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card } from './Card';

/**
 * The one "nothing here yet" layout: icon disc, title, short body and an
 * optional action, centred in a quiet tinted card. `size="sm"` is for a section
 * inside a page (Planning budgets/goals, Savings history); the default is for a
 * whole page that has no data yet. Errors use `LoadError`, not this.
 */
export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  size = 'md',
  className,
}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  body?: React.ReactNode;
  action?: React.ReactNode;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const sm = size === 'sm';
  return (
    <Card
      className={cn(
        'text-center bg-slate-50/80 dark:bg-slate-800/60 border-dashed border-slate-200 dark:border-slate-700 shadow-none',
        sm ? 'py-10 sm:py-12' : 'py-14 sm:py-16',
        className,
      )}
    >
      {Icon && (
        <div
          className={cn(
            'rounded-full bg-white dark:bg-slate-800 flex items-center justify-center mx-auto mb-4 shadow-sm border border-slate-100 dark:border-slate-700/60',
            sm ? 'w-14 h-14' : 'w-16 h-16',
          )}
        >
          <Icon className={cn('text-slate-400 dark:text-slate-500', sm ? 'w-7 h-7' : 'w-8 h-8')} />
        </div>
      )}
      <p className={cn('text-slate-900 dark:text-slate-100 font-bold wrap-anywhere', sm ? 'text-base' : 'text-lg')}>{title}</p>
      {body && (
        <p className="text-slate-500 dark:text-slate-400 font-medium text-sm mt-1 max-w-sm mx-auto wrap-anywhere">{body}</p>
      )}
      {action && <div className={cn('flex justify-center', sm ? 'mt-5' : 'mt-6')}>{action}</div>}
    </Card>
  );
}
