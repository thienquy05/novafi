import { PlanningSkeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return (
    <div className="page-shell max-w-5xl">
      <PlanningSkeleton />
    </div>
  );
}
