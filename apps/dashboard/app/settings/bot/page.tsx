import { getBotStatus } from '@/lib/bot-settings';
import { requireMember } from '@/lib/require-member';
import { BotSettings } from './BotSettings';

export default async function BotSettingsPage() {
  await requireMember();

  const status = await getBotStatus();
  return (
    <div className="min-h-svh bg-background">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-5xl space-y-8 px-5 py-9 sm:px-8 sm:py-12"
      >
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Discord bot settings</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            Manage the interactive bot connection for this Basecamp installation.
          </p>
        </div>
        {status ? (
          <BotSettings initialStatus={status} />
        ) : (
          <section className="rounded-xl border bg-card p-6" aria-labelledby="unavailable-heading">
            <h2 id="unavailable-heading" className="font-medium">
              Settings unavailable
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              You may not have permission to manage Discord settings, or the service could not be
              reached. Contact a Team Admin if you need access.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
