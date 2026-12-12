'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AttendanceQueryProvider } from '../../AttendanceQueryProvider';

export function DisplayPasswordDialog({ configured }: { configured: boolean }) {
  return (
    <AttendanceQueryProvider>
      <PasswordDialog configured={configured} />
    </AttendanceQueryProvider>
  );
}

function PasswordDialog({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false);
  const {
    mutateAsync,
    reset,
    isPending: saving,
  } = useMutation({
    mutationFn: async (password: string) => {
      const response = await fetch('/api/settings/attendance/display-password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      return response.status;
    },
  });
  const [error, setError] = useState('');
  const title = configured ? 'Change password' : 'Set password';

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') ?? '');
    const length = Array.from(password).length;
    if (!password.trim() || length < 8 || length > 128) {
      setError('Use 8–128 characters, including at least one non-space character.');
      return;
    }
    if (password !== data.get('confirmation')) {
      setError('Passwords do not match.');
      return;
    }

    setError('');
    try {
      const status = await mutateAsync(password);
      if (status !== 204) {
        setError('Could not save the password. Check your Team Admin access and try again.');
        return;
      }
      setOpen(false);
      toast.success('Display password saved.');
      router.refresh();
    } catch {
      setError('Could not reach Basecamp. Try again.');
    } finally {
      reset();
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        setVisible(false);
        setError('');
        setOpen(next);
      }}
    >
      <Dialog.Trigger asChild>
        <Button>{title}</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-1/2 overflow-y-auto rounded-xl border bg-popover p-5 text-popover-foreground shadow-lg">
          <Dialog.Title className="font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-muted-foreground">
            Use 8–128 characters for the attendance display password.
          </Dialog.Description>
          <form onSubmit={save} className="mt-5 space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="password">New password</Label>
              <Input
                id="password"
                name="password"
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                required
                disabled={saving}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmation">Confirm new password</Label>
              <Input
                id="confirmation"
                name="confirmation"
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                required
                disabled={saving}
              />
            </div>
            <Label>
              <input
                type="checkbox"
                checked={visible}
                onChange={(event) => setVisible(event.target.checked)}
              />
              Show passwords
            </Label>
            {configured && (
              <p className="text-sm text-muted-foreground">
                Changing the password will lock all active attendance displays. You’ll need to
                unlock them again with the new password.
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Dialog.Close asChild>
                <Button type="button" variant="outline" disabled={saving}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Save password'}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
