'use client';

import { reviewAbsence } from '@/app/my-attendance/actions';
import { Button } from '@/components/ui/button';
import { useActionMutation } from '@/lib/use-server-mutation';

export function ReviewAbsence({ id }: { id: number }) {
  const review = useActionMutation(reviewAbsence.bind(null, id));
  const { error, mutate: decide } = review;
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
          {error.message}
        </p>
      )}
    </div>
  );
}
