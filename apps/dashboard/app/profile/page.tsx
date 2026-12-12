import { memberName } from '@/lib/member-name';
import { requireMember } from '@/lib/require-member';
import { ProfileSetup } from './profile-setup';

export default async function ProfilePage() {
  const { profile } = await requireMember();
  return <ProfileSetup {...memberName(profile)} editing />;
}
