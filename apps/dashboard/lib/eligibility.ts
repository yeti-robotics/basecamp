export type Rule = {
  metric: 'outreach' | 'attendance';
  audience: 'rookie' | 'veteran' | 'member' | 'leadership';
  operator: 'gte';
  threshold: number;
  enabled: boolean;
};

export type Eligibility = {
  eligible: boolean;
  calculatedEligible: boolean;
  override: boolean | null;
  results: (Rule & { actual: number; met: boolean })[];
};

export type RosterEligibility = Eligibility & { noMeetings: boolean };

// A near miss must never round up to the minimum on either dashboard.
export function displayActual({ actual, met, threshold }: Eligibility['results'][number]): number {
  const rounded = Number(actual.toFixed(2));
  return !met && rounded >= threshold ? Number((threshold - 0.01).toFixed(2)) : rounded;
}
