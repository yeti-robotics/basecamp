'use client';

import { useForm } from '@tanstack/react-form';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Rule } from '@/lib/eligibility';
import { stringField, submitForm } from '@/lib/submit-form';
import { useActionMutation } from '@/lib/use-server-mutation';
import { saveRequirements } from './actions';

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
  // A router refresh must not attach a newer snapshot to edits in the open form.
  const [originalRules, setOriginalRules] = useState<Rule[] | null>(null);
  const rules = originalRules ?? latestRules;
  const [saved, setSaved] = useState(false);
  const {
    mutate,
    isPending: pending,
    error,
  } = useActionMutation(saveRequirements, (updated) => {
    setOriginalRules(updated.rules);
    setSaved(true);
  });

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
      setSaved(false);
      mutate({
        seasonId,
        originalRules: rules,
        rules: value.rules.map((rule) => ({ ...rule, threshold: Number(rule.threshold) })),
      });
    },
  });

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
                  {error.message}
                </p>
              )}
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
