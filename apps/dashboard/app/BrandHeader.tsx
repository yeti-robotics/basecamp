'use client';
import { useContext } from 'react';
import { typographyVariants } from '@/components/ui/typography';
import { BrandContext } from '@/lib/branding-context';
import { TeamMark } from './TeamBrand';

export function BrandHeader({ titleAs: Title }: { titleAs: 'h1' | 'p' }) {
  const brand = useContext(BrandContext);
  return (
    <header className="text-center wrap-anywhere">
      {brand.logo && <TeamMark large logo={brand.logo} />}
      <Title className={typographyVariants({ variant: 'h2' })}>Basecamp</Title>
      <p className={typographyVariants({ variant: 'muted', className: 'mt-1' })}>{brand.name}</p>
    </header>
  );
}
