import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { expect, it } from 'vitest';
import { BrandingController } from './branding.controller.js';

const controller = new BrandingController({} as never, {} as never);
const admin = { session: {}, user: { id: 'admin' } } as UserSession;
const brand = { name: 'Robotics', primary: '#591616', secondary: '#e86d38' };

it.each([
  { name: '  ' },
  { primary: 'url(https://example.org)' },
  { secondary: '#abcd' },
  { logo: 'https://example.org/logo.png' },
  { favicon: 'data:image/webp;base64,UklGRgAAAABXRUJQ' },
])('rejects invalid public branding %j', async (patch) => {
  await expect(controller.save(admin, { ...brand, ...patch })).rejects.toThrow(BadRequestException);
});

it('forbids changing team branding during impersonation', async () => {
  const viewer = { session: { impersonatedBy: 'maintainer' } } as unknown as UserSession;
  await expect(controller.save(viewer, brand)).rejects.toThrow(ForbiddenException);
});
