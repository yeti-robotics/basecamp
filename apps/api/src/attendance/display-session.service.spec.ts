import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { expect, it } from 'vitest';
import { DisplaySessionService } from './display-session.service.js';

function sessions(key: Buffer) {
  return new DisplaySessionService(
    new ConfigService({ BETTER_AUTH_SECRET: key.toString('base64') }),
  );
}

it('uses a stable display signing key distinct from the auth secret', () => {
  const key = Buffer.alloc(32, 1);
  const token = sessions(key).create(3, 0);
  expect(sessions(key).verify(token, 3, 1)).toBe(43_200_000);
  expect(sessions(Buffer.alloc(32, 2)).verify(token, 3, 1)).toBeNull();
  const mac = createHmac('sha256', key.toString('base64'))
    .update('attendance-display:43200000:3')
    .digest('base64url');
  expect(sessions(key).verify(`43200000.${mac}`, 3, 1)).toBeNull();
});
