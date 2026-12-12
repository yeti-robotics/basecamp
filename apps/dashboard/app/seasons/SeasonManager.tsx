'use client';

import { useForm, useStore } from '@tanstack/react-form';
import { CalendarDays, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { typographyVariants } from '@/components/ui/typography';
import { formatDateOnly } from '@/lib/dates';
import type { Rule } from '@/lib/eligibility';
import type { Season } from '@/lib/seasons';
import { submitForm } from '@/lib/submit-form';
import { useServerMutation } from '@/lib/use-server-mutation';
import { CompetitionRequirements } from './CompetitionRequirements';

type SeasonManagerProps = {
  seasons: Season[];
  currentSeasonId: number | null;
  canManage: boolean;
  canBootstrap: boolean;
  suggestedDates: { startsOn: string; endsOn: string };
  refresh?: () => void;
  requirements?: { seasonId: number; rules: Rule[] | null };
};

export function SeasonManager({
  seasons,
  currentSeasonId,
  canManage,
  canBootstrap,
  suggestedDates,
  refresh,
  requirements,
}: SeasonManagerProps) {
  const router = useRouter();
  const [editor, setEditor] = useState<Season | 'new' | null>(null);
  const canCreate = canManage || canBootstrap;
  const empty = seasons.length === 0;
  const creating = canCreate && (empty || editor === 'new');
  function close() {
    setEditor(null);
  }
  function saved() {
    close();
    refresh?.();
    router.refresh();
  }
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={typographyVariants({ variant: 'h2' })}>Seasons</h1>
        {canCreate && !empty && !editor && (
          <Button onClick={() => setEditor('new')}>
            <Plus aria-hidden="true" />
            Add season
          </Button>
        )}
      </header>
      <p className="mt-2 text-sm text-muted-foreground">
        Each season has its own roster and date range.
      </p>
      {empty && <p className="mt-6 text-sm">No season is active today.</p>}
      {creating && (
        <div className="mt-6 rounded-xl border bg-card">
          <SeasonForm
            suggestedDates={suggestedDates}
            onSaved={saved}
            onCancel={empty ? undefined : close}
          />
        </div>
      )}
      {!empty && (
        <section aria-label="Season history" className="mt-6 divide-y rounded-xl border bg-card">
          {seasons.map((season) => (
            <div key={season.id}>
              {canManage && editor && editor !== 'new' && editor.id === season.id ? (
                <SeasonForm
                  season={season}
                  suggestedDates={suggestedDates}
                  onSaved={saved}
                  onCancel={close}
                />
              ) : (
                <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 p-4 sm:grid-cols-[1fr_auto_auto] sm:gap-x-6 sm:px-5 sm:py-5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h2 className="font-semibold wrap-anywhere">{season.name}</h2>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${season.id === currentSeasonId ? 'bg-yeti-blue/15 text-yeti-blue' : 'bg-muted text-muted-foreground'}`}
                    >
                      {season.period === 'past'
                        ? 'Past season'
                        : season.period === 'upcoming'
                          ? 'Upcoming season'
                          : 'Current season'}
                    </span>
                  </div>
                  <p className="col-span-2 row-start-2 flex items-center gap-2 text-sm text-muted-foreground tabular-nums sm:col-span-1 sm:row-start-auto">
                    <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
                    {formatDateOnly(season.startsOn)} – {formatDateOnly(season.endsOn)}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {canManage &&
                      requirements &&
                      season.id !== requirements.seasonId &&
                      season.period !== 'past' && (
                        <Button asChild variant="secondary" size="sm">
                          <Link href={`/seasons?seasonId=${season.id}#requirements`}>
                            Requirements
                          </Link>
                        </Button>
                      )}
                    {canManage && (
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Edit ${season.name}`}
                        disabled={!!editor}
                        onClick={() => setEditor(season)}
                      >
                        Edit
                      </Button>
                    )}
                  </div>
                </div>
              )}
              {canManage && season.id === requirements?.seasonId && (
                <div className="px-5 pb-5">
                  <CompetitionRequirements seasonId={season.id} rules={requirements.rules} />
                </div>
              )}
            </div>
          ))}
        </section>
      )}
    </main>
  );
}

function SeasonForm({
  season,
  suggestedDates,
  onSaved,
  onCancel,
}: {
  season?: Season;
  suggestedDates: SeasonManagerProps['suggestedDates'];
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const [message, setMessage] = useState('');
  const { mutate, isPending: pending } = useServerMutation({
    mutationFn: persist,
    invalidate: [],
    onSuccess: onSaved,
    onError: (error) => setMessage(error.message),
  });
  const form = useForm({
    defaultValues: {
      startsOn: season?.startsOn ?? suggestedDates.startsOn,
      endsOn: season?.endsOn ?? suggestedDates.endsOn,
    },
    onSubmit: ({ value }) => {
      if (pending) return;
      setMessage('');
      if (!value.startsOn || !value.endsOn) {
        setMessage('Start and end dates are required.');
        return;
      }
      mutate(value);
    },
  });
  const { startsOn, endsOn } = useStore(form.store, (state) => state.values);

  async function persist(dates: SeasonManagerProps['suggestedDates']) {
    const response = await fetch(season ? `/api/seasons/${season.id}` : '/api/seasons', {
      method: season ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dates),
    }).catch(() => {
      throw new Error('Could not save the season. Check your connection and try again.');
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(
        typeof body?.message === 'string' ? body.message : 'Season could not be saved.',
      );
    }
  }
  return (
    <form onSubmit={submitForm(form)} className="p-5">
      <fieldset disabled={pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">{season ? 'Edit season' : 'Add a season'}</h2>
        <output className="text-sm text-muted-foreground sm:col-span-2">
          {startsOn && endsOn && startsOn <= endsOn ? (
            <>
              Season name{' '}
              <strong className="ml-1 text-foreground">
                {startsOn.slice(0, 4)}
                {startsOn.slice(0, 4) !== endsOn.slice(0, 4) && `–${endsOn.slice(2, 4)}`}
              </strong>
            </>
          ) : (
            'Choose a valid date range to preview the season name.'
          )}
        </output>
        <Label htmlFor="season-start-date" className="grid gap-2">
          Start date
          <DatePicker
            id="season-start-date"
            label="Start date"
            required
            value={startsOn}
            onValueChange={(value) => form.setFieldValue('startsOn', value)}
          />
        </Label>
        <Label htmlFor="season-end-date" className="grid gap-2">
          End date
          <DatePicker
            id="season-end-date"
            label="End date"
            required
            value={endsOn}
            onValueChange={(value) => form.setFieldValue('endsOn', value)}
          />
        </Label>
        {message && (
          <p role="alert" className="text-sm text-destructive sm:col-span-2">
            {message}
          </p>
        )}
        <div className="flex flex-row-reverse gap-3 sm:col-span-2">
          <Button type="submit">
            {pending ? 'Saving…' : !season ? 'Create season' : 'Save season'}
          </Button>
          {onCancel && (
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
