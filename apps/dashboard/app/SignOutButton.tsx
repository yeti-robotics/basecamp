'use client';

import { useQueryClient } from '@tanstack/react-query';

import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { typographyVariants } from '@/components/ui/typography';
import { authClient } from '@/lib/auth-client';
import { navigateAfterAuth } from '@/lib/auth-navigation';
import { cn } from '@/lib/utils';

export function SignOutButton({
  className,
  iconOnly = false,
}: {
  className?: string;
  iconOnly?: boolean;
}) {
  const client = useQueryClient();
  const [error, setError] = useState<string>();
  const [isPending, setIsPending] = useState(false);

  async function signOut() {
    setError(undefined);
    setIsPending(true);

    try {
      const { data, error: signOutError } = await authClient.signOut();

      if (signOutError) {
        throw new Error(signOutError.message ?? 'Sign out failed. Please try again.');
      }

      if (!data?.success) throw new Error('Sign out failed. Please try again.');

      client.clear();
      navigateAfterAuth('/auth');
    } catch (signOutError) {
      const message = signOutError instanceof Error ? signOutError.message : 'Sign out failed.';
      setError(message);
      toast.error('Could not sign out', { description: message });
      // eslint-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- Sign-out failures clear pending here. Successful redirects keep the button disabled until navigation.
      setIsPending(false);
    }
  }

  return (
    <div className={cn('mt-6', className)}>
      <Button
        className="w-full"
        aria-label={
          iconOnly ? (isPending ? 'Signing out of Basecamp…' : 'Sign out of Basecamp') : undefined
        }
        title={iconOnly ? 'Sign out of Basecamp' : undefined}
        disabled={isPending}
        onClick={signOut}
        type="button"
        variant="outline"
      >
        {isPending ? (
          <>
            <Spinner aria-hidden="true" />
            {!iconOnly && 'Signing out…'}
          </>
        ) : iconOnly ? (
          <LogOut aria-hidden="true" />
        ) : (
          'Sign out of Basecamp'
        )}
      </Button>
      {error ? (
        <p
          className={typographyVariants({
            variant: 'p',
            className: iconOnly ? 'sr-only' : 'mt-3 text-sm text-destructive',
          })}
          role="alert"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
