import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AccessService } from './access.service.js';
import { ActiveAccountGuard } from './active-account.guard.js';

function executionContext(userId?: string) {
  const session = userId ? { user: { id: userId } } : null;
  return { switchToHttp: () => ({ getRequest: () => ({ session }) }) } as never;
}

describe('ActiveAccountGuard', () => {
  it('requires the session supplied by Better Auth', async () => {
    const isSuspended = vi.fn();
    const guard = new ActiveAccountGuard({ isSuspended } as unknown as AccessService);
    await expect(guard.canActivate(executionContext())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(isSuspended).not.toHaveBeenCalled();
  });

  it('rejects suspended accounts', async () => {
    const isSuspended = vi.fn().mockResolvedValue(true);
    const guard = new ActiveAccountGuard({ isSuspended } as unknown as AccessService);
    await expect(guard.canActivate(executionContext('member-1'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(isSuspended).toHaveBeenCalledWith('member-1');
  });
});
