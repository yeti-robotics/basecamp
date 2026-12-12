'use client';

import { useForm } from '@tanstack/react-form';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Rule } from '@/lib/eligibility';
import { stringField, submitForm } from '@/lib/submit-form';
import { useServerMutation } from '@/lib/use-server-mutation';

const labels = {
  rookie: 'Rookie outreach',
  veteran: 'Veteran outreach',
  member: 'Member attendance',
  leadership: 'Leadership attendance',
};

export function CompetitionRequirements({
  seasonId,
  rules: latestRules,
}: {
  seasonId: number;
  rules: Rule[] | null;
}) {
  const router = useRouter();
  // A router refresh must not attach a newer snapshot to edits in the open form.
  const [originalRules, setOriginalRules] = useState<Rule[] | null>(null);
  const rules = originalRules ?? latestRules;
  const { mutate, isPending: pending } = useServerMutation({
    mutationFn: persist,
    onSuccess: (_, updated) => {
      setOriginalRules(updated);
      setSaved(true);
      router.refresh();
    },
    onError: (error) => setError(error.message),
  });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const form = useForm({
    defaultValues: {
      rules: (rules ?? []).map((rule) => ({ ...rule, threshold: String(rule.threshold) })),
    },
    listeners: {
      onChange: () => {
        setOriginalRules(rules);
        setSaved(false);
      },
    },
    onSubmit: ({ value }) => {
      if (pending || !rules) return;
      setError('');
      setSaved(false);
      mutate(value.rules.map((rule) => ({ ...rule, threshold: Number(rule.threshold) })));
    },
  });

  async function persist(updated: Rule[]) {
    const response = await fetch('/api/eligibility/rules', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seasonId, originalRules: rules, rules: updated }),
    }).catch(() => {
      throw new Error('Requirements could not be saved. Check your connection and try again.');
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(
        typeof result?.message === 'string' ? result.message : 'Requirements could not be saved.',
      );
    }
  }

  return (
    <section id="requirements" className="mt-5 scroll-mt-24 border-t pt-5">
      <h3 className="font-medium">Competition requirements</h3>
      {!rules ? (
        <p role="alert" className="mt-2 text-sm">
          Competition requirements could not be loaded.
        </p>
      ) : (
        <form onSubmit={submitForm(form)}>
          <p className="mt-1 text-sm text-muted-foreground">
            Students must meet every enabled minimum that applies to them. Midseason promotions keep
            the member attendance target.
          </p>
          <fieldset disabled={pending} className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {rules.map((rule, index) => {
              const label = labels[rule.audience];
              const hours = rule.metric === 'outreach';
              return (
                <div key={rule.audience} className="flex items-end gap-3">
                  <Label className="grid flex-1 gap-2">
                    {label} ({hours ? 'hours' : '%'})
                    <form.Field name={`rules[${index}].threshold`}>
                      {(field) => (
                        <Input
                          type="number"
                          {...stringField(field)}
                          required
                          min={0}
                          max={hours ? 9999999999.99 : 100}
                          step="0.01"
                        />
                      )}
                    </form.Field>
                  </Label>
                  <Label className="h-9 text-xs">
                    <form.Field name={`rules[${index}].enabled`}>
                      {(field) => (
                        <input
                          type="checkbox"
                          name={field.name}
                          aria-label={`Enable ${label.toLowerCase()}`}
                          className="size-4 accent-primary"
                          checked={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(event) => field.handleChange(event.target.checked)}
                        />
                      )}
                    </form.Field>
                    Enabled
                  </Label>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <Button type="submit" size="sm">
                {pending ? 'Saving…' : 'Save requirements'}
              </Button>
              {saved && (
                <p role="status" className="text-sm">
                  Requirements saved.
                </p>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
