import { ErrorToast } from '@/components/ErrorToast';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { BrandHeader } from '../../BrandHeader';
import { ModeSwitch } from '../../TeamBrand';
import { SignInForm } from './SignInForm';

type AuthScreenProps = {
  authError?: string;
  redirectUrl?: string;
};

export function AuthScreen({ authError, redirectUrl }: AuthScreenProps) {
  const description =
    authError === 'basecamp_invitation_required'
      ? 'Ask a Team Admin to invite your Discord user ID. Then sign in with that account.'
      : 'Please try again.';

  return (
    <main className="relative grid min-h-svh place-items-center overflow-hidden bg-background px-4 py-10">
      <div className="absolute top-4 right-4 z-20">
        <ModeSwitch />
      </div>
      <div className="pointer-events-none absolute -right-44 -top-64 size-[540px] rounded-full bg-primary/[0.035] blur-[110px]" />
      <div className="pointer-events-none absolute -bottom-60 -left-40 size-[440px] rounded-full bg-primary/[0.025] blur-[110px]" />

      <section
        className="relative z-10 flex w-full max-w-sm flex-col items-center gap-8"
        aria-labelledby="sign-in-heading"
      >
        <BrandHeader titleAs="h1" />

        <div className="w-full space-y-5">
          <div className="text-center">
            <h2 id="sign-in-heading" className="text-lg font-medium">
              Sign in to your account
            </h2>
          </div>

          {authError && (
            <Alert>
              <AlertDescription>Discord sign-in was not completed. {description}</AlertDescription>
              <ErrorToast
                id="oauth-error"
                message="Discord sign-in was not completed"
                description={description}
              />
            </Alert>
          )}

          <SignInForm redirectUrl={redirectUrl} />
        </div>
      </section>
    </main>
  );
}
