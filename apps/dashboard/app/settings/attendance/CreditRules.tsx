'use client';

import type { AttendanceCreditRules } from '@repo/contracts/attendance';
import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { saveCreditRules } from './actions';

export function CreditRules({ rules }: { rules: AttendanceCreditRules }) {
  const [state, submit, pending] = useActionState(saveCreditRules, { rules, message: '' });
  const mode = state.rules.meetingPercent === null ? 'fixed' : 'percentage';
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
        <form action={submit} className="space-y-5">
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
                defaultValue={state.rules.staleMinutes}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="mode">Credit method</Label>
              <select
                id="mode"
                name="mode"
                key={mode}
                className="block w-full rounded-md border bg-background p-2 text-sm sm:max-w-xs"
                defaultValue={mode}
              >
                <option value="fixed">Fixed minutes</option>
                <option value="percentage">Percentage of scheduled meeting</option>
              </select>

              <p className="text-sm text-muted-foreground">
                Percentage mode uses the full duration of the meeting in progress at sign-in, up to
                the elapsed time. If meetings overlap, the latest start wins. Without a match, the
                fallback applies.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="percent">Scheduled meeting percentage (%)</Label>
                <Input
                  id="percent"
                  name="percent"
                  type="number"
                  min={1}
                  max={100}
                  required
                  defaultValue={state.rules.meetingPercent ?? 50}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="minutes">Credit minutes (fallback in percentage mode)</Label>
                <Input
                  id="minutes"
                  name="minutes"
                  type="number"
                  min={1}
                  max={1440}
                  required
                  defaultValue={state.rules.creditMinutes}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit">{pending ? 'Saving…' : 'Save credit rules'}</Button>
              <p role="status" className="text-sm">
                {pending ? '' : state.message}
              </p>
            </div>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}
