'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

// Keep controls inert until their client handlers are attached.
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
