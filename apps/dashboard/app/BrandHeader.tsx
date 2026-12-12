import { typographyVariants } from '@/components/ui/typography';

export function BrandHeader({ titleAs: Title }: { titleAs: 'h1' | 'p' }) {
  return (
    <header className="text-center">
      <Title className={typographyVariants({ variant: 'h2' })}>Basecamp</Title>
      <p className={typographyVariants({ variant: 'muted', className: 'mt-1' })}>YETI Robotics</p>
    </header>
  );
}
