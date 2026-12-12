'use client';

import { cn } from 'cn';
import { ArrowUp, CalendarDays, Pencil, Search, Users, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLayoutEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { typographyVariants } from '@/components/ui/typography';
import { downloadCsv } from '@/lib/csv';
import { formatDateOnly } from '@/lib/dates';
import type { RosterEligibility } from '@/lib/eligibility';
import { displayName, secondaryName } from '@/lib/member-name';
import type { RosterMember, RosterSeason } from '@/lib/roster';
import { AssignmentEditor } from './AssignmentEditor';
import { EligibilityStatus } from './CompetitionEligibility';
import { MemberActions } from './MemberActions';
import { MemberAvatar } from './MemberAvatar';
import { RosterToolbar } from './RosterToolbar';
import {
  createRosterCsv,
  defaultRosterFilters,
  filterRosterMembers,
  memberDescription,
  roleLabels,
} from './roster-utils';

type RosterTableProps = {
  eligibilityByUser?: Map<string, RosterEligibility> | null;
  season: RosterSeason | null;
  members: RosterMember[];
  ownMember: RosterMember | null;
  seasons?: RosterSeason[];
  selectedSeasonId?: number;
  impersonatorId?: string;
  viewerId?: string;
  canManage: boolean;
};

function experienceLabel(experience: RosterMember['studentExperience']) {
  return experience === 'rookie' ? 'Rookie' : experience === 'veteran' ? 'Veteran' : null;
}

function MembershipSummary({ member }: { member: RosterMember }) {
  return (
    <Card className="mt-8 max-w-lg">
      <CardHeader>
        <CardTitle>Your current membership</CardTitle>
        <CardDescription>Your assignment for this season.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{roleLabels[member.role]}</Badge>
        {experienceLabel(member.studentExperience) && (
          <Badge variant="outline">{experienceLabel(member.studentExperience)}</Badge>
        )}
        {member.state === 'removed' && <Badge variant="outline">Removed from this season</Badge>}
      </CardContent>
    </Card>
  );
}

const roleColors = {
  student: 'bg-sky-400',
  student_leader: 'bg-violet-400',
  mentor: 'bg-emerald-400',
  team_admin: 'bg-amber-400',
};

function MemberIdentity({ member }: { member: RosterMember }) {
  const name = displayName(member);
  const accountName = secondaryName(member);
  return (
    <>
      <MemberAvatar member={member} className="size-8 @max-xs:hidden" />
      <span className="min-w-0">
        <span className="block truncate font-medium" title={name}>
          {name}
        </span>
        {accountName && (
          <span
            className="block truncate text-xs text-muted-foreground"
            id={`identity-${member.id}`}
            title={accountName}
          >
            <span className="sr-only">Account name: </span>
            {accountName}
          </span>
        )}
        {member.suspended && (
          <span className="block text-xs text-destructive @2xl:hidden">Suspended</span>
        )}
        {member.state === 'removed' && (
          <span className="block text-xs text-amber-500">Removed</span>
        )}
      </span>
    </>
  );
}

function MemberRow({
  member,
  eligibility,
  season,
  canManage,
  impersonatorId,
  hasActions,
  refreshing,
  isChecked,
  isEditing,
  onEdit,
  onToggle,
  onSuccess,
}: {
  member: RosterMember;
  eligibility?: RosterEligibility;
  season: RosterSeason;
  canManage: boolean;
  impersonatorId?: string;
  hasActions: boolean;
  refreshing: boolean;
  isChecked: boolean;
  isEditing: boolean;
  onEdit: (trigger: HTMLElement | null) => void;
  onToggle: () => void;
  onSuccess: () => void;
}) {
  const name = displayName(member);
  const editable = canManage && member.state === 'active';
  const description = memberDescription(member);
  const highlighted = isChecked || isEditing;
  const identityClass =
    'flex w-full items-center gap-2 rounded-md py-1 pr-1 text-left outline-offset-2 @2xl:gap-3';
  return (
    <tr
      className={cn(
        'h-17 border-b last:border-0 @2xl:h-16',
        highlighted ? 'bg-primary/10 shadow-[inset_3px_0_var(--primary)]' : 'hover:bg-muted/30',
      )}
    >
      {canManage && (
        <td className="text-center">
          {editable && (
            <label className="flex h-11 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                id={`select-${member.id}`}
                disabled={refreshing}
                aria-describedby={description}
                aria-label={`Select ${name}`}
                checked={isChecked}
                className="size-4 align-middle accent-primary"
                onChange={onToggle}
              />
            </label>
          )}
        </td>
      )}
      <td className={canManage ? '' : 'pl-3'}>
        {editable ? (
          <button
            type="button"
            id={`member-${member.id}`}
            className={cn(identityClass, 'cursor-pointer hover:text-yeti-blue')}
            aria-describedby={description}
            disabled={refreshing}
            aria-label={name}
            onClick={(e) => onEdit(e.currentTarget)}
          >
            <MemberIdentity member={member} />
          </button>
        ) : (
          <div id={`member-${member.id}`} tabIndex={-1} className={identityClass}>
            <MemberIdentity member={member} />
          </div>
        )}
        {eligibility && <EligibilityStatus eligibility={eligibility} />}
      </td>
      <td className="text-right @2xl:text-left">
        <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-1.5 py-1 text-xs whitespace-nowrap @2xl:gap-1.5 @2xl:px-2.5">
          <span
            aria-hidden="true"
            className={cn('size-1.5 rounded-full @2xl:size-2', roleColors[member.role])}
          />
          {roleLabels[member.role]}
        </span>
      </td>
      <td className="hidden text-sm text-muted-foreground @2xl:table-cell">
        {experienceLabel(member.studentExperience) ?? '—'}
      </td>
      <td
        id={`account-${member.id}`}
        className="hidden text-sm text-muted-foreground @2xl:table-cell"
      >
        {member.suspended ? <span className="text-destructive">Suspended</span> : 'Enabled'}
      </td>
      {hasActions && (
        <td>
          <div className="flex items-center justify-end gap-1 pr-1 text-muted-foreground @2xl:pr-3">
            {editable && (
              <Button
                variant="ghost"
                size="icon-lg"
                disabled={refreshing}
                aria-describedby={description}
                aria-label={`Edit ${name}`}
                className="hidden @2xl:inline-flex"
                onClick={(e) => onEdit(e.currentTarget)}
              >
                <Pencil aria-hidden="true" />
              </Button>
            )}
            {!season.readOnly && (
              <MemberActions
                member={member}
                season={season}
                canManage={canManage}
                impersonatorId={impersonatorId}
                onEdit={
                  editable
                    ? () => onEdit(document.getElementById(`member-${member.id}`))
                    : undefined
                }
                disabled={refreshing}
                onSuccess={onSuccess}
              />
            )}
          </div>
        </td>
      )}
    </tr>
  );
}

function RosterHeader({
  canManage,
  hasActions,
  activeCount,
  selectedCount,
  refreshing,
  selectAll,
}: {
  canManage: boolean;
  hasActions: boolean;
  activeCount: number;
  selectedCount: number;
  refreshing: boolean;
  selectAll: (select: boolean) => void;
}) {
  return (
    <thead className="border-b bg-muted/40 text-xs text-muted-foreground [&_th]:font-normal">
      <tr className="h-0 @2xl:h-10">
        {canManage && (
          <th scope="col" className="w-10 text-center @2xl:w-11">
            <span className="sr-only">Selection</span>
            <input
              type="checkbox"
              aria-label="Select all active matches"
              className="size-4 align-middle accent-primary @max-2xl:hidden"
              disabled={refreshing || !activeCount}
              ref={(el) => {
                if (el) el.indeterminate = selectedCount > 0 && selectedCount < activeCount;
              }}
              checked={activeCount > 0 && selectedCount === activeCount}
              onChange={(e) => selectAll(e.target.checked)}
            />
          </th>
        )}
        <th scope="col" aria-sort="ascending" className={canManage ? '' : 'pl-3'}>
          <span className="items-center gap-1 @max-2xl:sr-only @2xl:flex">
            Member <ArrowUp className="size-3" aria-hidden="true" />
          </span>
        </th>
        <th scope="col" className="w-28 @2xl:w-[23%]">
          <span className="@max-2xl:sr-only">Role</span>
        </th>
        <th scope="col" className="hidden w-[17%] @2xl:table-cell">
          Experience
        </th>
        <th scope="col" className="hidden w-[16%] @2xl:table-cell">
          Account
        </th>
        {hasActions && (
          <th scope="col" className="w-12 @2xl:w-24">
            <span className="sr-only">Actions</span>
          </th>
        )}
      </tr>
    </thead>
  );
}

function SeasonRoster({
  season,
  eligibilityByUser,
  members,
  canManage,
  impersonatorId,
  viewerId,
}: Pick<
  RosterTableProps,
  'eligibilityByUser' | 'members' | 'canManage' | 'impersonatorId' | 'viewerId'
> & {
  season: RosterSeason;
}) {
  const router = useRouter();
  const [filters, setFilters] = useState(defaultRosterFilters);
  const [checked, setChecked] = useState(() => new Set<number>());
  const [editing, setEditing] = useState<RosterMember[]>([]);
  const [refreshing, startTransition] = useTransition();
  const returnTo = useRef<{ trigger: HTMLElement | null; index: number } | null>(null);

  const matches = filterRosterMembers(members, filters).sort((a, b) =>
    displayName(a).localeCompare(displayName(b), 'en', { sensitivity: 'base' }),
  );
  const active = matches.filter((member) => member.state === 'active');
  const selected = active.filter((member) => checked.has(member.id));
  const editingIds = new Set(editing.map((member) => member.id));
  const bulkEdit = useRef<HTMLButtonElement>(null);
  const hasActions = canManage || (!!impersonatorId && !season.readOnly);

  function selectAll(select: boolean) {
    setChecked(new Set(select ? active.map((member) => member.id) : []));
  }

  function toggleMember(id: number) {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  }

  function refresh(index: number) {
    setChecked(new Set());
    returnTo.current = { trigger: null, index };
    startTransition(() => router.refresh());
  }

  function edit(targets: RosterMember[], trigger: HTMLElement | null) {
    returnTo.current = { trigger, index: matches.indexOf(targets[0]!) };
    setEditing(targets);
  }

  function closeEditor(saved?: number | 'decision') {
    setEditing([]);
    if (saved) {
      toast.success(
        saved === 'decision'
          ? `Eligibility saved for ${displayName(editing[0]!)}.`
          : editing.length === 1
            ? `Assignment saved for ${displayName(editing[0]!)}.`
            : `${saved} ${saved === 1 ? 'assignment' : 'assignments'} saved.`,
      );
      setChecked(new Set());
      startTransition(() => router.refresh());
    }
  }

  // After a refresh, the edited row may have left the filtered results.
  useLayoutEffect(() => {
    if (editing.length || refreshing || !returnTo.current) return;
    const { trigger, index } = returnTo.current;
    returnTo.current = null;
    const next = matches[Math.min(index, matches.length - 1)];
    const target =
      trigger?.isConnected && getComputedStyle(trigger).display !== 'none'
        ? trigger
        : (document.getElementById(`member-${next?.id}`) ??
          document.getElementById('roster-search'));
    target?.focus({ preventScroll: true });
    const box = target?.getBoundingClientRect();
    if (box?.height && (box.top < 56 || box.bottom > window.innerHeight)) {
      target?.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }, [editing, refreshing, matches]);

  return (
    <section aria-label="Season roster" className="mt-3 @2xl:mt-5">
      <RosterToolbar
        filters={filters}
        refreshing={refreshing}
        count={matches.length}
        total={members.length}
        onChange={(next) => {
          setFilters(next);
          setChecked(new Set());
        }}
        onExport={
          canManage
            ? () => downloadCsv(`roster-season-${season.id}.csv`, createRosterCsv(matches, season))
            : undefined
        }
      />
      {eligibilityByUser === null && (
        <Alert className="mb-3">
          <AlertDescription>Competition eligibility could not be loaded.</AlertDescription>
        </Alert>
      )}
      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full table-fixed text-left text-sm">
          <caption className="sr-only">Members of {season.name}</caption>
          <RosterHeader
            canManage={canManage}
            hasActions={hasActions}
            activeCount={active.length}
            selectedCount={selected.length}
            refreshing={refreshing}
            selectAll={selectAll}
          />
          <tbody>
            {matches.map((member, index) => (
              <MemberRow
                key={member.id}
                member={member}
                eligibility={eligibilityByUser?.get(member.userId)}
                season={season}
                canManage={canManage}
                impersonatorId={impersonatorId}
                hasActions={hasActions}
                refreshing={refreshing}
                isChecked={checked.has(member.id)}
                isEditing={editingIds.has(member.id)}
                onEdit={(trigger) => edit([member], trigger)}
                onToggle={() => toggleMember(member.id)}
                onSuccess={() => refresh(index)}
              />
            ))}
            {!matches.length && (
              <tr>
                <td
                  colSpan={4 + Number(canManage) + Number(hasActions)}
                  className="py-14 text-center"
                >
                  <Search
                    aria-hidden="true"
                    className="mx-auto mb-3 size-5 text-muted-foreground"
                  />
                  No members match your search
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {canManage && selected.length > 0 && (
        <div className="sticky bottom-3 z-10 mx-auto mt-3 flex w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-xl border bg-popover p-2 text-sm shadow-lg">
          <span className="px-1">{selected.length} selected</span>
          {selected.length < active.length && (
            <Button
              variant="ghost"
              size="sm"
              disabled={refreshing}
              onClick={() => {
                selectAll(true);
                bulkEdit.current?.focus();
              }}
            >
              Select all {active.length}
            </Button>
          )}
          <Button
            ref={bulkEdit}
            disabled={refreshing}
            onClick={(e) => edit(selected, e.currentTarget)}
          >
            Edit roles
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Clear selection"
            disabled={refreshing}
            onClick={() => {
              returnTo.current = {
                trigger: document.getElementById(`select-${selected[0]?.id}`),
                index: matches.indexOf(selected[0]!),
              };
              selectAll(false);
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      )}
      {canManage && editing.length > 0 && (
        <AssignmentEditor
          season={season}
          members={editing}
          eligibility={
            editing.length === 1 ? eligibilityByUser?.get(editing[0]!.userId) : undefined
          }
          viewerId={viewerId}
          onClose={closeEditor}
        />
      )}
    </section>
  );
}

function SeasonSelector({
  season,
  seasons = [],
  selectedSeasonId,
  canManage,
}: Pick<RosterTableProps, 'season' | 'seasons' | 'selectedSeasonId' | 'canManage'>) {
  const router = useRouter();
  const pastSeasons = seasons.filter((item) => item.readOnly);
  return canManage && (pastSeasons.length > 0 || selectedSeasonId) ? (
    <Select
      value={selectedSeasonId ? String(selectedSeasonId) : 'current'}
      onValueChange={(id) => router.push(id === 'current' ? '/roster' : `/roster?seasonId=${id}`)}
    >
      <SelectTrigger aria-label="Season" className="h-9 w-auto max-w-full dark:bg-input/30">
        <SelectValue>
          <span className="block truncate">{season?.name ?? 'Current season'}</span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value="current">
          {selectedSeasonId ? 'Current season' : (season?.name ?? 'Current season')}
        </SelectItem>
        {pastSeasons.map((item) => (
          <SelectItem key={item.id} value={String(item.id)}>
            {item.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  ) : (
    season && (
      <div className="min-w-0 text-right">
        <h2 className="truncate text-sm font-medium">{season.name}</h2>
        <p className="text-xs text-muted-foreground @max-2xl:sr-only">
          <time dateTime={season.startsOn}>{formatDateOnly(season.startsOn)}</time> –{' '}
          <time dateTime={season.endsOn}>{formatDateOnly(season.endsOn)}</time>
        </p>
      </div>
    )
  );
}

function RosterContent({
  season,
  ownMember,
  canManage,
  members,
  eligibilityByUser,
  selectedSeasonId,
  impersonatorId,
  viewerId,
}: RosterTableProps) {
  if (ownMember) return <MembershipSummary member={ownMember} />;
  if (!season)
    return (
      <Card className="mt-8">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarDays aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No active season is configured yet.</EmptyTitle>
            <EmptyDescription>
              A roster will be available once a current season is set up.
            </EmptyDescription>
          </EmptyHeader>
          {canManage && (
            <Button asChild variant="outline">
              <Link href="/seasons">Manage seasons</Link>
            </Button>
          )}
        </Empty>
      </Card>
    );
  if (members.length === 0)
    return (
      <Card className="mt-8">
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Users aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No one has joined this season yet.</EmptyTitle>
            <EmptyDescription>
              Members will appear here when they join the current season.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Card>
    );
  return (
    <SeasonRoster
      key={season.id}
      season={season}
      eligibilityByUser={
        canManage && !season.readOnly && !selectedSeasonId ? eligibilityByUser : undefined
      }
      members={members}
      canManage={canManage}
      impersonatorId={impersonatorId}
      viewerId={viewerId}
    />
  );
}

export function RosterTable(props: RosterTableProps) {
  const { season, members, ownMember, seasons, selectedSeasonId, canManage } = props;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="@container mx-auto min-h-svh max-w-7xl px-3.5 py-5 sm:px-8 sm:py-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className={typographyVariants({ variant: 'h2' })}>Roster</h1>
          {season && !ownMember && (
            <span className="text-sm text-muted-foreground">
              {members.filter((m) => m.state === 'active').length} active
            </span>
          )}
        </div>
        <SeasonSelector
          season={season}
          seasons={seasons}
          selectedSeasonId={selectedSeasonId}
          canManage={canManage}
        />
      </div>
      {season?.readOnly && (
        <Alert className="mt-6">
          <CalendarDays aria-hidden="true" />
          <AlertDescription>
            Past season · admins can correct historical assignments
          </AlertDescription>
        </Alert>
      )}
      <RosterContent {...props} />
    </main>
  );
}
