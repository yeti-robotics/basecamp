'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';
import { switchAuthUser } from '@/lib/auth-client';
import { navigateAfterAuth } from '@/lib/auth-navigation';

export function ImpersonationButton({
  target,
  menuItemClassName,
}: {
  target?: { id: string; name: string };
  menuItemClassName?: string;
}) {
  const client = useQueryClient();
  const ready = useHydrated();
  const [pending, setPending] = useState(false);
  const label = target ? 'View as user' : 'Stop impersonating';

  async function switchAccount() {
    setPending(true);
    let navigating = false;
    try {
      const error = await switchAuthUser(target?.id);
      if (error) {
        toast.error(error.message || 'Could not switch accounts. Try again.');
        return;
      }
      client.clear();
      navigateAfterAuth(target ? '/' : '/roster', 'replace');
      navigating = true;
    } catch {
      toast.error('Could not switch accounts. Try again.');
    } finally {
      setPending(navigating);
    }
  }

  const accessibleName = target ? `${label}: ${target.name}` : undefined;
  const text = pending ? 'Switching…' : label;
  if (menuItemClassName) {
    return (
      <DropdownMenu.Item
        className={menuItemClassName}
        disabled={!ready || pending}
        aria-label={accessibleName}
        onSelect={(event) => {
          event.preventDefault();
          void switchAccount();
        }}
      >
        <Eye aria-hidden="true" /> {text}
      </DropdownMenu.Item>
    );
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!ready || pending}
      aria-label={accessibleName}
      onClick={() => void switchAccount()}
    >
      {text}
    </Button>
  );
}
