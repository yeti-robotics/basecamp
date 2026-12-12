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
