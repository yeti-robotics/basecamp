'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { ViewerContext } from '@/lib/queries';

export function DashboardQueries({
  viewer,
  children,
}: {
  viewer: readonly string[];
  children: ReactNode;
}) {
  return (
    <ViewerContext.Provider value={viewer}>
      <ViewerCache key={JSON.stringify(viewer)}>{children}</ViewerCache>
    </ViewerContext.Provider>
  );
}

function ViewerCache({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false },
          mutations: { retry: false, gcTime: 0, networkMode: 'always' },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
