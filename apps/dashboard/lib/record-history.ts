'use client';

import { useQuery } from '@tanstack/react-query';
import type { AttendanceHistoryEntry } from './attendance-records';
import { useViewerKey } from './queries';

export function recordHistoryKey(viewer: readonly string[], id: string | null) {
  return [...viewer, 'attendance', 'history', id] as const;
}

export function useRecordHistory(id: string | null) {
  const viewer = useViewerKey();
  return useQuery({
    queryKey: recordHistoryKey(viewer, id),
    enabled: id !== null,
    retry: false,
    queryFn: async ({ signal }): Promise<AttendanceHistoryEntry[]> => {
      const response = await fetch(`/api/attendance/records/${id}/history`, {
        signal,
        cache: 'no-store',
      }).catch(() => {
        throw new Error('History could not be loaded. Check your connection and try again.');
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(
          typeof body?.message === 'string' ? body.message : 'History could not be loaded.',
        );
      }
      const entries = await response.json();
      if (!Array.isArray(entries)) throw new Error('History could not be loaded.');
      return entries;
    },
  });
}
