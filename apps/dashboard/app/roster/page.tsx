import Link from 'next/link';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { typographyVariants } from '@/components/ui/typography';
import { getEligibilityAdminData } from '@/lib/eligibility-admin';
import { requireMember } from '@/lib/require-member';
import { getRosterView, type RosterView } from '@/lib/roster';
import { RosterTable } from './RosterTable';

async function loadEligibility(view: RosterView) {
  if (!view.canManage || !view.season || view.season.readOnly || view.selectedSeasonId) return null;
  const roster = await getEligibilityAdminData('roster', view.season.id);
  if (!roster) return null;
  return new Map(
    roster.members.map(({ userId, eligibility, noMeetings }) => [
      userId,
      { ...eligibility, noMeetings },
    ]),
  );
}

export const metadata = { title: 'Roster | Basecamp' };

export default async function RosterPage({
  searchParams,
}: {
  searchParams: Promise<{ seasonId?: string }>;
}) {
  const { session } = await requireMember();
  const params = await searchParams;
  const parsedSeasonId = params.seasonId ? Number(params.seasonId) : undefined;
  const seasonId =
    parsedSeasonId && Number.isSafeInteger(parsedSeasonId) ? parsedSeasonId : undefined;
  const view = await getRosterView(seasonId);

  // A failed historical lookup can leave the current roster in the response.
  if (!view || (seasonId && view.canManage && view.selectedSeasonId !== seasonId)) {
    return (
      <main id="main-content" tabIndex={-1} className="dashboard-page min-h-svh">
        <h1 className={typographyVariants({ variant: 'h2' })}>Roster</h1>
        <Alert className="mt-6">
          <AlertTitle>
            {seasonId
              ? "That season's roster could not be loaded"
              : 'The roster could not be loaded'}
          </AlertTitle>
          <AlertDescription>
            {seasonId
              ? 'Reload to try again, or go back to the current season.'
              : 'Reload to try again.'}
          </AlertDescription>
        </Alert>
        <div className="mt-4 flex gap-3">
          <Button asChild>
            <Link href={seasonId ? `/roster?seasonId=${seasonId}` : '/roster'}>Reload roster</Link>
          </Button>
          <Button asChild variant="outline">
            {seasonId ? (
              <Link href="/roster">Current season</Link>
            ) : (
              <Link href="/">Dashboard</Link>
            )}
          </Button>
        </div>
      </main>
    );
  }

  const eligibilityByUser = await loadEligibility(view);
  const ownMember = view.ownMember
    ? { ...view.ownMember, name: session.user.name, image: session.user.image ?? null }
    : null;
  return (
    <RosterTable
      {...view}
      ownMember={ownMember}
      viewerId={session.user.id}
      eligibilityByUser={eligibilityByUser}
      impersonatorId={session.canImpersonate ? session.user.id : undefined}
    />
  );
}
