import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import type { AttendanceOverview } from '@/lib/attendance';

export function SeasonProgress({ overview }: { overview: AttendanceOverview | null }) {
  const required = overview?.requirements?.outreach;
  const credited = overview?.hours.outreach;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Season outreach progress</CardTitle>
        <CardDescription>{overview?.season?.name ?? 'Current season'}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {credited === undefined ? (
          <p>Progress could not be loaded.</p>
        ) : (
          <>
            <p>
              {required
                ? `${credited} of ${required} hours credited`
                : `${credited} hours credited`}
            </p>
            {required && (
              <Progress
                value={Math.min(100, (credited / required) * 100)}
                aria-label="Season outreach progress"
                aria-valuetext={`${credited} of ${required} hours`}
              />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
