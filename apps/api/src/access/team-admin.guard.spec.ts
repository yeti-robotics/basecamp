import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { TeamAdminGuard } from './team-admin.guard.js';

function executionContext(request: object) {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as never;
}

describe('TeamAdminGuard', () => {
  const allows = vi.fn();
  const guard = new TeamAdminGuard({ allows } as unknown as SeasonAuthorizationService);

  beforeEach(() => vi.clearAllMocks());

  it('requires the identity attached by SessionGuard', async () => {
    await expect(guard.canActivate(executionContext({}))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(allows).not.toHaveBeenCalled();
  });

  it('rejects users without effective Team Admin access', async () => {
    allows.mockResolvedValue(false);
    await expect(
      guard.canActivate(executionContext({ actor: { userId: 'member-1', impersonatedBy: null } })),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(allows).toHaveBeenCalledWith('member-1', 'team.manage');
  });

  it('allows an effective active Team Admin', async () => {
    allows.mockResolvedValue(true);
    await expect(
      guard.canActivate(executionContext({ actor: { userId: 'admin-1', impersonatedBy: null } })),
    ).resolves.toBe(true);
  });
});
