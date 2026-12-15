'use client';
import type { Branding } from '@repo/contracts/branding';
import { CheckCircle2, Moon, Sun, Upload } from 'lucide-react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { TeamMark } from '@/app/TeamBrand';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useHydrated } from '@/hooks/use-hydrated';
import { defaults, type Mode, palette, validColor } from '@/lib/branding';
import { useServerMutation } from '@/lib/use-server-mutation';

async function prepare(file: File, size: number) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw new Error();
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const scale = size / Math.max(image.width, image.height);
  const w = image.width * scale,
    h = image.height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error();
  ctx.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
  image.close();
  let data = canvas.toDataURL('image/webp', 0.93);
  if (data.length > 45000) data = canvas.toDataURL('image/webp', 0.8);
  if (data.length > 45000 || !data.startsWith('data:image/webp;')) throw new Error();
  return data;
}

function Preview({ brand, mode }: { brand: Branding; mode: Mode }) {
  const { background, ink, action, source, ratio, label, original } = palette(brand, mode);
  const Icon = mode === 'dark' ? Moon : Sun;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 font-medium capitalize">
        <Icon className="size-4" />
        {mode} mode
      </div>
      <div
        className="overflow-hidden rounded-xl border"
        style={{ background, color: mode === 'dark' ? 'white' : '#111' }}
      >
        <div className="flex items-center gap-2 bg-zinc-500/15 px-4 py-2 text-xs">
          <Image
            unoptimized
            width={16}
            height={16}
            className="size-4 object-contain"
            alt=""
            src={brand.favicon ?? brand.logo ?? '/favicon.ico'}
          />
          Sign in | Basecamp
        </div>
        <div className="flex items-center gap-3 p-4">
          <div
            className="rounded-lg"
            style={
              {
                '--sidebar-primary': action,
                '--sidebar-primary-foreground': ink,
              } as React.CSSProperties
            }
          >
            <TeamMark logo={brand.logo} />
          </div>
          <div className="min-w-0 flex-1">
            <strong>Basecamp</strong>
            <p className="truncate text-xs opacity-80">{brand.name}</p>
          </div>
          <span
            className="rounded-lg px-3 py-2 font-medium"
            style={{ background: action, color: ink }}
          >
            Save
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <span className="font-medium">
          {source} · {action}
        </span>
        <span className="flex items-center gap-1">
          <CheckCircle2 className="size-4" />
          Page {ratio.toFixed(1)}:1 · Button text {label.toFixed(1)}:1
        </span>
      </div>
      {original < 4.5 && (
        <p className="text-xs text-muted-foreground">
          Primary is only {original.toFixed(1)}:1 against the page. We use the{' '}
          {source.toLowerCase()} for readability.
        </p>
      )}
    </div>
  );
}

export function BrandingForm({ current }: { current: Branding }) {
  const [edits, setEdits] = useState<Partial<Branding>>({});
  const draft = { ...current, ...edits };
  const [error, setError] = useState('');
  const [processing, processFile] = useTransition();
  const [refreshing, refresh] = useTransition();
  const router = useRouter();
  const ready = useHydrated();
  const save = useServerMutation({
    mutationFn: async () => {
      const body = {
        ...draft,
        logo: draft.logo === current.logo ? undefined : draft.logo,
        favicon: draft.favicon === current.favicon ? undefined : draft.favicon,
      };
      const response = await fetch('/api/access/branding', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error();
    },
    onSuccess: () => {
      toast.success('Team branding saved.');
      refresh(() => router.refresh());
    },
  });
  const busy = !ready || processing || refreshing || save.isPending;
  function update(patch: Partial<Branding>) {
    setEdits((prev) => ({ ...prev, ...patch }));
    setError('');
    save.reset();
  }
  const valid = validColor(draft.primary) && validColor(draft.secondary);
  return (
    <form
      className="grid gap-5 text-sm lg:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && valid && draft.name.trim()) save.mutate();
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-5 rounded-xl border bg-card p-5">
        <label htmlFor="team-name" className="grid gap-2 font-medium">
          Team display name
          <Input
            id="team-name"
            required
            maxLength={64}
            value={draft.name}
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          {(['primary', 'secondary'] as const).map((key) => (
            <div key={key} className="min-w-0 space-y-2">
              <label htmlFor={key} className="block font-medium capitalize">
                {key} color
              </label>
              <div className="flex gap-2">
                <input
                  id={key}
                  type="color"
                  className="size-8 shrink-0 cursor-pointer rounded-lg border border-input p-0.5 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0"
                  value={validColor(draft[key]) ? draft[key] : '#000000'}
                  onChange={(e) => update({ [key]: e.target.value })}
                />
                <Input
                  aria-label={`${key} hex`}
                  className="font-mono"
                  maxLength={7}
                  value={draft[key]}
                  onChange={(e) => update({ [key]: e.target.value })}
                  onBlur={() => {
                    if (/^[a-f0-9]{6}$/i.test(draft[key])) update({ [key]: `#${draft[key]}` });
                  }}
                />
              </div>
            </div>
          ))}
        </div>
        {!valid && <p role="alert">Use a six-digit hex color such as #2599d2.</p>}
        {(['logo', 'favicon'] as const).map((key) => (
          <div key={key} className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-medium" htmlFor={key}>
                {key === 'logo' ? 'Team logo' : 'Favicon override'}
              </label>
              {draft[key] && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => update({ [key]: null })}
                >
                  Remove {key}
                </Button>
              )}
            </div>
            <div className="relative flex h-14 items-center gap-3 rounded-lg border border-dashed border-input px-3 hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
              {draft[key] ? (
                <Image
                  unoptimized
                  width={32}
                  height={32}
                  className="size-8 object-contain"
                  src={draft[key]}
                  alt=""
                />
              ) : (
                <Upload className="size-4 text-muted-foreground" aria-hidden="true" />
              )}
              <span>
                {draft[key] ? 'Replace' : 'Upload'} {key}
              </span>
              <input
                className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-wait"
                id={key}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file)
                    processFile(async () => {
                      try {
                        update({ [key]: await prepare(file, key === 'logo' ? 192 : 48) });
                      } catch {
                        setError('Choose a valid PNG, JPEG or WebP up to 5 MB.');
                      }
                    });
                }}
              />
            </div>
          </div>
        ))}
        <p className="text-xs leading-relaxed text-muted-foreground">
          PNG, JPEG or WebP up to 5 MB. The logo doubles as your browser icon unless you choose an
          override. Saved images and team name are public.
        </p>
        {error && <p role="alert">{error}</p>}
      </fieldset>
      <section
        className="min-w-0 space-y-5 rounded-xl border bg-card p-5"
        aria-label="Live preview"
      >
        <div>
          <h2 className="text-lg font-semibold">Live preview</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Links and button text use a minimum contrast of 4.5:1. We keep your original team
            colors.
          </p>
        </div>
        <div className="space-y-5" aria-live="polite">
          {valid &&
            (['dark', 'light'] as const).map((mode) => (
              <Preview key={mode} mode={mode} brand={draft} />
            ))}
        </div>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2">
        <Button variant="outline" disabled={busy} type="button" onClick={() => update(defaults)}>
          Restore defaults
        </Button>
        {save.isError && (
          <p role="alert">Could not save branding. Check your access and try again.</p>
        )}
        <Button
          disabled={
            busy ||
            !valid ||
            !draft.name.trim() ||
            Object.keys(current).every(
              (key) => current[key as keyof Branding] === draft[key as keyof Branding],
            )
          }
          type="submit"
        >
          {save.isPending ? 'Saving…' : 'Save branding'}
        </Button>
      </div>
    </form>
  );
}
