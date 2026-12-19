import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { memberName } from '@/lib/member-name';
import { getMemberProfile } from '@/lib/roster';
import { BrandHeader } from '../BrandHeader';
import { ProfileSetup } from '../profile/profile-setup';
import { SignOutButton } from '../SignOutButton';

export const metadata = { title: 'What should we call you? | Basecamp' };

export default async function OnboardingPage() {
  const session = await getSession();
  if (!session?.user) redirect('/auth');
  const profile = await getMemberProfile();
  const name = memberName(profile);
  if (profile?.preferredName && name.lastName) redirect('/');

  return (
    <main id="main-content" className="grid min-h-svh place-items-center bg-background px-5 py-10">
      <div className="w-full max-w-md space-y-8">
        <BrandHeader titleAs="p" />
        <ProfileSetup {...name} />
        <div className="flex flex-wrap items-center justify-center gap-3">
          <p className="break-all text-sm text-muted-foreground">
            Signed in as {session.user.name}
          </p>
          <SignOutButton className="mt-0" />
        </div>
      </div>
    </main>
  );
}
