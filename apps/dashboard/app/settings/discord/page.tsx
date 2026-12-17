import { Suspense, use } from 'react';
import { getAdmissionSettings } from '@/lib/admission';
import { getBotStatus } from '@/lib/bot-settings';
import { getDiscordOAuthSettings } from '@/lib/discord-oauth';
import { requireMember } from '@/lib/require-member';
import { getSeasons } from '@/lib/seasons';
import { BotSettings } from './BotSettings';
import { OAuthSettings } from './OAuthSettings';
import { ServerForm } from './ServerForm';

export const metadata = { title: 'Discord | Basecamp' };

export default async function DiscordPage() {
  const { session } = await requireMember();
  const access = await getSeasons();
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-8">
      <h1 className="text-3xl font-semibold tracking-tight">Discord</h1>
      {access.status === 'ok' && access.view.canManage ? (
        <DiscordSettings impersonating={Boolean(session.session.impersonatedBy)} />
      ) : (
        <p role="alert">
          {access.status === 'unavailable'
            ? 'Discord settings are unavailable. Try again later.'
            : 'Only Team Admins can manage Discord settings.'}
        </p>
      )}
    </main>
  );
}

function DiscordSettings({ impersonating }: { impersonating: boolean }) {
  const admission = impersonating ? null : getAdmissionSettings();
  const oauth = impersonating ? null : getDiscordOAuthSettings();
  const bot = getBotStatus();
  return (
    <>
      <section aria-labelledby="sign-in-heading" className="space-y-4">
        <h2 id="sign-in-heading" className="text-xl font-semibold">
          Sign-in
        </h2>
        {oauth && (
          <Suspense fallback={<p role="status">Loading OAuth credentials…</p>}>
            <OAuthSection data={oauth} />
          </Suspense>
        )}
        {admission ? (
          <Suspense fallback={<p role="status">Loading sign-in settings…</p>}>
            <SignInSection data={admission} />
          </Suspense>
        ) : (
          <p>Stop impersonating to manage Discord sign-in.</p>
        )}
      </section>
      <section aria-labelledby="bot-heading" className="space-y-4">
        <h2 id="bot-heading" className="text-xl font-semibold">
          Bot
        </h2>
        <Suspense fallback={<p role="status">Loading bot settings…</p>}>
          <BotSection data={bot} />
        </Suspense>
      </section>
    </>
  );
}

function OAuthSection({ data }: { data: ReturnType<typeof getDiscordOAuthSettings> }) {
  const settings = use(data);
  if (!settings)
    return (
      <p role="alert">OAuth settings are unavailable. Check your access or try again later.</p>
    );
  return <OAuthSettings settings={settings} />;
}

function SignInSection({ data }: { data: ReturnType<typeof getAdmissionSettings> }) {
  const result = use(data);
  if (result.status !== 'ok') {
    return (
      <p role="alert">
        {result.status === 'forbidden'
          ? 'You don’t have access to Discord sign-in settings.'
          : 'Sign-in settings are unavailable. Try again later.'}
      </p>
    );
  }
  const { guildId, policy } = result.settings;
  return <ServerForm key={guildId} guildId={guildId} policy={policy} />;
}

function BotSection({ data }: { data: ReturnType<typeof getBotStatus> }) {
  const status = use(data);
  if (!status)
    return <p role="alert">Bot settings are unavailable. Check your access or try again later.</p>;
  const updatedAt = Date.now();
  return <BotSettings initialStatus={status} updatedAt={updatedAt} />;
}
