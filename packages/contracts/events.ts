import type { SeasonInput as DateRange } from './forms.js';

// The API works with Date values until the HTTP response serializes them to ISO strings.
export interface EventInput<Instant = string> {
  seasonId: number;
  name: string;
  description?: string | null;
  location: string;
  timeZone?: string | null;
  startsAt: Instant;
  endsAt: Instant;
  eventType: 'meeting' | 'extra_meeting' | 'outreach' | 'other';
  hourCategory: 'meeting' | 'outreach' | 'none';
}

export interface TeamEvent<Instant = string> extends EventInput<Instant> {
  id: number;
  description: string | null;
  seasonName: string;
  status: 'scheduled' | 'cancelled';
  managedOutreach?: boolean;
}

export type { DateRange };
export type WeeklyTime = { days: number[]; startsAt: string; endsAt: string };
export type ScheduleBreak = DateRange & { name: string };

export type MeetingSchedule = {
  seasonId: number;
  name: string;
  location: string;
  periods: (DateRange & { times: WeeklyTime[] })[];
  breaks: ScheduleBreak[];
};

export type Meeting<Instant = string> = {
  date: string;
  timeZone?: string | null;
  startsAt: Instant;
  endsAt: Instant;
  period: number;
};

export type MeetingPreview<Instant = string> = Pick<
  MeetingSchedule,
  'name' | 'location' | 'breaks'
> & {
  meetings: (Meeting<Instant> & { alreadyScheduled: boolean })[];
};

export type PublishResult = { published: number; alreadyScheduled: number };
