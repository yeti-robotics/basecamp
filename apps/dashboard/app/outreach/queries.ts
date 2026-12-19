'use client';

import type { OpportunityPanels } from '@repo/contracts/outreach';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { outreachRequest } from '@/lib/outreach';
import { useViewerKey } from '@/lib/queries';
import { recordHistoryKey } from '@/lib/record-history';

function opportunityKey(viewer: readonly string[], id: number) {
  return [...viewer, 'outreach', id] as const;
}

export function useOpportunityPanel<K extends keyof OpportunityPanels>(
  id: number,
  panel: K,
  enabled = true,
) {
  const viewer = useViewerKey();
  return useQuery({
    queryKey:
      panel === 'swap-candidates' ? [...viewer, panel, id] : [...opportunityKey(viewer, id), panel],
    queryFn: ({ signal }) => outreachRequest<OpportunityPanels[K]>(`/${id}/${panel}`, { signal }),
    enabled,
    retry: false,
    // Never replace a roll draft on focus or reconnect. Re-read on open and after saves.
    staleTime: panel === 'roll' ? Infinity : 0,
    gcTime: 0,
  });
}

type OutreachChanges = { events: number[]; records?: (number | null)[] };

export function useOutreachAction() {
  const viewer = useViewerKey();
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: async (write: () => Promise<void> | Promise<OutreachChanges | undefined>) =>
      (await write()) ?? null,
    async onSuccess(changes) {
      if (!changes) return;
      for (const record of changes.records ?? []) {
        if (record !== null)
          void client.invalidateQueries({ queryKey: recordHistoryKey(viewer, String(record)) });
      }
      await Promise.all(
        changes.events.map((id) => {
          // A swap closes the picker. Read it again only when it opens.
          void client.invalidateQueries({
            queryKey: [...viewer, 'swap-candidates', id],
            refetchType: 'none',
          });
          return client.invalidateQueries({ queryKey: opportunityKey(viewer, id) });
        }),
      );
    },
  });
  return { run: action.mutate, pending: action.isPending, error: action.error?.message };
}
