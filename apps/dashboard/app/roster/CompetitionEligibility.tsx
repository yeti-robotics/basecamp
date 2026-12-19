'use client';

import { useForm, useStore } from '@tanstack/react-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { displayActual, type Eligibility, type RosterEligibility } from '@/lib/eligibility';
import { submitForm } from '@/lib/submit-form';

export function EligibilitySummary({ eligibility }: { eligibility: RosterEligibility }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <Badge variant={eligibility.eligible ? 'secondary' : 'outline'}>
        {eligibility.eligible ? 'Eligible' : 'Ineligible'}
      </Badge>
      {eligibility.override !== null && <span>Admin override</span>}
      {eligibility.results.map((result) => (
        <span key={result.metric} className={result.met ? 'text-muted-foreground' : 'font-medium'}>
          {result.metric === 'attendance'
            ? eligibility.noMeetings
              ? 'Attendance · No hours due yet'
              : `Attendance ${displayActual(result)}% / ${result.threshold}%`
            : `Outreach ${displayActual(result)} / ${result.threshold} h`}
          {!result.met && ' · Short'}
        </span>
      ))}
    </div>
  );
}

const choices = [
  { value: null, label: 'Use calculation' },
  { value: true, label: 'Eligible' },
  { value: false, label: 'Ineligible' },
];

export function OverrideEditor({
  eligibility,
  onSave,
  onDirty,
  saving,
}: {
  eligibility: Eligibility;
  onDirty: (dirty: boolean) => void;
  saving: boolean;
  onSave: (eligible: boolean | null, reason: string) => void;
}) {
  const form = useForm({
    defaultValues: { decision: eligibility.override, reason: '' },
    onSubmit: ({ value }) => onSave(value.decision, value.reason.trim()),
  });
  const { decision, reason } = useStore(form.store, (state) => state.values);
  return (
    <form className="grid gap-3 border-t pt-3" onSubmit={submitForm(form)}>
      <fieldset disabled={saving} className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Admin decision</legend>
        {choices.map(({ value, label }) => (
          <Label key={label} className="text-xs">
            <input
              name="decision"
              type="radio"
              aria-label={label}
              checked={decision === value}
              onChange={() => {
                form.setFieldValue('decision', value);
                onDirty(value !== eligibility.override || !!reason);
              }}
              className="accent-primary"
            />
            {value === null
              ? `Use calculation (${eligibility.calculatedEligible ? 'eligible' : 'ineligible'})`
              : `Mark ${label.toLowerCase()}`}
          </Label>
        ))}
      </fieldset>
      <Label className="grid gap-2 text-xs text-muted-foreground">
        Override reason
        <Input
          disabled={saving}
          required
          maxLength={500}
          value={reason}
          onChange={(event) => {
            form.setFieldValue('reason', event.target.value);
            onDirty(decision !== eligibility.override || !!event.target.value);
          }}
        />
      </Label>
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={saving || !reason.trim() || decision === eligibility.override}
      >
        Save decision
      </Button>
    </form>
  );
}
