import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { user } from '../database/schema/auth.js';
import { MemberProfileService } from './member-profile.service.js';

const userId = 'member-1';
const database = { select: vi.fn(), update: vi.fn() };

function makeService() {
  return new MemberProfileService({ db: database } as never);
}

describe('MemberProfileService', () => {
  beforeEach(() => vi.resetAllMocks());

  it('returns the authenticated member profile', async () => {
    database.select.mockReturnValue({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn().mockResolvedValue([{ name: 'Alex Member', preferredName: null }]),
        })),
      })),
    });
    await expect(makeService().profile(userId)).resolves.toEqual({
      name: 'Alex Member',
      preferredName: null,
    });
  });

  it('normalizes and saves a preferred name for the authenticated member', async () => {
    const returning = vi
      .fn()
      .mockResolvedValue([{ name: 'Alex Member', preferredName: 'Sam Lee Rivers' }]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    database.update.mockReturnValue({ set });

    await expect(
      makeService().setPreferredName(userId, '  Sam   Lee  ', ' Rivers  '),
    ).resolves.toEqual({
      name: 'Alex Member',
      preferredName: 'Sam Lee Rivers',
    });
    expect(database.update).toHaveBeenCalledExactlyOnceWith(user);
    expect(set).toHaveBeenCalledWith({
      firstName: 'Sam Lee',
      lastName: 'Rivers',
      preferredName: 'Sam Lee Rivers',
    });
    expect(where).toHaveBeenCalledOnce();
  });

  it.each([
    [' ', 'Lee'],
    ['Sam', '  '],
    ['Sam Lee', undefined],
    [42, 'Lee'],
    ['a'.repeat(79), 'B'],
  ])('rejects invalid name parts %s / %s before writing', async (first, last) => {
    await expect(makeService().setPreferredName(userId, first, last)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(database.update).not.toHaveBeenCalled();
  });
});
