'use server';

import {
  type AbsenceDecision,
  absenceReview,
  absenceSubmission,
  recordId,
} from '@repo/contracts/forms';
import { createServerValidate } from '@tanstack/react-form-nextjs';
import { fields, writeForm } from '@/lib/form-server';

const path = '/api/attendance/absence-requests';
const fallback = 'Could not save the absence request. Try again.';
const validate = createServerValidate({
  defaultValues: { eventId: 0, reason: '' },
  onServerValidate: async ({ value }) => {
    if (!absenceSubmission.safeParse(value).success)
      return 'Choose a meeting and enter a reason of up to 500 characters';
  },
});

export async function requestAbsence(data: FormData) {
  const values = validate(fields(data, 'eventId', 'reason'), { numbers: ['eventId'] });
  return writeForm(
    path,
    'POST',
    values.then(({ eventId, reason }) => ({ eventId, reason: reason.trim() })),
    fallback,
  );
}

export async function reviewAbsence(id: number, decision: AbsenceDecision) {
  const review = absenceReview.safeParse({ decision });
  if (!recordId.safeParse(id).success || !review.success)
    return 'Choose a valid request and decision';
  return writeForm(`${path}/${id}`, 'PATCH', review.data, fallback);
}
