import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export default function DashboardLoading() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-7xl space-y-6 px-5 py-9 sm:px-8 sm:py-12"
    >
      <div role="status" aria-label="Loading dashboard" aria-busy="true" className="sr-only">
        Loading your dashboard…
      </div>
      <div aria-hidden="true" className="space-y-6">
        <Skeleton className="h-10 w-full max-w-80" />
        <Skeleton className="h-36 w-full rounded-xl" />
        <div className="grid gap-4 md:grid-cols-3">
          {['meeting', 'outreach', 'total'].map((key) => (
            <Card key={key}>
              <CardHeader>
                <Skeleton className="h-4 w-28" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-20" />
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="grid gap-6 xl:grid-cols-3">
          <Skeleton className="h-72 rounded-xl xl:col-span-2" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </div>
    </main>
  );
}
