'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { outreachRequest } from '@/lib/outreach';
import { useViewerKey } from '@/lib/queries';
import { recordHistoryKey } from '@/lib/record-history';

function opportunityKey(viewer: readonly string[], id: number) {
  return [...viewer, 'outreach', id] as const;
}

export function useOpportunityPanel<T>(
  id: number,
  panel: 'participants' | 'eligible-participants' | 'swap-candidates' | 'roll',
  enabled = true,
) {
  const viewer = useViewerKey();
  return useQuery({
    queryKey:
      panel === 'swap-candidates' ? [...viewer, panel, id] : [...opportunityKey(viewer, id), panel],
    queryFn: ({ signal }) => outreachRequest<T>(`/${id}/${panel}`, { signal }),
    enabled,
    retry: false,
    // Never replace a roll draft on focus or reconnect. Re-read on open and after saves.
    staleTime: panel === 'roll' ? Infinity : 0,
    gcTime: 0,
  });
}

export function useInvalidateOpportunity() {
  const viewer = useViewerKey();
  const client = useQueryClient();
  return (id: number, records: (number | null)[] = []) => {
    for (const record of records) {
      if (record !== null)
        void client.invalidateQueries({ queryKey: recordHistoryKey(viewer, String(record)) });
    }
    // Swap actions close the picker. Defer its next read until it opens again.
    void client.invalidateQueries({
      queryKey: [...viewer, 'swap-candidates', id],
      refetchType: 'none',
    });
    return client.invalidateQueries({ queryKey: opportunityKey(viewer, id) });
  };
}

export function useOutreachAction() {
  const action = useMutation({
    mutationFn: (write: () => Promise<void>) => write(),
  });
  return { run: action.mutate, pending: action.isPending, error: action.error?.message };
}
