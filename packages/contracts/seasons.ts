import type { SeasonInput } from './forms.js';

export interface Season extends SeasonInput {
  id: number;
  name: string;
  period?: 'past' | 'current' | 'upcoming';
}

export interface SeasonView {
  seasons: Season[];
  currentSeasonId: number | null;
  canManage: boolean;
  canManageAttendance: boolean;
  canBootstrap: boolean;
  canView: boolean;
  suggestedDates: SeasonInput;
}
