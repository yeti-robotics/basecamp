import { getAdmissionSettings } from '@/lib/admission';
import { requireMember } from '@/lib/require-member';
import { AdmissionForm } from './AdmissionForm';

export const metadata = { title: 'Admission settings | Basecamp' };

const messages = {
  impersonating: 'Stop impersonating before managing admission.',
  forbidden: 'Only Team Admins can manage admission.',
  unavailable: 'Admission settings are unavailable. Try again later.',
};

export default async function AdmissionPage() {
  const { session } = await requireMember();
  const result = session.session.impersonatedBy
    ? { status: 'impersonating' as const }
    : await getAdmissionSettings();
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-8">
      <h1 className="text-3xl font-semibold tracking-tight">Admission settings</h1>
      {result.status === 'ok' ? (
        <AdmissionForm key={result.settings.policy} settings={result.settings} />
      ) : (
        <p role="alert">{messages[result.status]}</p>
      )}
    </main>
  );
}
