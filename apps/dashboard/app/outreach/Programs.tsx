import { ArrowLeft, ArrowUpRight, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Tabs } from 'radix-ui';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatOutreachDate, type OutreachView, outreachRequest } from '@/lib/outreach';
import { missingAttendance, type Program, type ProgramsView } from '@/lib/programs';
import { ProgramAttendance } from './ProgramAttendance';
import { ProgramForm, panelStyle, Roster } from './ProgramForms';
import { ProgramSchedule } from './ProgramSchedule';
import { ProgramTotals } from './ProgramTotals';

const types = { school: 'School program', mentorship: 'Team mentorship', other: 'Other' };
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });

function ProgramInfo({ program }: { program: Program }) {
  return (
    <div className="space-y-1 text-sm text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{types[program.type]}</Badge>
        {program.status !== 'active' && (
          <Badge variant="outline" className="capitalize">
            {program.status}
          </Badge>
        )}
        {(program.firstProgram || program.teamNumber) && (
          <span>
            {program.firstProgram} {program.teamNumber}
          </span>
        )}
      </div>
      <p className="break-words">
        {program.partnerName} · {program.location}
      </p>
    </div>
  );
}

export function Programs({
  view,
  now,
  programId,
  select,
}: {
  view: OutreachView;
  now: string;
  programId: number | null;
  select: (id: number | null) => void;
}) {
  const router = useRouter();
  const [data, setData] = useState<ProgramsView>();
  const [initialTab, setInitialTab] = useState('Schedule');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    outreachRequest<ProgramsView>('/programs', { signal: controller.signal })
      .then(setData)
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, []);
  async function refresh() {
    setError('');
    router.refresh();
    try {
      setData(await outreachRequest<ProgramsView>('/programs'));
    } catch {
      setError('Could not refresh programs. Reload to see the latest changes.');
    }
  }
  if (error)
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {error}
          <Button variant="outline" onClick={refresh}>
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    );
  if (!data) return <p role="status">Loading programs…</p>;
  const program = data.programs.find((item) => item.id === programId);
  if (view.canManage && editing)
    return (
      <ProgramForm
        program={program}
        supervisors={view.supervisors}
        close={() => setEditing(false)}
        saved={async (id) => {
          await refresh();
          setInitialTab('Schedule');
          select(id);
          setEditing(false);
        }}
      />
    );
  const chronological = [...view.opportunities].sort(
    (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
  );
  if (!program) {
    return (
      <ProgramDirectory
        view={view}
        data={data}
        now={now}
        chronological={chronological}
        create={() => setEditing(true)}
        open={(id, tab) => {
          setInitialTab(tab);
          select(id);
        }}
      />
    );
  }
  const sessions = chronological.filter((item) => item.programId === program.id);
  const lead = view.supervisors.find((item) => item.id === program.leadUserId);
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={() => select(null)}>
          <ArrowLeft />
          All programs
        </Button>
        {view.canManage && (
          <Button variant="outline" onClick={() => setEditing(true)}>
            Edit program
          </Button>
        )}
      </div>
      <div className="space-y-2">
        <h2 className="break-words text-2xl font-semibold tracking-tight">{program.name}</h2>
        <ProgramInfo program={program} />
        {lead && <p className="text-sm">Program lead · {lead.name}</p>}
        {program.description && (
          <p className="whitespace-pre-wrap break-words text-sm">{program.description}</p>
        )}
      </div>
      <Tabs.Root defaultValue={initialTab}>
        {view.canManage && (
          <Tabs.List
            aria-label="Program details"
            className="mb-4 inline-flex flex-wrap rounded-lg bg-muted p-1"
          >
            {['Schedule', 'Roster', 'Attendance'].map((tab) => (
              <Tabs.Trigger
                className="rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm"
                key={tab}
                value={tab}
              >
                {tab}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        )}
        <Tabs.Content value="Schedule">
          <ProgramSchedule
            program={program}
            sessions={sessions}
            now={now}
            view={view}
            season={data.season}
            refresh={refresh}
          />
        </Tabs.Content>
        {view.canManage && (
          <>
            <Tabs.Content value="Roster">
              <Roster
                program={program}
                data={data}
                refresh={refresh}
                today={today.format(new Date(now))}
              />
            </Tabs.Content>
            <Tabs.Content value="Attendance">
              <ProgramAttendance
                programId={program.id}
                data={data}
                sessions={sessions}
                now={now}
                refresh={refresh}
              />
            </Tabs.Content>
          </>
        )}
      </Tabs.Root>
    </div>
  );
}

function ProgramDirectory({
  view,
  data,
  now,
  chronological,
  create,
  open,
}: {
  view: OutreachView;
  data: ProgramsView;
  now: string;
  chronological: OutreachView['opportunities'];
  create: () => void;
  open: (id: number, tab: 'Schedule' | 'Attendance') => void;
}) {
  const missing = new Map<number, number>();
  if (view.canManage) {
    for (const event of missingAttendance(chronological, data.marks, now)) {
      if (event.programId != null)
        missing.set(event.programId, (missing.get(event.programId) ?? 0) + 1);
    }
  }
  const nextByProgram = new Map<number, OutreachView['opportunities'][number]>();
  for (const event of chronological) {
    const id = event.programId;
    if (
      id != null &&
      !nextByProgram.has(id) &&
      event.status === 'scheduled' &&
      Date.parse(event.startsAt) > Date.parse(now)
    )
      nextByProgram.set(id, event);
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Outreach programs</h2>
        {view.canManage && (
          <Button onClick={create}>
            <Plus />
            New program
          </Button>
        )}
      </div>
      {view.canManage && <ProgramTotals data={data} view={view} />}
      {!data.programs.length && <p className="text-sm text-muted-foreground">No programs yet.</p>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.programs.map((item) => {
          const next = nextByProgram.get(item.id);
          const needed = next ? next.capacity - next.registeredCount : 0;
          return (
            <div key={item.id} className={panelStyle}>
              <h3>
                <button
                  type="button"
                  className="flex w-full items-start justify-between gap-2 text-left text-lg font-semibold hover:underline"
                  onClick={() => open(item.id, 'Schedule')}
                >
                  <span className="min-w-0 break-words">{item.name}</span>
                  <ArrowUpRight className="mt-1 size-5 shrink-0" aria-hidden="true" />
                </button>
              </h3>
              <ProgramInfo program={item} />
              {missing.has(item.id) && (
                <Button
                  variant="outline"
                  className="border-amber-500/50 bg-amber-500/10"
                  onClick={() => open(item.id, 'Attendance')}
                >
                  Take attendance · {missing.get(item.id)} pending
                </Button>
              )}
              <div className="border-t pt-3 text-sm">
                {next ? (
                  <>
                    <p className="font-medium">Next · {formatOutreachDate(next.startsAt)} ET</p>
                    <span className="text-muted-foreground">
                      {needed > 0
                        ? needed + (needed === 1 ? ' open spot' : ' open spots')
                        : 'Fully staffed'}
                    </span>
                  </>
                ) : (
                  <p className="text-muted-foreground">No upcoming sessions</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
