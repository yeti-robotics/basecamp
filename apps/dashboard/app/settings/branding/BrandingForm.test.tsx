import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { defaults } from '@/lib/branding';
import { renderDashboard } from '@/src/render-dashboard';
import { BrandingForm } from './BrandingForm';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('follows saved settings and previews readable colors without replacing the original palette', () => {
  const { rerender } = renderDashboard(<BrandingForm current={defaults} />);
  rerender(<BrandingForm current={{ ...defaults, name: 'Robotics' }} />);
  expect(screen.getByLabelText('Team display name')).toHaveValue('Robotics');
  const primary = screen.getByLabelText('primary hex');
  const save = screen.getByRole('button', { name: 'Save branding' });
  fireEvent.change(primary, { target: { value: '591616' } });
  expect(save).toBeDisabled();
  fireEvent.blur(primary);
  fireEvent.change(screen.getByLabelText('secondary hex'), { target: { value: '#e86d38' } });
  expect(primary).toHaveValue('#591616');
  expect(screen.getByText('Secondary · #e86d38')).toBeVisible();
  expect(screen.getByText('Primary · #591616')).toBeVisible();
  expect(save).toBeEnabled();
});

it('keeps rejected edits for retry, preserves unchanged images and explicitly clears removed images', async () => {
  const request = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
  vi.stubGlobal('fetch', request);
  renderDashboard(
    <BrandingForm
      current={{ ...defaults, name: 'Summit', logo: '/logo.png', favicon: '/icon.png' }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Remove favicon' }));
  const save = screen.getByRole('button', { name: 'Save branding' });
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(refresh).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Remove favicon' })).toBeNull();
  fireEvent.click(save);
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(request).toHaveBeenCalledTimes(2);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe('/api/access/branding');
    expect(JSON.parse(init.body)).toStrictEqual({
      name: 'Summit',
      primary: defaults.primary,
      secondary: defaults.secondary,
      favicon: null,
    });
  }
});

it('stages reset locally and rejects unsupported uploads before saving', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  renderDashboard(<BrandingForm current={{ ...defaults, name: 'Summit', logo: '/logo.png' }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
  expect(screen.getByLabelText('Team display name')).toHaveValue(defaults.name);
  expect(screen.queryByRole('button', { name: 'Remove logo' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Team logo'), {
    target: { files: [new File(['invalid'], 'logo.svg', { type: 'image/svg+xml' })] },
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose a valid PNG');
  expect(request).not.toHaveBeenCalled();
});
