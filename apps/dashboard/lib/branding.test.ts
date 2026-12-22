import { expect, it } from 'vitest';
import { contrast, defaults, palette } from './branding';

it('measures WCAG relative luminance and prioritizes a readable team color', () => {
  expect(contrast('#000000', '#ffffff')).toBe(21);
  const team = { ...defaults, primary: '#591616', secondary: '#e86d38' };
  expect(palette(team, 'dark').action).toBe(team.secondary);
  expect(palette(team, 'light').action).toBe(team.primary);
});
it.each(['#ffffff', '#000000', '#ffdc00', '#777777', '#121212', '#0000ff'])(
  'keeps %s legible in both modes without a usable second color',
  (primary) => {
    for (const mode of ['dark', 'light'] as const) {
      const result = palette({ ...defaults, primary, secondary: primary }, mode);
      expect(result.ratio).toBeGreaterThanOrEqual(4.5);
      expect(result.label).toBeGreaterThanOrEqual(4.5);
    }
  },
);
