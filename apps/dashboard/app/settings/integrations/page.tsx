import { Suspense, use } from 'react';
import { getIntegrationSettings } from '@/lib/integration-settings';
import { integrationAccessDenied } from '@/lib/integration-tokens';
import { requireMember } from '@/lib/require-member';
import { getSeasons } from '@/lib/seasons';
import { IntegrationSettings } from './IntegrationSettings';

export const metadata = { title: 'Service tokens | Basecamp' };

const unavailable = 'Integration settings are unavailable. Try again later.';

export default async function IntegrationsPage() {
  const { session } = await requireMember();
  const access = await getSeasons();
  const message =
    access.status === 'unavailable'
      ? unavailable
      : access.status !== 'ok' || !access.view.canManage
        ? integrationAccessDenied
        : session.session.impersonatedBy
          ? 'Stop impersonating to manage integration tokens.'
          : null;
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Service tokens</h1>
        <p className="text-muted-foreground">
          Give external services access to Basecamp and monitor their syncs.
        </p>
      </div>
      {message ? (
        <p role="alert">{message}</p>
      ) : (
        <Suspense fallback={<p role="status">Loading integration settings…</p>}>
          <Settings data={getIntegrationSettings()} />
        </Suspense>
      )}
    </main>
  );
}

function Settings({ data }: { data: ReturnType<typeof getIntegrationSettings> }) {
  const result = use(data);
  if (result.status !== 'ok')
    return (
      <p role="alert">{result.status === 'forbidden' ? integrationAccessDenied : unavailable}</p>
    );
  return <IntegrationSettings initial={result.data} updatedAt={result.updatedAt} />;
}
