'use client';

import type { AttendanceCreditRules } from '@repo/contracts/attendance';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { saveCreditRules } from './actions';

export function CreditRules({ rules }: { rules: AttendanceCreditRules }) {
  const [percentage, setPercentage] = useState(rules.meetingPercent !== null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  return (
    <Card>
      <CardHeader>
        <CardTitle>Missed sign-out credit</CardTitle>
        <CardDescription>
          A sign-out is missing once the team date changes and the elapsed time exceeds the minimum.
          The next sign-in or sign-out applies these rules, including mentor actions. Closed visits
          keep their credit.
        </CardDescription>
      </CardHeader>
      <CardContent className="border-t pt-5">
        <form
          className="space-y-5"
          onChange={() => setMessage('')}
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending) return;
            const data = new FormData(event.currentTarget);
            const staleMinutes = Number(data.get('threshold'));
            const creditMinutes = Number(data.get('minutes'));
            const meetingPercent = percentage ? Number(data.get('percent')) : null;
            if (creditMinutes > staleMinutes)
              return setMessage('Credit minutes cannot exceed the minimum elapsed minutes.');
            setPending(true);
            try {
              if (await saveCreditRules({ staleMinutes, creditMinutes, meetingPercent })) {
                setMessage('Credit rules saved.');
                return;
              }
              setMessage('Could not save credit rules. Try again.');
            } catch {
              setMessage('Could not save credit rules. Try again.');
            } finally {
              setPending(false);
            }
          }}
        >
          <fieldset disabled={pending} className="space-y-5">
            <div className="grid gap-2 sm:max-w-xs">
              <Label htmlFor="threshold">Minimum elapsed minutes</Label>
              <Input
                id="threshold"
                name="threshold"
                type="number"
                min={1}
                max={1440}
                required
                defaultValue={rules.staleMinutes}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="mode">Credit method</Label>
              <select
                id="mode"
                className="block w-full rounded-md border bg-background p-2 text-sm sm:max-w-xs"
                value={percentage ? 'percentage' : 'fixed'}
                onChange={(e) => setPercentage(e.target.value === 'percentage')}
              >
                <option value="fixed">Fixed minutes</option>
                <option value="percentage">Percentage of scheduled meeting</option>
              </select>
              {percentage && (
                <p className="text-sm text-muted-foreground">
                  Uses the full duration of the meeting in progress at sign-in, up to the elapsed
                  time. If meetings overlap, the latest start wins. Without a match, the fallback
                  applies.
                </p>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {percentage && (
                <div className="grid gap-2">
                  <Label htmlFor="percent">Scheduled meeting percentage (%)</Label>
                  <Input
                    id="percent"
                    name="percent"
                    type="number"
                    min={1}
                    max={100}
                    required
                    defaultValue={rules.meetingPercent ?? 50}
                  />
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor="minutes">
                  {percentage ? 'Fallback credit minutes' : 'Credit minutes'}
                </Label>
                <Input
                  id="minutes"
                  name="minutes"
                  type="number"
                  min={1}
                  max={1440}
                  required
                  defaultValue={rules.creditMinutes}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit">{pending ? 'Saving…' : 'Save credit rules'}</Button>
              <p role="status" className="text-sm">
                {message}
              </p>
            </div>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}
