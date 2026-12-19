import type { Eligibility } from '@repo/contracts/attendance';

export type { Eligibility, RosterEligibility, Rule } from '@repo/contracts/attendance';

// A near miss must never round up to the minimum on either dashboard.
export function displayActual({ actual, met, threshold }: Eligibility['results'][number]): number {
  const rounded = Number(actual.toFixed(2));
  return !met && rounded >= threshold ? Number((threshold - 0.01).toFixed(2)) : rounded;
}
