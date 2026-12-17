'use client';

import { GalleryVerticalEnd, Moon, Sun } from 'lucide-react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useContext, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { BrandContext, ModeContext } from '@/lib/branding-context';

export function ModeSwitch() {
  const router = useRouter();
  const mode = useContext(ModeContext);
  const next = mode === 'dark' ? 'light' : 'dark';
  const [pending, start] = useTransition();
  const title = `Switch to ${next} mode`;
  return (
    <Button
      type="button"
      disabled={pending}
      variant="ghost"
      size="icon"
      aria-label={title}
      title={title}
      onClick={() => {
        start(async () => {
          // This preference also belongs to signed-out visitors on the login screen.
          if (window.cookieStore) {
            await window.cookieStore.set({
              name: 'basecamp-mode',
              value: next,
              path: '/',
              sameSite: 'lax',
              expires: Date.now() + 31536000000,
            });
          } else {
            // biome-ignore lint/suspicious/noDocumentCookie: older browsers and HTTP team installations lack Cookie Store.
            document.cookie = `basecamp-mode=${next}; Max-Age=31536000; Path=/; SameSite=Lax`;
          }
          router.refresh();
        });
      }}
    >
      {mode === 'dark' ? <Sun /> : <Moon />}
    </Button>
  );
}

export function TeamMark({ logo, large = false }: { logo: string | null; large?: boolean }) {
  if (logo)
    return (
      <Image
        unoptimized
        width={large ? 64 : 32}
        height={large ? 64 : 32}
        alt=""
        src={logo}
        className={large ? 'mx-auto mb-3 size-16 object-contain' : 'size-8 shrink-0 object-contain'}
      />
    );
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
      <GalleryVerticalEnd aria-hidden="true" className="size-4" />
    </span>
  );
}
export function TeamBrand() {
  const brand = useContext(BrandContext);
  return (
    <>
      <TeamMark logo={brand.logo} />
      <span className="flex min-w-0 flex-col gap-1 leading-none group-data-[state=collapsed]/sidebar:hidden">
        <span className="text-sm font-medium">Basecamp</span>
        <span className="truncate text-xs text-muted-foreground">{brand.name}</span>
      </span>
    </>
  );
}
