'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { type AbsenceDecision, saveAbsence } from '@/lib/absence-requests';

export function ReviewAbsence({ id }: { id: number }) {
  const router = useRouter();
  const review = useMutation({
    mutationFn: (decision: AbsenceDecision) => saveAbsence(`/${id}`, 'PATCH', { decision }),
    onSuccess(failure) {
      if (!failure) router.refresh();
    },
  });
  const { data: error, mutate: decide } = review;
  const busy = review.isPending || (review.isSuccess && !error);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => void decide('approved')}>
          Approve
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void decide('declined')}
        >
          Decline
        </Button>
      </div>
      {busy && (
        <p role="status" className="text-sm">
          Saving decision…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
