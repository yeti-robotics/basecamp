import type { Branding } from '@repo/contracts/branding';
export const defaults: Branding = {
  name: 'YETI Robotics',
  primary: '#2599d2',
  secondary: '#146290',
  logo: null,
  favicon: null,
};
export type Mode = 'dark' | 'light';
export const validColor = (color: string) => /^#[a-f0-9]{6}$/i.test(color);
function rgb(color: string) {
  return [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
}
function luminance(color: string) {
  return rgb(color).reduce((sum, channel, i) => {
    const v = channel / 255;
    return (
      sum + [0.2126, 0.7152, 0.0722][i]! * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    );
  }, 0);
}
export function contrast(a: string, b: string) {
  const x = luminance(a) + 0.05,
    y = luminance(b) + 0.05;
  return Math.max(x / y, y / x);
}

// Keep team artwork exact. Only adapt interactive colors for each surface.
export function palette({ primary, secondary }: Branding, mode: Mode) {
  const dark = mode === 'dark';
  const background = dark ? '#050505' : '#ffffff';
  const ink = dark ? '#08151c' : '#ffffff';
  const readable = (color: string) =>
    contrast(color, ink) >= 4.5 && contrast(color, dark ? '#171717' : '#f5f5f5') >= 4.5;
  let action = primary;
  let source = 'Primary';
  if (!readable(primary)) {
    const channels = rgb(secondary);
    if (readable(secondary) && Math.max(...channels) - Math.min(...channels) > 30) {
      action = secondary;
      source = 'Secondary';
    } else {
      source = dark ? 'Lightened primary' : 'Darkened primary';
      const base = rgb(primary);
      for (let step = 1; step <= 100 && !readable(action); step++) {
        action =
          '#' +
          base
            .map((c) =>
              Math.round(c + (((dark ? 255 : 0) - c) * step) / 100)
                .toString(16)
                .padStart(2, '0'),
            )
            .join('');
      }
    }
  }
  return {
    action,
    source,
    ink,
    background,
    original: contrast(primary, background),
    ratio: contrast(action, background),
    label: contrast(action, ink),
  };
}
export function tabIcon(brand: Branding) {
  return (
    brand.favicon ?? brand.logo?.replace('/branding/logo?', '/branding/favicon?') ?? '/favicon.ico'
  );
}
