import { Suspense, use } from 'react';
import { getGoogleSettings } from '@/lib/google-settings';
import { requireMember } from '@/lib/require-member';
import { getSeasons } from '@/lib/seasons';
import { GoogleSettings } from './GoogleSettings';

export const metadata = { title: 'Google Sheets | Basecamp' };
const forbidden = 'Only Team Admins can manage Google Sheets.';
const unavailable = 'Google Sheets settings are unavailable. Try again later.';

export default async function GooglePage() {
  const { session } = await requireMember();
  const access = await getSeasons();
  const message =
    access.status === 'unavailable'
      ? unavailable
      : access.status !== 'ok' || !access.view.canManage
        ? forbidden
        : session.session.impersonatedBy
          ? 'Stop impersonating to manage Google Sheets.'
          : null;

  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Google Sheets</h1>
        <p className="text-muted-foreground">Export meeting attendance to a shared spreadsheet.</p>
      </div>
      {message ? (
        <p role="alert">{message}</p>
      ) : (
        <Suspense fallback={<p role="status">Loading Google Sheets settings…</p>}>
          <Settings data={getGoogleSettings()} />
        </Suspense>
      )}
    </main>
  );
}

function Settings({ data }: { data: ReturnType<typeof getGoogleSettings> }) {
  const result = use(data);
  if (result.status !== 'ok')
    return <p role="alert">{result.status === 'forbidden' ? forbidden : unavailable}</p>;
  return <GoogleSettings initialStatus={result.data} updatedAt={result.updatedAt} />;
}
