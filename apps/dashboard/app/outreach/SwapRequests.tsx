'use client';

import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  type OutreachPerson,
  type OutreachSwap,
  outreachBody,
  outreachRequest,
} from '@/lib/outreach';

const swapResult = {
  accepted: 'Swap accepted',
  declined: 'Swap declined',
  cancelled: 'Swap cancelled',
  expired: 'Swap expired',
};

export function SwapRequests({
  eventId,
  canRequest,
  canRespond,
  ready,
  swaps,
  onChanged,
}: {
  eventId: number;
  canRequest: boolean;
  canRespond: boolean;
  ready: boolean;
  swaps: OutreachSwap[];
  onChanged: () => void;
}) {
  const [candidates, setCandidates] = useState<OutreachPerson[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = `/${eventId}`;
  const pending = swaps.filter((swap) => swap.status === 'pending');
  const latest = swaps[0];
  const canSend = canRequest && !pending.some((swap) => swap.direction === 'outgoing');

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not update the swap.');
    } finally {
      setBusy(false);
    }
  }

  function resolve(swap: OutreachSwap, action: 'accept' | 'decline' | 'cancel') {
    void run(async () => {
      await outreachRequest(`${path}/swaps/${swap.id}/${action}`, outreachBody('POST'));
      onChanged();
    });
  }

  if (!canSend && !swaps.length) return null;

  return (
    <section aria-label="Swap requests" className="mt-4 space-y-3 border-t pt-4 text-sm">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {pending.map((swap) => (
        <div key={swap.id} className="flex flex-wrap items-center gap-2">
          {swap.direction === 'outgoing' ? (
            <>
              <p>Waiting for {swap.otherName} to accept.</p>
              <Button
                size="sm"
                variant="outline"
                disabled={!ready || busy}
                onClick={() => resolve(swap, 'cancel')}
              >
                Cancel request
              </Button>
            </>
          ) : (
            <>
              <p>{swap.otherName} asked you to take their spot.</p>
              {canRespond && (
                <>
                  <Button
                    size="sm"
                    disabled={!ready || busy}
                    onClick={() => resolve(swap, 'accept')}
                  >
                    Accept swap
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!ready || busy}
                    onClick={() => resolve(swap, 'decline')}
                  >
                    Decline swap
                  </Button>
                </>
              )}
            </>
          )}
        </div>
      ))}
      {pending.length === 0 && latest && latest.status !== 'pending' && (
        <p role="status">{swapResult[latest.status]}</p>
      )}
      {canSend && candidates === null && (
        <Button
          size="sm"
          variant="outline"
          disabled={!ready || busy}
          onClick={() =>
            void run(async () => {
              setCandidates(await outreachRequest<OutreachPerson[]>(`${path}/swap-candidates`));
            })
          }
        >
          Request swap
        </Button>
      )}
      {canSend && candidates !== null && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const incomingUserId = new FormData(event.currentTarget).get('replacement');
            void run(async () => {
              await outreachRequest(`${path}/swaps`, outreachBody('POST', { incomingUserId }));
              setCandidates(null);
              onChanged();
            });
          }}
        >
          {candidates.length > 0 ? (
            <>
              <p>You keep your spot until your replacement accepts.</p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid gap-1 font-medium">
                  Replacement
                  <select
                    name="replacement"
                    className="h-9 rounded-lg border border-input bg-background px-3"
                    defaultValue=""
                    required
                  >
                    <option value="">Choose a student</option>
                    {candidates.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Button type="submit" size="sm" disabled={busy}>
                  Send swap request
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setCandidates(null)}
                >
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <p>No eligible replacements are available.</p>
              <Button type="button" size="sm" variant="outline" onClick={() => setCandidates(null)}>
                Close
              </Button>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
