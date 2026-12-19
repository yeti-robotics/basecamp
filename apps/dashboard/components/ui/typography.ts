import { cva } from 'class-variance-authority';

// Shared shadcn/ui typography styles. Tags retain their own semantic heading level.
export const typographyVariants = cva('', {
  variants: {
    variant: {
      h2: 'scroll-m-20 text-3xl font-semibold tracking-tight',
      p: 'leading-7',
      muted: 'text-sm text-muted-foreground',
    },
  },
  defaultVariants: { variant: 'p' },
});
