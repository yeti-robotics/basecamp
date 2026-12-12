'use client';

import { useForm } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, Ellipsis, Pencil, ShieldCheck, UserMinus, UserPlus } from 'lucide-react';
import { AlertDialog, DropdownMenu } from 'radix-ui';
import { useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { displayName, memberLabel } from '@/lib/member-name';
import type { RosterMember, RosterSeason } from '@/lib/roster';
import { stringField } from '@/lib/submit-form';
import { useServerMutation } from '@/lib/use-server-mutation';
import { ImpersonationButton } from '../ImpersonationButton';
import { fitViewport } from './fit-viewport';
import { memberDescription } from './roster-utils';
import { saveRosterChange } from './save-roster-change';

const menuItem =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-3 outline-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-muted sm:min-h-9 [&_svg]:size-4';

function accessActions(member: RosterMember, season: RosterSeason) {
  const membership = `/api/roster/members/${member.id}`;
  const account = `/api/access/users/${encodeURIComponent(member.userId)}`;
  return [
    member.state === 'active'
      ? {
          label: 'Remove from season',
          icon: UserMinus,
          description: `This ends membership in ${season.name} only. Sign-in and other seasons are unchanged.`,
          path: `${membership}/remove`,
          destructive: true,
        }
      : {
          label: 'Restore to season',
          icon: UserPlus,
          description: `This restores the previous role in ${season.name} only. It does not lift an account suspension.`,
          path: `${membership}/restore`,
          destructive: false,
        },
    member.suspended
      ? {
          label: 'Restore account access',
          icon: ShieldCheck,
          description:
            'This allows sign-in across Basecamp again. Removed season memberships stay removed.',
          path: `${account}/restore`,
          destructive: false,
        }
      : {
          label: 'Suspend account access',
          icon: Ban,
          description:
            'This ends current sessions and blocks sign-in across Basecamp. Season memberships stay unchanged.',
          path: `${account}/suspend`,
          destructive: true,
          reasonLimit: 500,
        },
  ];
}

type AccessAction = ReturnType<typeof accessActions>[number];

type MemberActionsProps = {
  member: RosterMember;
  season: RosterSeason;
  canManage: boolean;
  disabled?: boolean;
  impersonatorId?: string;
  onEdit?: () => void;
  onSuccess: () => void;
};

function availableActions({
  member,
  season,
  canManage,
  impersonatorId,
  onEdit,
}: MemberActionsProps) {
  if (season.readOnly) return null;
  const viewAs = impersonatorId && impersonatorId !== member.userId && !member.suspended;
  if (!canManage && !viewAs) return null;
  const edit = canManage && member.state === 'active' ? onEdit : undefined;
  return {
    edit,
    viewAs,
    access: canManage ? accessActions(member, season) : [],
    separateAccess: canManage && Boolean(edit || viewAs),
  };
}

export function MemberActions(props: MemberActionsProps) {
  const { member, disabled, onSuccess } = props;
  const trigger = useRef<HTMLButtonElement>(null);
  const openingDialog = useRef(false);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const actions = availableActions(props);
  if (!actions) return null;
  const { edit, viewAs, access, separateAccess } = actions;
  const action = access.find((item) => item.path === selectedPath);
  const name = displayName(member);

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button
            ref={trigger}
            disabled={disabled}
            aria-describedby={memberDescription(member)}
            variant="ghost"
            size="icon"
            className="size-11 sm:size-8"
            aria-label={`Actions for ${name}`}
          >
            <Ellipsis aria-hidden="true" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            collisionPadding={8}
            className="z-50 max-h-(--radix-dropdown-menu-content-available-height) overflow-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
            onCloseAutoFocus={(event) => {
              if (openingDialog.current) event.preventDefault();
              openingDialog.current = false;
            }}
          >
            {edit && (
              <DropdownMenu.Item
                className={menuItem}
                onSelect={() => {
                  openingDialog.current = true;
                  edit();
                }}
              >
                <Pencil aria-hidden="true" /> Edit member
              </DropdownMenu.Item>
            )}
            {viewAs && (
              <ImpersonationButton
                target={{ id: member.userId, name }}
                menuItemClassName={menuItem}
              />
            )}
            {separateAccess && <DropdownMenu.Separator className="my-1 h-px bg-border" />}
            {access.map((item) => (
              <DropdownMenu.Item
                key={item.path}
                className={`${menuItem} ${item.destructive ? 'text-destructive' : ''}`}
                onSelect={() => {
                  openingDialog.current = true;
                  setSelectedPath(item.path);
                }}
              >
                <item.icon aria-hidden="true" /> {item.label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {action && (
        <AccessConfirmation
          action={action}
          identity={memberLabel(member)}
          onClose={() => setSelectedPath(null)}
          restoreFocus={() => trigger.current?.focus({ preventScroll: true })}
          onSuccess={onSuccess}
        />
      )}
    </>
  );
}

function AccessConfirmation({
  action,
  identity,
  onClose,
  restoreFocus,
  onSuccess,
}: {
  action: AccessAction;
  identity: string;
  onClose: () => void;
  restoreFocus: () => void;
  onSuccess: () => void;
}) {
  const form = useForm({
    defaultValues: { reason: '' },
    onSubmit: ({ value }) => {
      if (!pending) confirm(value.reason);
    },
  });
  const client = useQueryClient();
  const {
    mutate: confirm,
    isPending: pending,
    data: error,
  } = useServerMutation({
    mutationFn: (reason: string) =>
      saveRosterChange(action.path, 'POST', action.destructive ? { reason } : undefined),
    onSuccess(failure) {
      if (failure) return;
      client.clear();
      onClose();
      onSuccess();
    },
  });

  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <AlertDialog.Content
          ref={fitViewport}
          className="fixed top-[calc(var(--visible-top,0px)+var(--visible-height,100dvh)/2)] left-1/2 z-50 grid max-h-[calc(var(--visible-height,100dvh)-2rem)] w-[calc(100%-2rem)] max-w-md -translate-1/2 gap-4 overflow-y-auto rounded-xl border bg-background p-5 text-sm shadow-lg wrap-anywhere"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
        >
          <AlertDialog.Title className="text-lg font-semibold">{action.label}?</AlertDialog.Title>
          <AlertDialog.Description className="text-muted-foreground">
            <strong className="mb-1 block font-medium text-foreground">{identity}</strong>
            {action.description}
          </AlertDialog.Description>
          {action.destructive && (
            <Label className="grid gap-2">
              Optional reason
              <form.Field name="reason">
                {(field) => (
                  <Input
                    {...stringField(field)}
                    disabled={pending}
                    maxLength={action.reasonLimit}
                  />
                )}
              </form.Field>
            </Label>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
            <AlertDialog.Cancel asChild>
              <Button variant="outline" disabled={pending} className="h-11 sm:h-9">
                Cancel
              </Button>
            </AlertDialog.Cancel>
            <Button
              variant={action.destructive ? 'destructive' : 'default'}
              className="h-11 sm:h-9"
              disabled={pending}
              onClick={() => void form.handleSubmit()}
            >
              {pending ? 'Saving…' : action.label}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
