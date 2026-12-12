import type { MemberProfile } from './roster';

export function memberName(profile: MemberProfile | null) {
  if (profile?.firstName && profile.lastName) {
    return { firstName: profile.firstName, lastName: profile.lastName };
  }
  // Legacy profiles only have a display name. Preserve all remaining words.
  const [firstName = '', ...rest] = (profile?.preferredName ?? '').trim().split(/\s+/);
  return { firstName, lastName: rest.join(' ') };
}
