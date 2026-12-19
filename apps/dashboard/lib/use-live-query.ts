'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useViewerKey } from './queries';

/** Poll only while visible. A server navigation may bring fresher data than an existing query. */
export function useLiveQuery<T>({
  resource,
  initialData,
  updatedAt,
  interval,
  enabled,
  read,
}: {
  resource: string;
  initialData?: T;
  updatedAt?: number;
  interval: number | ((data: T | undefined) => number);
  enabled: boolean;
  read: (signal: AbortSignal) => Promise<T>;
}) {
  const client = useQueryClient();
  const viewer = useViewerKey();
  const queryKey = useMemo(() => [...viewer, resource], [viewer, resource]);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => read(signal),
    initialData,
    initialDataUpdatedAt: updatedAt,
    enabled,
    staleTime: typeof interval === 'number' ? interval : (query) => interval(query.state.data),
    refetchOnMount: initialData === undefined,
    refetchInterval:
      typeof interval === 'number' ? interval : (query) => interval(query.state.data),
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    retry: false,
  });
  useEffect(() => {
    if (!enabled || initialData === undefined || updatedAt === undefined) return;
    const cached = client.getQueryState(queryKey);
    if (cached && updatedAt > Math.max(cached.dataUpdatedAt, cached.errorUpdatedAt)) {
      void client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, initialData, { updatedAt });
    }
  }, [client, enabled, initialData, updatedAt, queryKey]);
  return { queryKey, query };
}
