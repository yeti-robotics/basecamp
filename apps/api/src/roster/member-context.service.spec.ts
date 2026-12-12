import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberContextService } from './member-context.service.js';

const roster = { ensureCurrentMembership: vi.fn() };
const memberContext = new MemberContextService(roster as never);

describe('MemberContextService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roster.ensureCurrentMembership.mockResolvedValue({ id: 1 });
  });

  it('ensures the current season membership for a session that remains active across rollover', async () => {
    await expect(
      memberContext.ensureMembership({ userId: 'member-1', impersonatedBy: null }),
    ).resolves.toBe('member-1');
    expect(roster.ensureCurrentMembership).toHaveBeenCalledWith('member-1', expect.any(Date));
  });

  it('returns the actor identity when no season is current', async () => {
    roster.ensureCurrentMembership.mockResolvedValue(null);
    await expect(
      memberContext.ensureMembership({ userId: 'member-1', impersonatedBy: null }),
    ).resolves.toBe('member-1');
  });

  it('uses the target identity without enrolling them during impersonation', async () => {
    await expect(
      memberContext.ensureMembership({ userId: 'target', impersonatedBy: 'maintainer' }),
    ).resolves.toBe('target');
    expect(roster.ensureCurrentMembership).not.toHaveBeenCalled();
  });
});
