import { ForbiddenException } from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SeasonsController } from './seasons.controller.js';

const memberContext = { ensureMembership: vi.fn() };

const seasons = {
  viewFor: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
};
const session = { user: { id: 'user-1' }, session: {} } as UserSession;

function makeController() {
  return new SeasonsController(memberContext as never, seasons as never);
}

describe('SeasonsController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memberContext.ensureMembership.mockImplementation(
      async (session: UserSession) => session.user.id,
    );
  });

  it('does not read seasons if enrollment fails', async () => {
    memberContext.ensureMembership.mockRejectedValue(new ForbiddenException());
    await expect(makeController().list(session)).rejects.toBeInstanceOf(ForbiddenException);
    expect(seasons.viewFor).not.toHaveBeenCalled();
  });

  it('returns season list and read/manage permissions for the signed-in member', async () => {
    const result = { seasons: [season], canManage: false, canBootstrap: false, currentSeasonId: 4 };
    seasons.viewFor.mockResolvedValue(result);
    await expect(makeController().list(session)).resolves.toEqual(result);
    expect(seasons.viewFor).toHaveBeenCalledWith('user-1');
  });

  it('passes authenticated user identity into create and update actions', async () => {
    const input = { name: '2027–28', startsOn: '2027-05-15', endsOn: '2028-05-14' };
    seasons.create.mockResolvedValue(season);
    seasons.update.mockResolvedValue(season);
    await expect(makeController().create(session, input)).resolves.toEqual(season);
    await expect(makeController().update(session, 4, input)).resolves.toEqual(season);
    expect(seasons.create).toHaveBeenCalledWith(input, 'user-1');
    expect(seasons.update).toHaveBeenCalledWith(4, input, 'user-1');
  });

  it('does not require a season membership to reach the first-season bootstrap action', async () => {
    seasons.create.mockResolvedValue(season);
    await expect(
      makeController().create(
        { ...session, user: { ...session.user, id: 'bootstrap-user' } },
        {
          name: season.name,
          startsOn: season.startsOn,
          endsOn: season.endsOn,
        },
      ),
    ).resolves.toEqual(season);
    expect(seasons.create).toHaveBeenCalledWith(
      { name: season.name, startsOn: season.startsOn, endsOn: season.endsOn },
      'bootstrap-user',
    );
  });
});

const season = { id: 4, name: '2027–28', startsOn: '2027-05-15', endsOn: '2028-05-14' };
