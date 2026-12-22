import type { UserSession } from '@thallesp/nestjs-better-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberContextService } from './member-context.service.js';

const roster = { ensureCurrentMembership: vi.fn() };
const memberContext = new MemberContextService(roster as never);
const session = { user: { id: 'member-1' }, session: {} } as UserSession;

describe('MemberContextService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roster.ensureCurrentMembership.mockResolvedValue({ id: 1 });
  });

  it('ensures the current season membership for a session that remains active across rollover', async () => {
    await expect(memberContext.ensureMembership(session)).resolves.toBe('member-1');
    expect(roster.ensureCurrentMembership).toHaveBeenCalledWith('member-1', expect.any(Date));
  });

  it('returns the actor identity when no season is current', async () => {
    roster.ensureCurrentMembership.mockResolvedValue(null);
    await expect(memberContext.ensureMembership(session)).resolves.toBe('member-1');
  });

  it('uses the target identity without enrolling them during impersonation', async () => {
    const impersonated = {
      user: { ...session.user, id: 'target' },
      session: { ...session.session, impersonatedBy: 'maintainer' },
    };
    await expect(memberContext.ensureMembership(impersonated)).resolves.toBe('target');
    expect(roster.ensureCurrentMembership).not.toHaveBeenCalled();
  });
});
