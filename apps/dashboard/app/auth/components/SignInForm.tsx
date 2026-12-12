'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { typographyVariants } from '@/components/ui/typography';
import { authClient } from '@/lib/auth-client';
import { navigateAfterAuth } from '@/lib/auth-navigation';
import { DiscordIcon } from './AuthIcons';

function safeRedirectUrl(redirectUrl?: string) {
  if (!redirectUrl?.startsWith('/') || redirectUrl.startsWith('//') || redirectUrl.includes('\\'))
    return '/';
  return redirectUrl;
}

export function SignInForm({ redirectUrl }: { redirectUrl?: string }) {
  const [error, setError] = useState<string>();
  const [isPending, setIsPending] = useState(false);

  async function signInDiscord() {
    setError(undefined);
    setIsPending(true);

    try {
      const { data, error: signInError } = await authClient.signIn.social({
        provider: 'discord',
        callbackURL: safeRedirectUrl(redirectUrl),
        errorCallbackURL: '/auth?error=oauth',
        disableRedirect: true,
      });

      if (signInError) {
        throw new Error(signInError.message ?? 'Discord sign-in could not be started.');
      }

      if (!data?.url) throw new Error('Discord sign-in could not be started. Please try again.');
      navigateAfterAuth(data.url);
    } catch (signInError) {
      const message =
        signInError instanceof Error ? signInError.message : 'Discord sign-in failed.';
      setError(message);
      toast.error('Could not sign in', { description: message });
      // eslint-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- Sign-in failures clear pending here. Successful redirects keep the button disabled until navigation.
      setIsPending(false);
    }
  }

  return (
    <div>
      <Button
        className="h-12 w-full bg-[#5865f2] text-base text-white hover:bg-[#4752c4]"
        disabled={isPending}
        onClick={signInDiscord}
        type="button"
      >
        {isPending ? (
          <>
            <Spinner aria-hidden="true" />
            Connecting to Discord…
          </>
        ) : (
          <>
            <DiscordIcon className="size-5" />
            Sign in with Discord
          </>
        )}
      </Button>

      {error && (
        <p
          className={typographyVariants({
            variant: 'p',
            className: 'mt-3 text-center text-sm text-destructive',
          })}
          role="alert"
        >
          {error}
        </p>
      )}

      <p className="mt-4 text-center text-sm text-muted-foreground">Passkey sign-in coming soon</p>
    </div>
  );
}
