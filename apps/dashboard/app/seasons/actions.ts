'use server';

import { recordId, type SettingsChange, seasonDates, settings } from '@repo/contracts/forms';
import { createServerValidate } from '@tanstack/react-form-nextjs';
import { fields, writeForm } from '@/lib/form-server';

const validate = createServerValidate({
  defaultValues: { startsOn: '', endsOn: '' },
  onServerValidate: async ({ value }) => seasonDates.safeParse(value).error?.issues[0]?.message,
});

export async function saveSeason(id: number | null, data: FormData) {
  if (id !== null && !recordId.safeParse(id).success) return 'Invalid season';
  return writeForm(
    id === null ? '/api/seasons' : `/api/seasons/${id}`,
    id === null ? 'POST' : 'PATCH',
    validate(fields(data, 'startsOn', 'endsOn')),
    'Could not save the season. Check your connection and try again.',
  );
}

export async function saveRequirements(input: SettingsChange) {
  const parsed = settings.safeParse(input);
  if (!parsed.success)
    return 'Provide one target per group. Use nonnegative hours and percentages up to 100 with at most two decimal places.';
  return writeForm(
    '/api/eligibility/rules',
    'PUT',
    parsed.data,
    'Requirements could not be saved. Check your connection and try again.',
  );
}
