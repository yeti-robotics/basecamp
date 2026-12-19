import { type ComponentProps, useId } from 'react';
import { Input } from '@/components/ui/input';

export function CreditTime({
  label,
  className,
  ...input
}: ComponentProps<typeof Input> & { label: string }) {
  const id = useId();
  return (
    <label htmlFor={id} className={className}>
      {label}
      <Input {...input} id={id} type="datetime-local" step={0.001} required />
    </label>
  );
}
