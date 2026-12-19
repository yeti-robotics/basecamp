import { describe, expect, it } from 'vitest';
import { defaultRules } from '../seasons/requirements.js';
import type { ProgressRecord } from './attendance-progress.js';
import { formatAttendanceOverview } from './attendance-response.js';
import { evaluateProgress } from './eligibility.js';

const at = (hours: number) => new Date(Date.UTC(2026, 6, 1) + hours * 3_600_000);
const meetings = [
  { id: 1, startsAt: at(0), endsAt: at(100), required: true },
  { id: 2, startsAt: at(100), endsAt: at(110), required: false },
];
const records: ProgressRecord[] = [
  { eventId: 1, category: 'meeting', status: 'normal', checkedInAt: at(0), checkedOutAt: at(70) },
  {
    eventId: 2,
    category: 'meeting',
    status: 'normal',
    checkedInAt: at(100),
    checkedOutAt: at(110),
  },
  {
    eventId: null,
    category: 'outreach',
    status: 'manual',
    checkedInAt: at(120),
    checkedOutAt: at(220),
  },
];
const promoted = {
  role: 'student_leader',
  student_experience: 'veteran',
  leadership_at_start: false,
} as const;

describe('competition eligibility', () => {
  it('allows makeup hours and keeps the member threshold after promotion', () => {
    const { eligibility } = evaluateProgress(
      promoted,
      records,
      meetings,
      at(0),
      at(220),
      defaultRules,
      null,
    );
    expect(eligibility).toMatchObject({
      eligible: true,
      results: [
        { metric: 'outreach', threshold: 100, actual: 100, met: true },
        { metric: 'attendance', threshold: 75, actual: 80, met: true },
      ],
    });
  });

  it('requires both targets even when the student exceeded one', () => {
    const leader = {
      ...promoted,
      student_experience: 'rookie',
      leadership_at_start: true,
    } as const;
    const { eligibility } = evaluateProgress(
      leader,
      records,
      meetings,
      at(0),
      at(220),
      defaultRules,
      null,
    );
    expect(eligibility).toMatchObject({
      eligible: false,
      results: [
        { metric: 'outreach', threshold: 50, met: true },
        { metric: 'attendance', threshold: 85, met: false },
      ],
    });
  });

  it('ignores disabled requirements and preserves passing results when an admin denies eligibility', () => {
    const rules = defaultRules.map((rule) => ({ ...rule, enabled: rule.metric === 'outreach' }));
    const result = evaluateProgress(promoted, records, meetings, at(0), at(220), rules, false);
    expect(result.eligibility).toMatchObject({
      eligible: false,
      calculatedEligible: true,
      override: false,
      results: [{ metric: 'outreach', met: true }],
    });
    expect(result.progress.expectedHours.member).toBeNull();
  });

  it('does not round short outreach credit up to the threshold when no meetings are due', () => {
    const { eligibility } = evaluateProgress(
      promoted,
      records,
      [],
      at(0),
      at(219.999),
      defaultRules,
      null,
    );
    expect(eligibility).toMatchObject({
      eligible: false,
      results: [
        { metric: 'outreach', met: false },
        { metric: 'attendance', met: true },
      ],
    });
  });
});

it('shows a one-second attendance shortfall in Discord even when hours round up to the target', () => {
  const { hours, progress, track, eligibility } = evaluateProgress(
    promoted,
    [{ ...records[0]!, checkedOutAt: new Date(at(0).getTime() + 2699000) }],
    [{ id: 1, startsAt: at(0), endsAt: at(1), required: true }],
    at(0),
    at(1),
    defaultRules,
    true,
  );
  expect(eligibility?.results.find((r) => r.metric === 'attendance')?.met).toBe(false);
  const message = formatAttendanceOverview({
    season: { id: 1, name: 'Season' },
    hours,
    progress,
    eligibility,
    requirements: { meeting: null, outreach: 100, track },
    recentActivity: [],
  });
  expect(message).toContain('**Standing:** 1 second behind');
  expect(message).toContain('**Attendance rate:** 74.97%');
  expect(message).not.toContain('On target');
});
