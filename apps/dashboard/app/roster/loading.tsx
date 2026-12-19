import { Skeleton } from '@/components/ui/skeleton';

export default function RosterLoading() {
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-6">
      <p role="status">Loading roster…</p>
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-72 w-full" />
    </main>
  );
}
