'use client';

import { useForm } from '@tanstack/react-form';
import { Dialog } from 'radix-ui';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { stringField, submitForm } from '@/lib/submit-form';
import { saveDisplayPassword } from './actions';

export function DisplayPasswordDialog({ configured }: { configured: boolean }) {
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const title = configured ? 'Change password' : 'Set password';

  const form = useForm({
    defaultValues: { password: '', confirmation: '' },
    validators: {
      onSubmit: ({ value: { password, confirmation } }) => {
        const length = Array.from(password).length;
        if (!password.trim() || length < 8 || length > 128) {
          return 'Use 8–128 characters, including at least one non-space character.';
        }
        if (password !== confirmation) return 'Passwords do not match.';
      },
    },
    onSubmitInvalid: () => setError(''),
    onSubmit: async ({ value: { password }, formApi }) => {
      if (saving) return;
      setError('');
      formApi.reset();
      setVisible(false);
      setSaving(true);
      try {
        if (!(await saveDisplayPassword(password))) {
          setError('Could not save the password. Check your Team Admin access and try again.');
          return;
        }
        setOpen(false);
        toast.success('Display password saved.');
      } catch {
        setError('Could not reach Basecamp. Try again.');
      } finally {
        setSaving(false);
      }
    },
  });

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        setVisible(false);
        setError('');
        form.reset();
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
          <form onSubmit={submitForm(form)} className="mt-5 space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="password">New password</Label>
              <form.Field name="password">
                {(field) => (
                  <Input
                    id="password"
                    {...stringField(field)}
                    type={visible ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    disabled={saving}
                  />
                )}
              </form.Field>
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmation">Confirm new password</Label>
              <form.Field name="confirmation">
                {(field) => (
                  <Input
                    id="confirmation"
                    {...stringField(field)}
                    type={visible ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    disabled={saving}
                  />
                )}
              </form.Field>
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
            <form.Subscribe selector={(state) => state.errors[0]}>
              {(validationError) =>
                (validationError || error) && (
                  <p role="alert" className="text-sm text-destructive">
                    {validationError || error}
                  </p>
                )
              }
            </form.Subscribe>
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
