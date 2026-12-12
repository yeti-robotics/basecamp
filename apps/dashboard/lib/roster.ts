import { apiFetch } from './api-server';

export interface RosterSeason {
  id: number;
  name: string;
  startsOn: string;
  endsOn: string;
  readOnly?: boolean;
}

export interface RosterMember {
  id: number;
  userId: string;
  name: string;
  preferredName?: string | null;
  linkedProviders?: string[];
  image: string | null;
  role: 'team_admin' | 'mentor' | 'student_leader' | 'student';
  studentExperience: 'rookie' | 'veteran' | null;
  leadershipAtStart?: boolean;
  state: 'active' | 'removed';
  suspended?: boolean;
  joinedAt?: string | Date;
  removedAt?: string | Date | null;
}

export interface RosterView {
  season: RosterSeason | null;
  members: RosterMember[];
  canManage: boolean;
  seasons: RosterSeason[];
  ownMember: RosterMember | null;
  selectedSeasonId?: number;
}

export interface MemberProfile {
  firstName?: string | null;
  lastName?: string | null;
  name: string;
  preferredName: string | null;
}

export async function getMemberProfile(): Promise<MemberProfile | null> {
  const response = await apiFetch('/api/roster/profile');
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Could not load member profile (${response.status})`);
  return (await response.json()) as MemberProfile | null;
}

export async function getOwnRosterMembership(): Promise<RosterMember | null> {
  const response = await apiFetch('/api/roster/me');
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Could not load roster membership (${response.status})`);
  return (await response.json()) as RosterMember | null;
}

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
    const response = await apiFetch('/api/roster/current');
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
    let current = (await response.json()) as Omit<RosterView, 'ownMember'>;
    if (current.canManage && !selectedSeasonId) {
      const withRemoved = await apiFetch('/api/roster/current?includeRemoved=true');
      if (withRemoved.ok) {
        current = (await withRemoved.json()) as Omit<RosterView, 'ownMember'>;
      }
    }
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
