import type { MemberProfile } from './roster';

export function memberName(profile: MemberProfile | null) {
  if (profile?.firstName && profile.lastName) {
    return { firstName: profile.firstName, lastName: profile.lastName };
  }
  // Legacy profiles only have a display name. Preserve all remaining words.
  const [firstName = '', ...rest] = (profile?.preferredName ?? '').trim().split(/\s+/);
  return { firstName, lastName: rest.join(' ') };
}

type MemberName = { name: string; preferredName?: string | null };

export function displayName(member: MemberName): string {
  return member.preferredName?.trim() || member.name.trim() || 'Unnamed member';
}

export function secondaryName(member: MemberName): string | undefined {
  const account = member.name.trim();
  if (account && account.toLowerCase() !== displayName(member).toLowerCase()) return account;
}

export function memberLabel(member: MemberName): string {
  const account = secondaryName(member);
  return account ? `${displayName(member)} (${account})` : displayName(member);
}
