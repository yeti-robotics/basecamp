import { getBranding } from '@/lib/branding-server';
import { requireMember } from '@/lib/require-member';
import { getSeasons } from '@/lib/seasons';
import { BrandingForm } from './BrandingForm';

export const metadata = { title: 'Team branding | Basecamp' };

export default async function BrandingPage() {
  const { session } = await requireMember();
  const [access, brand] = await Promise.all([getSeasons(), getBranding()]);
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Team branding</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Customize the dashboard, sign-in page and attendance display for everyone.
        </p>
      </header>
      {session.session.impersonatedBy ? (
        <p role="alert">Stop impersonating before changing team branding.</p>
      ) : !brand || access.status === 'unavailable' ? (
        <p role="alert">Team branding is unavailable. Try again later.</p>
      ) : access.status === 'ok' && access.view.canManage ? (
        <BrandingForm key={JSON.stringify(brand)} current={brand} />
      ) : (
        <p role="alert">Only Team Admins can change team branding.</p>
      )}
    </main>
  );
}
