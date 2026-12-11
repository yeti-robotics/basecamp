'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Season } from '@/lib/seasons';

type SeasonManagerProps = {
  seasons: Season[];
  currentSeasonId: number | null;
  canManage: boolean;
  canBootstrap: boolean;
  suggestedDates: { startsOn: string; endsOn: string };
  refresh?: () => void;
};

const dateLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
function formatDate(value: string) {
  return dateLabel.format(new Date(`${value}T12:00:00.000Z`));
}

export function SeasonManager({
  seasons,
  currentSeasonId,
  canManage,
  canBootstrap,
  suggestedDates,
  refresh,
}: SeasonManagerProps) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [startsOn, setStartsOn] = useState(suggestedDates.startsOn);
  const [endsOn, setEndsOn] = useState(suggestedDates.endsOn);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const canCreate = canManage || canBootstrap;

  function beginEdit(season: Season) {
    setEditingId(season.id);
    setName(season.name);
    setStartsOn(season.startsOn);
    setEndsOn(season.endsOn);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    if (!startsOn || !endsOn) {
      setMessage('Start and end dates are required.');
      return;
    }
    const editing = editingId !== null;
    const response = await fetch(editing ? `/api/seasons/${editingId}` : '/api/seasons', {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, startsOn, endsOn }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      setMessage(typeof body.message === 'string' ? body.message : 'Season could not be saved.');
      return;
    }
    setEditingId(null);
    setName('');
    setStartsOn(suggestedDates.startsOn);
    setEndsOn(suggestedDates.endsOn);
    refresh?.();
    router.refresh();
  }

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto min-h-svh max-w-4xl px-5 py-9 sm:px-8 sm:py-12"
    >
      <header>
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-yeti-blue">Team setup</p>
        <h1 className="mt-2 text-3xl font-semibold">Seasons</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          Manage the date range for each team year. Roster assignments are recorded separately for
          every season.
        </p>
      </header>

      {seasons.length === 0 && (
        <p className="mt-8 rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          No season is active today.
        </p>
      )}

      <section aria-label="Season history" className="mt-8 space-y-3">
        {seasons.map((season) => (
          <Card key={season.id}>
            <CardContent className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3">
                    <h2 className="text-xl font-medium">{season.name}</h2>
                    <span
                      className={`rounded-full px-3 py-1 text-xs ${
                        season.id === currentSeasonId
                          ? 'bg-yeti-blue/15 text-yeti-blue'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {season.period === 'past'
                        ? 'Past season'
                        : season.period === 'upcoming'
                          ? 'Upcoming season'
                          : 'Current season'}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {formatDate(season.startsOn)} – {formatDate(season.endsOn)}
                  </p>
                </div>
                {canManage && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => beginEdit(season)}
                  >
                    Edit
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      {canCreate && (
        <Card className="mt-10">
          <CardHeader>
            <CardTitle>{editingId === null ? 'Add a season' : 'Edit season'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
              <Label className="grid gap-2 sm:col-span-2">
                Season name
                <Input
                  required
                  aria-label="Season name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Label>
              <Label htmlFor="season-start-date" className="grid gap-2">
                Start date
                <DatePicker
                  id="season-start-date"
                  label="Start date"
                  required
                  value={startsOn}
                  onValueChange={setStartsOn}
                />
              </Label>
              <Label htmlFor="season-end-date" className="grid gap-2">
                End date
                <DatePicker
                  id="season-end-date"
                  label="End date"
                  required
                  value={endsOn}
                  onValueChange={setEndsOn}
                />
              </Label>
              {message && (
                <p role="alert" className="text-sm text-destructive sm:col-span-2">
                  {message}
                </p>
              )}
              <div className="flex gap-3 sm:col-span-2">
                <Button type="submit">
                  {editingId === null ? 'Create season' : 'Save season'}
                </Button>
                {editingId !== null && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setEditingId(null);
                      setName('');
                      setStartsOn(suggestedDates.startsOn);
                      setEndsOn(suggestedDates.endsOn);
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </main>
  );
}
