'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { type AbsenceDecision, saveAbsence } from '@/lib/absence-requests';

export function ReviewAbsence({ id }: { id: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: AbsenceDecision) {
    setBusy(true);
    setError(null);
    const failure = await saveAbsence(`/${id}`, 'PATCH', { decision });
    if (failure) {
      setError(failure);
      setBusy(false);
      return;
    }
    router.refresh();
  }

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
