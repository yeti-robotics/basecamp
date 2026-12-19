'use client';

import { createContext, useContext } from 'react';

export const ViewerContext = createContext<readonly string[] | null>(null);

export function useViewerKey() {
  const key = useContext(ViewerContext);
  if (!key) throw new Error('Missing dashboard viewer');
  return key;
}
