'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { switchAuthUser } from '@/lib/auth-client';
import { navigateAfterAuth } from '@/lib/auth-navigation';

export function ImpersonationButton({ target }: { target?: { id: string; name: string } }) {
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => setReady(true), []);
  const label = target ? 'View as user' : 'Stop impersonating';

  async function switchAccount() {
    setPending(true);
    try {
      const error = await switchAuthUser(target?.id);
      if (error) {
        toast.error(error.message || 'Could not switch accounts. Try again.');
        setPending(false);
        return;
      }
      navigateAfterAuth(target ? '/' : '/roster', 'replace');
    } catch {
      toast.error('Could not switch accounts. Try again.');
      setPending(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!ready || pending}
      aria-label={target ? `${label}: ${target.name}` : undefined}
      onClick={() => void switchAccount()}
    >
      {pending ? 'Switching…' : label}
    </Button>
  );
}
