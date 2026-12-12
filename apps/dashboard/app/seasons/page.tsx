import { redirect } from 'next/navigation';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { requireMember } from '@/lib/require-member';
import { getSeasons } from '@/lib/season-render';
import { SeasonManager } from './SeasonManager';

export default async function SeasonsPage() {
  await requireMember();

  const result = await getSeasons();
  if (result.status === 'unauthenticated') redirect('/auth');
  if (result.status === 'ok') return <SeasonManager {...result.view} />;

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto min-h-svh max-w-4xl px-5 py-9 sm:px-8 sm:py-12"
    >
      <h1 className="text-3xl font-semibold">Seasons</h1>
      {result.status === 'forbidden' ? (
        <p className="mt-4 text-zinc-400">
          Season management is available to Team Admins and Mentors.
        </p>
      ) : (
        <Alert className="mt-8">
          <AlertTitle>Seasons could not be loaded</AlertTitle>
          <AlertDescription className="gap-3">
            <p>The season service is temporarily unavailable.</p>
            <Button asChild variant="outline" size="sm">
              <a href="/seasons">Try again</a>
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </main>
  );
}
