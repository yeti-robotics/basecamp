'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { displayActual, type Eligibility, type RosterEligibility } from '@/lib/eligibility';

export function EligibilityStatus({ eligibility }: { eligibility: Eligibility }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-1 text-xs">
      <Badge variant={eligibility.eligible ? 'secondary' : 'outline'}>
        {eligibility.eligible ? 'Eligible' : 'Ineligible'}
      </Badge>
      {eligibility.override !== null && <span>Admin override</span>}
      {eligibility.results
        .filter((result) => !result.met)
        .map(({ metric }) => (
          <span key={metric} className="text-muted-foreground">
            {metric === 'attendance' ? 'Attendance' : 'Outreach'} short
          </span>
        ))}
    </div>
  );
}

export function EligibilitySummary({ eligibility }: { eligibility: RosterEligibility }) {
  return (
    <div className="space-y-1 whitespace-nowrap text-xs">
      <EligibilityStatus eligibility={eligibility} />
      {eligibility.results.map((result) => {
        const { metric, threshold, met } = result;
        const actual = displayActual(result);
        return (
          <p key={metric} className={met ? 'text-muted-foreground' : 'font-medium'}>
            {metric === 'attendance'
              ? eligibility.noMeetings
                ? 'Attendance · No hours due yet'
                : `Attendance ${actual}% / ${threshold}%`
              : `Outreach ${actual} / ${threshold} h`}
            {!met && ' · Short'}
          </p>
        );
      })}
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
  const [decision, setDecision] = useState(eligibility.override);
  const [reason, setReason] = useState('');
  return (
    <form
      className="grid gap-3 border-t pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(decision, reason.trim());
      }}
    >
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
                setDecision(value);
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
            setReason(event.target.value);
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
