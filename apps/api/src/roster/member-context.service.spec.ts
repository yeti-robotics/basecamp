import { UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionValidationService } from '../access/session-validation.service.js';
import { MemberContextService } from './member-context.service.js';

const auth = { api: { getSession: vi.fn() } };
const roster = { ensureCurrentMembership: vi.fn() };
const access = { isSuspended: vi.fn() };

function makeService() {
  const sessions = new SessionValidationService(auth as never, access as never);
  return new MemberContextService(sessions, roster as never);
}

describe('MemberContextService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.api.getSession.mockResolvedValue({ user: { id: 'member-1' }, session: {} });
    roster.ensureCurrentMembership.mockResolvedValue(null);
    access.isSuspended.mockResolvedValue(false);
  });

  it('ensures the current season membership for a session that remains active across rollover', async () => {
    await expect(
      makeService().authenticateAndEnsureMembership({ cookie: 'session=test' }),
    ).resolves.toBe('member-1');
    expect(roster.ensureCurrentMembership).toHaveBeenCalledWith('member-1', expect.any(Date));
    expect(auth.api.getSession.mock.calls[0][0].headers.get('cookie')).toBe('session=test');
  });

  it('still authenticates a member when no season is current', async () => {
    roster.ensureCurrentMembership.mockResolvedValue(null);
    await expect(makeService().authenticateAndEnsureMembership({})).resolves.toBe('member-1');
  });

  it('uses the target identity without enrolling them during impersonation', async () => {
    auth.api.getSession.mockResolvedValue({
      user: { id: 'target' },
      session: { impersonatedBy: 'maintainer' },
    });
    await expect(makeService().authenticateAndEnsureMembership({})).resolves.toBe('target');
    expect(roster.ensureCurrentMembership).not.toHaveBeenCalled();
  });

  it('rejects missing sessions before attempting enrollment', async () => {
    auth.api.getSession.mockResolvedValue(null);
    await expect(makeService().authenticateAndEnsureMembership({})).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(roster.ensureCurrentMembership).not.toHaveBeenCalled();
  });

  it('rejects an already authenticated session when its account is suspended', async () => {
    access.isSuspended.mockResolvedValue(true);
    await expect(makeService().authenticateAndEnsureMembership({})).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(roster.ensureCurrentMembership).not.toHaveBeenCalled();
  });
});
