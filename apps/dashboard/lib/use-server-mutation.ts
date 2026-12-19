'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useViewerKey } from './queries';

type ServerMutation<T, Input> = {
  mutationFn: (input: Input) => Promise<T>;
  onSuccess: (result: T, input: Input) => void;
  onError?: (error: Error) => void;
  invalidate?: readonly string[];
};

/** The caller refreshes or navigates the server view. Only expire related browser data. */
export function useServerMutation<T, Input = void>({
  mutationFn,
  onSuccess,
  onError,
  invalidate,
}: ServerMutation<T, Input>) {
  const viewer = useViewerKey();
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onError,
    onSuccess(result, input) {
      if (invalidate) void client.invalidateQueries({ queryKey: [...viewer, ...invalidate] });
      onSuccess(result, input);
    },
  });
}

// A failed browser-to-Next request must also leave the local draft intact.
export async function runAction(result: Promise<string | null>) {
  return result.catch(() => 'Could not save changes. Check your connection and try again.');
}

// Expected action errors are serializable. Reject them locally so only a
// committed write can reset a draft, invalidate queries or refresh the route.
export function useActionMutation<Input>(
  action: (input: Input) => Promise<string | null>,
  onSuccess?: (input: Input) => void,
) {
  return useServerMutation({
    mutationFn: async (input: Input) => {
      const message = await runAction(action(input));
      if (message !== null) throw new Error(message);
      return input;
    },
    onSuccess: (input) => onSuccess?.(input),
  });
}
