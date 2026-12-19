import { ImpersonationButton } from './ImpersonationButton';

export function ImpersonationBanner({ name }: { name: string }) {
  return (
    <section
      aria-label="Impersonation"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/30 bg-card px-4 py-2 text-sm text-card-foreground"
    >
      <p className="min-w-0 break-words">
        Viewing as <strong>{name}</strong>
      </p>
      <ImpersonationButton />
    </section>
  );
}
