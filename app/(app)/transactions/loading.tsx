import { TransactionsSkeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return (
    <div className="page-shell max-w-5xl space-y-6 sm:space-y-8">
      <TransactionsSkeleton />
    </div>
  );
}
