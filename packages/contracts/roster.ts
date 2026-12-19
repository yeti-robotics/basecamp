import type { Season } from './seasons.js';

export interface RosterSeason extends Season {
  readOnly?: boolean;
}

export interface RosterMember<TDate = string> {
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
  suspended?: boolean | null;
  joinedAt?: TDate;
  removedAt?: TDate | null;
}

export interface CurrentRoster<TDate = string> {
  season: RosterSeason | null;
  members: RosterMember<TDate>[];
  canManage: boolean;
  seasons: RosterSeason[];
}

export interface MemberProfile {
  firstName?: string | null;
  lastName?: string | null;
  name: string;
  preferredName: string | null;
}

export type OwnMembership<TDate = string> = Pick<
  RosterMember<TDate>,
  'id' | 'userId' | 'role' | 'studentExperience' | 'state' | 'joinedAt' | 'removedAt' | 'suspended'
>;

export type MembershipCorrection = Pick<RosterMember, 'role' | 'leadershipAtStart'> & {
  studentExperience?: RosterMember['studentExperience'];
};
