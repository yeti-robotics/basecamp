import { z } from 'zod';

export const recordId = z.int32().positive();

const date = z
  .string({ error: 'Start and end dates are required' })
  .pipe(z.iso.date({ error: 'Start and end dates must be valid YYYY-MM-DD dates' }));
export const seasonDates = z
  .object({ startsOn: date, endsOn: date }, { error: 'Season details are required' })
  .refine(({ startsOn, endsOn }) => startsOn <= endsOn, 'End date must be on or after start date');
export type SeasonInput = z.infer<typeof seasonDates>;

export const absenceSubmission = z.strictObject({
  eventId: recordId,
  reason: z.string().trim().min(1).max(500),
});
export const absenceReview = z.strictObject({ decision: z.enum(['approved', 'declined']) });
export type AbsenceDecision = z.infer<typeof absenceReview>['decision'];

const rule = z
  .strictObject({
    metric: z.enum(['outreach', 'attendance']),
    audience: z.enum(['rookie', 'veteran', 'member', 'leadership']),
    operator: z.literal('gte'),
    threshold: z.number().nonnegative().multipleOf(0.01).max(9_999_999_999.99),
    enabled: z.boolean(),
  })
  .refine((row) => row.metric !== 'attendance' || row.threshold <= 100);

export type Rule = z.infer<typeof rule>;
export const defaultRules: Rule[] = [
  { metric: 'outreach', audience: 'rookie', operator: 'gte', threshold: 50, enabled: true },
  { metric: 'outreach', audience: 'veteran', operator: 'gte', threshold: 100, enabled: true },
  { metric: 'attendance', audience: 'member', operator: 'gte', threshold: 75, enabled: true },
  { metric: 'attendance', audience: 'leadership', operator: 'gte', threshold: 85, enabled: true },
];

const ruleSet = z
  .array(rule)
  .length(defaultRules.length)
  .refine((rows) =>
    defaultRules.every(({ metric, audience }) =>
      rows.some((row) => row.metric === metric && row.audience === audience),
    ),
  );

export const settings = z.strictObject({
  seasonId: recordId,
  originalRules: ruleSet,
  rules: ruleSet,
});

export type SettingsChange = z.infer<typeof settings>;
