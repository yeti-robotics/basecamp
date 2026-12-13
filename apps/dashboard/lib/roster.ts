import type {
  CurrentRoster,
  MemberProfile,
  OwnMembership,
  RosterMember,
} from '@repo/contracts/roster';
import { cache } from 'react';
import { apiFetch } from './api-server';

export type { MemberProfile, RosterMember, RosterSeason } from '@repo/contracts/roster';

export interface RosterView extends CurrentRoster {
  ownMember: OwnMembership | null;
  selectedSeasonId?: number;
}

async function loadSelf<T>(path: 'profile' | 'me', label: string): Promise<T | null> {
  const response = await apiFetch(`/api/roster/${path}`);
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Could not load ${label} (${response.status})`);
  return response.json();
}

export const getMemberProfile = cache(() => loadSelf<MemberProfile>('profile', 'member profile'));
export const getOwnRosterMembership = cache(() =>
  loadSelf<OwnMembership>('me', 'roster membership'),
);

export async function getActiveRosterMembers(): Promise<RosterMember[] | null> {
  try {
    const response = await apiFetch('/api/roster/current');
    if (!response.ok) return null;
    const { members } = (await response.json()) as Pick<RosterView, 'members'>;
    return members.filter((member) => member.state === 'active');
  } catch {
    return null;
  }
}

export async function getRosterView(selectedSeasonId?: number): Promise<RosterView | null> {
  try {
    const query = selectedSeasonId ? '' : '?includeRemoved=ifAllowed';
    const response = await apiFetch(`/api/roster/current${query}`);
    if (response.status === 403) {
      return {
        season: null,
        members: [],
        canManage: false,
        seasons: [],
        ownMember: await getOwnRosterMembership(),
      };
    }
    if (!response.ok) return null;
    const current = (await response.json()) as CurrentRoster;
    if (selectedSeasonId && current.canManage) {
      const historical = await apiFetch(
        `/api/roster/seasons/${selectedSeasonId}?includeRemoved=true`,
      );
      if (!historical.ok) return null;
      const past = (await historical.json()) as Pick<RosterView, 'season' | 'members'>;
      return { ...current, ...past, ownMember: null, selectedSeasonId };
    }
    return { ...current, ownMember: null };
  } catch (error) {
    console.error('Failed to load roster:', error);
    return null;
  }
}
