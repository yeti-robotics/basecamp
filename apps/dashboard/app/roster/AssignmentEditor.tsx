'use client';

import type { MembershipCorrection } from '@repo/contracts/roster';
import { useForm, useStore } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { AlertDialog, Dialog } from 'radix-ui';
import { useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { RosterEligibility } from '@/lib/eligibility';
import { displayName, memberLabel, secondaryName } from '@/lib/member-name';
import type { RosterMember, RosterSeason } from '@/lib/roster';
import { useServerMutation } from '@/lib/use-server-mutation';
import { EligibilitySummary, OverrideEditor } from './CompetitionEligibility';
import { fitViewport } from './fit-viewport';
import { MemberAvatar } from './MemberAvatar';
import { experienceLabels, roleLabels } from './roster-utils';
import { saveRosterChange } from './save-roster-change';

type Role = RosterMember['role'];
type Experience = NonNullable<RosterMember['studentExperience']>;

type Failure = { member: RosterMember; message: string };

type AssignmentEditorProps = {
  members: RosterMember[];
  season: RosterSeason;
  viewerId?: string;
  eligibility?: RosterEligibility;
  onClose: (savedCount?: number | 'decision') => void;
};

type Change = MembershipCorrection & {
  member: RosterMember;
  studentExperience: RosterMember['studentExperience'];
};

function isStudent(role: Role | '') {
  return role === 'student' || role === 'student_leader';
}

function changedAssignments(
  members: RosterMember[],
  role: Role | '',
  experience?: Experience,
  leadershipAtStart?: boolean,
): Change[] {
  if (!role) return [];
  return members.flatMap((member) => {
    const studentExperience = isStudent(role)
      ? (experience ?? member.studentExperience ?? 'rookie')
      : null;
    const correction =
      leadershipAtStart !== undefined && leadershipAtStart !== (member.leadershipAtStart ?? false);
    if (role === member.role && studentExperience === member.studentExperience && !correction)
      return [];
    return [{ member, role, studentExperience, ...(correction ? { leadershipAtStart } : {}) }];
  });
}

async function saveAssignments(
  changes: Change[],
  season: RosterSeason,
  saved: Set<number>,
  viewerId?: string,
) {
  const failures: Failure[] = [];
  const successes = new Set(saved);
  // The API serializes changes and rechecks admin access on each request.
  // Send one at a time and defer self-demotion until the other edits succeed.
  const ordered = [...changes].sort(
    (a, b) => Number(a.member.userId === viewerId) - Number(b.member.userId === viewerId),
  );
  async function saveOne({ member, ...assignment }: Change) {
    if (
      failures.length &&
      !season.readOnly &&
      member.userId === viewerId &&
      member.role === 'team_admin' &&
      assignment.role !== 'team_admin'
    ) {
      failures.push({ member, message: 'Your role was kept so you can retry the other changes.' });
      return;
    }
    const path = season.readOnly
      ? `/api/roster/seasons/${season.id}/members/${member.id}`
      : `/api/roster/members/${member.id}`;
    try {
      await saveRosterChange(path, 'PATCH', assignment);
      successes.add(member.id);
    } catch (error) {
      failures.push({
        member,
        message: error instanceof Error ? error.message : 'The change could not be saved.',
      });
    }
  }

  await ordered.reduce(
    (previous, change) => previous.then(() => saveOne(change)),
    Promise.resolve(),
  );
  return { successes, failures };
}

function experienceLabel(value: RosterMember['studentExperience']) {
  return value ? experienceLabels[value] : 'Not applicable';
}

function PendingChanges({ changes, bulk }: { changes: Change[]; bulk: boolean }) {
  const first = changes[0];
  if (!first) return bulk ? <p>Everyone selected already has this role.</p> : null;
  const { member, role, studentExperience } = first;
  return (
    <>
      <p className="border-t pt-5 text-xs text-muted-foreground">Pending change</p>
      {bulk ? (
        <p>
          {changes.length} {changes.length === 1 ? 'member' : 'members'} → {roleLabels[role]}
        </p>
      ) : (
        <>
          {member.role !== role && (
            <p>
              {roleLabels[member.role]} → {roleLabels[role]}
            </p>
          )}
          {first.leadershipAtStart !== undefined && (
            <p>Attendance target → {first.leadershipAtStart ? 'Leadership' : 'Member'}</p>
          )}
          {member.studentExperience !== studentExperience && (
            <p>
              {experienceLabel(member.studentExperience)} → {experienceLabel(studentExperience)}
            </p>
          )}
        </>
      )}
    </>
  );
}

const providerNames = new Map([
  ['github', 'GitHub'],
  ['gitlab', 'GitLab'],
  ['sso', 'SSO'],
  ['oidc', 'OIDC'],
  ['credential', 'Password'],
]);

function providerLabel(provider: string) {
  return provider
    .trim()
    .toLowerCase()
    .split(/[-_\s]+/)
    .map((word) => providerNames.get(word) ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function ConnectedAccounts({ providers }: { providers?: string[] }) {
  const labels = [...new Set(providers?.map(providerLabel).filter(Boolean))];
  if (!labels.length) return null;
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer py-2 font-medium">Connected accounts</summary>
      <ul className="flex flex-wrap gap-1.5">
        {labels.map((label) => (
          <li key={label} className="rounded-full bg-secondary px-2.5 py-1 text-xs">
            {label}
          </li>
        ))}
      </ul>
    </details>
  );
}

function SelectedMembers({
  single,
  remaining,
}: {
  single?: RosterMember;
  remaining: RosterMember[];
}) {
  if (single) {
    const accountName = secondaryName(single);
    return (
      <div className="border-b pb-5">
        <div className="flex items-center gap-2.5">
          <MemberAvatar member={single} className="size-12 text-base" />
          <Dialog.Description className="min-w-0">
            <span className="block text-lg font-semibold">{displayName(single)}</span>
            {accountName && (
              <span className="block text-xs text-muted-foreground">
                <span className="sr-only">Account name: </span>
                {accountName}
              </span>
            )}
          </Dialog.Description>
        </div>
        <ConnectedAccounts providers={single.linkedProviders} />
      </div>
    );
  }
  return (
    <div className="border-b pb-5">
      <Dialog.Description className="font-medium">
        {remaining.length} {remaining.length === 1 ? 'member' : 'members'} selected
      </Dialog.Description>
      <ul className="mt-2 max-h-32 overflow-y-auto text-xs leading-5 text-muted-foreground">
        {remaining.map((member) => (
          <li key={member.id}>{memberLabel(member)}</li>
        ))}
      </ul>
    </div>
  );
}

function SaveErrors({ errors, bulk }: { errors: Failure[]; bulk: boolean }) {
  if (!errors.length) return null;
  return (
    <Alert
      variant="destructive"
      className="mb-3 max-h-[25%] overflow-y-auto [overflow-wrap:anywhere]"
    >
      {errors.map(({ member, message }) => (
        <p key={member.id}>
          {bulk && <strong>{memberLabel(member)} — </strong>}
          {message}
        </p>
      ))}
    </Alert>
  );
}

type AssignmentDraft = { role: Role | ''; experience: Experience; leadershipAtStart: boolean };

function initialDraft(single?: RosterMember): AssignmentDraft {
  return {
    role: single?.role ?? '',
    experience: single?.studentExperience ?? 'rookie',
    leadershipAtStart: single?.leadershipAtStart ?? false,
  };
}

function canCorrectLeadership(single: boolean, season: RosterSeason, role: Role | '') {
  return single && !season.readOnly && isStudent(role);
}

function AssignmentFields({
  draft,
  season,
  single,
  disabled,
  onChange,
}: {
  draft: AssignmentDraft;
  season: RosterSeason;
  single: boolean;
  disabled: boolean;
  onChange: (draft: AssignmentDraft) => void;
}) {
  const { role, experience, leadershipAtStart } = draft;
  return (
    <div className="space-y-5 py-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">Season assignment</h3>
        <span className="text-right text-xs text-muted-foreground">{season.name}</span>
      </div>
      <div className="space-y-2">
        <Label htmlFor="assignment-role" className="text-sm font-normal">
          Role
        </Label>
        <Select
          disabled={disabled}
          value={role}
          onValueChange={(value) => {
            onChange({ ...draft, role: value as Role });
          }}
        >
          <SelectTrigger id="assignment-role" className="h-10">
            <SelectValue placeholder="Choose a role" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(roleLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {isStudent(role) &&
        (single ? (
          <div className="space-y-2">
            <Label htmlFor="assignment-experience" className="text-sm font-normal">
              Experience
            </Label>
            <Select
              disabled={disabled}
              value={experience}
              onValueChange={(value) => {
                onChange({ ...draft, experience: value as Experience });
              }}
            >
              <SelectTrigger id="assignment-experience" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="rookie">Rookie</SelectItem>
                <SelectItem value="veteran">Veteran</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Students keep their experience. Members without experience start as Rookie.
          </p>
        ))}
      {canCorrectLeadership(single, season, role) && (
        <div className="space-y-1">
          <Label className="text-sm font-normal">
            <input
              type="checkbox"
              checked={leadershipAtStart}
              disabled={disabled}
              onChange={(event) => {
                onChange({ ...draft, leadershipAtStart: event.target.checked });
              }}
              aria-describedby="leadership-help"
              className="size-4 accent-primary"
            />
            Leader at season start
          </Label>
          <p id="leadership-help" className="text-xs leading-5 text-muted-foreground">
            Applies the leadership attendance target. Leave unchecked for midseason promotions.
          </p>
        </div>
      )}
    </div>
  );
}

export function AssignmentEditor({
  members,
  season,
  viewerId,
  eligibility,
  onClose,
}: AssignmentEditorProps) {
  const single = members.length === 1 ? members[0] : undefined;
  const form = useForm({
    defaultValues: { assignment: initialDraft(single) },
    onSubmit: save,
  });
  const draft = useStore(form.store, (state) => state.values.assignment);
  const { role, experience, leadershipAtStart } = draft;
  const [decisionDirty, setDecisionDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const client = useQueryClient();
  const [saved, setSaved] = useState(new Set<number>());
  const [errors, setErrors] = useState<Failure[]>([]);
  const returnFocus = useRef<HTMLElement | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const remaining = members.filter((member) => !saved.has(member.id));
  const changes = changedAssignments(
    remaining,
    role,
    single ? experience : undefined,
    canCorrectLeadership(!!single, season, role) ? leadershipAtStart : undefined,
  );
  const assignments = useServerMutation({
    mutationFn: () => saveAssignments(changes, season, saved, viewerId),
    onSuccess({ successes, failures }) {
      if (successes.size > saved.size) client.clear();
      if (!failures.length) return onClose(successes.size);
      setSaved(successes);
      setErrors(failures);
    },
  });
  const decision = useServerMutation({
    mutationFn: (body: object) => saveRosterChange('/api/eligibility/override', 'PUT', body),
    onSuccess: () => onClose('decision'),
    onError({ message }) {
      if (single) setErrors([{ member: single, message }]);
    },
  });
  const saving = assignments.isPending || decision.isPending;

  function saveDecision(eligible: boolean | null, reason: string) {
    if (!single || saving || changes.length) return;
    decision.mutate({ seasonId: season.id, userId: single.userId, eligible, reason });
  }

  function close() {
    if (saving) return;
    if (!changes.length && !decisionDirty) return onClose(saved.size);
    const active = document.activeElement;
    returnFocus.current =
      active instanceof HTMLElement && active.closest('[role="dialog"]') ? active : cancel.current;
    setConfirmDiscard(true);
  }

  function save() {
    if (saving) return;
    setErrors([]);
    assignments.mutate();
  }

  return (
    <Dialog.Root open onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/10" />
        <Dialog.Content
          ref={fitViewport}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="fixed top-[var(--visible-top,0px)] right-0 z-50 flex h-[var(--visible-height,100dvh)] w-full flex-col border-l bg-popover px-6 text-sm text-popover-foreground shadow-2xl outline-none sm:top-14 sm:h-[calc(100dvh-3.5rem)] sm:w-[390px]"
        >
          <header className="flex shrink-0 items-center justify-between py-4">
            <Dialog.Title className="font-semibold">
              {single ? 'Edit member' : 'Assign role'}
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button
                aria-label="Close"
                disabled={saving}
                className="-mr-3 size-10"
                size="icon"
                variant="ghost"
              >
                <X />
              </Button>
            </Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-wrap:anywhere] -mx-2 px-2 pb-5">
            <SelectedMembers single={single} remaining={remaining} />
            <AssignmentFields
              draft={draft}
              season={season}
              single={!!single}
              disabled={saving || decisionDirty}
              onChange={(value) => {
                form.setFieldValue('assignment', value);
                setErrors([]);
              }}
            />
            {single && eligibility && !changes.length && (
              <section className="space-y-3 border-t py-4">
                <h3 className="font-semibold">Competition eligibility</h3>
                <EligibilitySummary eligibility={eligibility} />
                <OverrideEditor
                  eligibility={eligibility}
                  saving={saving}
                  onDirty={setDecisionDirty}
                  onSave={saveDecision}
                />
              </section>
            )}
            <div aria-live="polite" className="space-y-1">
              {saved.size > 0 && <p>{saved.size} saved. Only remaining members will be updated.</p>}
              {role && <PendingChanges changes={changes} bulk={!single} />}
            </div>
          </div>
          <SaveErrors errors={errors} bulk={!single} />
          <footer className="flex shrink-0 flex-wrap justify-end gap-2.5 border-t pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <Button ref={cancel} size="lg" variant="outline" disabled={saving} onClick={close}>
              Cancel
            </Button>
            <Button
              size="lg"
              disabled={saving || !changes.length}
              onClick={() => void form.handleSubmit()}
            >
              {saving ? 'Saving…' : single ? 'Save assignment' : 'Save assignments'}
            </Button>
          </footer>
          <AlertDialog.Root open={confirmDiscard} onOpenChange={setConfirmDiscard}>
            <AlertDialog.Portal>
              <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
              <AlertDialog.Content
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  returnFocus.current?.focus({ preventScroll: true });
                }}
                className="max-h-[calc(100dvh-2rem)] overflow-y-auto fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-1/2 rounded-xl border bg-popover p-5 text-popover-foreground shadow-lg"
              >
                <AlertDialog.Title className="font-semibold">Discard changes?</AlertDialog.Title>
                <AlertDialog.Description className="mt-2 text-sm text-muted-foreground">
                  You’ll lose any unsaved changes for this season.
                </AlertDialog.Description>
                <div className="mt-5 flex flex-wrap justify-end gap-2">
                  <AlertDialog.Cancel asChild>
                    <Button variant="outline">Keep editing</Button>
                  </AlertDialog.Cancel>
                  <AlertDialog.Action asChild>
                    <Button variant="destructive" onClick={() => onClose(saved.size)}>
                      Discard changes
                    </Button>
                  </AlertDialog.Action>
                </div>
              </AlertDialog.Content>
            </AlertDialog.Portal>
          </AlertDialog.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
