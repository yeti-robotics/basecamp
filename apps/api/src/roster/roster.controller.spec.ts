import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthModule, type UserSession } from '@thallesp/nestjs-better-auth';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessService } from '../access/access.service.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { MemberContextService } from './member-context.service.js';
import { MemberProfileService } from './member-profile.service.js';
import { RosterController } from './roster.controller.js';
import { RosterService } from './roster.service.js';

const memberContext = { ensureMembership: vi.fn() };
const authorization = { accessFor: vi.fn() };
const roster = {
  currentRoster: vi.fn(),
  listSeasons: vi.fn(),
  seasonRoster: vi.fn(),
  getOwnCurrent: vi.fn(),
  updateCurrentMember: vi.fn(),
  updateSeasonMember: vi.fn(),
  removeCurrentMember: vi.fn(),
  restoreCurrentMember: vi.fn(),
};
const memberProfile = { profile: vi.fn(), setPreferredName: vi.fn() };
const session = { user: { id: 'member-1' }, session: {} } as UserSession;
const current = {
  season: { id: 3, name: '2026–27', startsOn: '2026-05-15', endsOn: '2027-05-14' },
  members: [
    {
      id: 5,
      userId: 'member-1',
      name: 'Alex Member',
      role: 'student',
      studentExperience: 'veteran',
    },
  ],
};

function makeController() {
  return new RosterController(
    memberContext as never,
    authorization as never,
    roster as never,
    memberProfile as never,
  );
}

describe('RosterController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memberContext.ensureMembership.mockResolvedValue('member-1');
    authorization.accessFor.mockResolvedValue(new Set(['roster.view', 'season.view']));
    roster.currentRoster.mockResolvedValue(current);
    roster.listSeasons.mockResolvedValue([]);
    roster.seasonRoster.mockResolvedValue({ season: current.season, members: current.members });
    roster.getOwnCurrent.mockResolvedValue({
      id: 5,
      user_id: 'member-1',
      role: 'student',
      student_experience: 'veteran',
      state: 'active',
      joined_at: new Date('2026-05-15T12:00:00.000Z'),
      removed_at: null,
    });
  });

  it('allows a Mentor to read the current roster', async () => {
    await expect(makeController().current(session, 'false')).resolves.toEqual({
      ...current,
      canManage: false,
      seasons: [],
    });
    expect(roster.currentRoster).toHaveBeenCalledWith({
      includeRemoved: false,
      includeLinkedProviders: false,
    });
  });

  it('allows only a Team Admin to read past rosters', async () => {
    authorization.accessFor.mockResolvedValue(new Set(['roster.view', 'season.view']));
    await expect(makeController().season(session, 2)).rejects.toBeInstanceOf(ForbiddenException);
    authorization.accessFor.mockResolvedValue(
      new Set(['roster.view', 'season.view', 'team.manage']),
    );
    await expect(makeController().season(session, 2)).resolves.toEqual({
      season: current.season,
      members: current.members,
    });
  });

  describe('roster view', () => {
    const teamAdmin = new Set(['roster.view', 'season.view', 'team.manage']);
    const pastSeason = { ...current.season, id: 2, name: '2025–26', readOnly: true };
    const seasons = [current.season, pastSeason];

    it('gives a Team Admin the selected past season, season choices, and removed members at once', async () => {
      authorization.accessFor.mockResolvedValue(teamAdmin);
      roster.listSeasons.mockResolvedValue(seasons);
      roster.seasonRoster.mockResolvedValue({ season: pastSeason, members: current.members });

      await expect(makeController().view(session, '2')).resolves.toEqual({
        season: pastSeason,
        members: current.members,
        canManage: true,
        seasons,
        selectedSeasonId: 2,
      });
      expect(roster.seasonRoster).toHaveBeenCalledWith(2, {
        includeRemoved: true,
        includeLinkedProviders: true,
      });
      expect(roster.currentRoster).not.toHaveBeenCalled();
    });

    it('gives a Team Admin the current season with removed members when none is selected', async () => {
      authorization.accessFor.mockResolvedValue(teamAdmin);
      roster.listSeasons.mockResolvedValue(seasons);

      await expect(makeController().view(session)).resolves.toEqual({
        ...current,
        canManage: true,
        seasons,
      });
      expect(roster.currentRoster).toHaveBeenCalledWith({
        includeRemoved: true,
        includeLinkedProviders: true,
      });
      expect(roster.seasonRoster).not.toHaveBeenCalled();
    });

    it('limits a Mentor to current active members and no past seasons', async () => {
      await expect(makeController().view(session)).resolves.toEqual({
        ...current,
        canManage: false,
        seasons: [],
      });
      expect(roster.currentRoster).toHaveBeenCalledWith({
        includeRemoved: false,
        includeLinkedProviders: false,
      });
      expect(roster.listSeasons).not.toHaveBeenCalled();
      await expect(makeController().view(session, '2')).rejects.toBeInstanceOf(ForbiddenException);
      expect(roster.seasonRoster).not.toHaveBeenCalled();
    });

    it('keeps Students and Student Leaders on their own assignment view', async () => {
      authorization.accessFor.mockResolvedValue(new Set(['season.view']));

      await expect(makeController().view(session)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(makeController().view(session, '2')).rejects.toBeInstanceOf(ForbiddenException);
      expect(roster.currentRoster).not.toHaveBeenCalled();
      expect(roster.seasonRoster).not.toHaveBeenCalled();
    });

    it.each(['0', '-1', '2.5', 'abc', ''])(
      'rejects the season id %j before looking anything up',
      async (seasonId) => {
        await expect(makeController().view(session, seasonId)).rejects.toBeInstanceOf(
          BadRequestException,
        );
        expect(memberContext.ensureMembership).not.toHaveBeenCalled();
      },
    );

    it('fails instead of falling back to the current season when the selected one is missing', async () => {
      authorization.accessFor.mockResolvedValue(teamAdmin);
      roster.seasonRoster.mockRejectedValue(new NotFoundException('Season not found'));

      await expect(makeController().view(session, '9')).rejects.toBeInstanceOf(NotFoundException);
      expect(roster.currentRoster).not.toHaveBeenCalled();
    });
  });

  it('prevents Students and Student Leaders from enumerating the roster', async () => {
    authorization.accessFor.mockResolvedValue(new Set([]));
    await expect(makeController().current(session, 'false')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(roster.currentRoster).not.toHaveBeenCalled();
  });

  it('lets a member read only their own current assignment', async () => {
    await expect(makeController().me(session)).resolves.toEqual({
      id: 5,
      userId: 'member-1',
      role: 'student',
      studentExperience: 'veteran',
      state: 'active',
      joinedAt: new Date('2026-05-15T12:00:00.000Z'),
      removedAt: null,
    });
    expect(roster.getOwnCurrent).toHaveBeenCalledWith('member-1', expect.any(Date));
  });

  it('reads and updates only the authenticated member profile', async () => {
    const profile = { name: 'Alex Member', preferredName: 'Sam Rivers' };
    memberProfile.profile.mockResolvedValue(profile);
    memberProfile.setPreferredName.mockResolvedValue(profile);
    const cookie = vi.fn();

    await expect(makeController().profile(session)).resolves.toEqual(profile);
    await expect(
      makeController().updateProfile(session, { firstName: 'Sam', lastName: 'Rivers' }, '1', {
        cookie,
      } as never),
    ).resolves.toEqual(profile);
    expect(memberContext.ensureMembership).toHaveBeenCalledWith(session);
    expect(cookie).toHaveBeenCalledWith(
      'basecamp-welcome',
      '1',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', maxAge: 60_000, path: '/' }),
    );
    await makeController().updateProfile(
      session,
      { firstName: 'Sam', lastName: 'Rivers' },
      undefined,
      { cookie } as never,
    );
    expect(cookie).toHaveBeenCalledOnce();
    expect(memberProfile.profile).toHaveBeenCalledWith('member-1');
    expect(memberProfile.setPreferredName).toHaveBeenCalledWith('member-1', 'Sam', 'Rivers');
    expect(authorization.accessFor).not.toHaveBeenCalled();
  });

  it('reports a profile update that does not match a member', async () => {
    memberProfile.setPreferredName.mockResolvedValue(null);
    const cookie = vi.fn();

    await expect(
      makeController().updateProfile(session, { firstName: 'Sam', lastName: 'Rivers' }, '1', {
        cookie,
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(cookie).not.toHaveBeenCalled();
  });

  it('does not include removed members unless a Team Admin explicitly requests them', async () => {
    authorization.accessFor.mockResolvedValue(new Set(['roster.view', 'season.view']));
    await expect(makeController().current(session, 'true')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    authorization.accessFor.mockResolvedValue(
      new Set(['roster.view', 'season.view', 'team.manage']),
    );
    await makeController().current(session, 'true');
    expect(roster.currentRoster).toHaveBeenLastCalledWith({
      includeRemoved: true,
      includeLinkedProviders: true,
    });
  });

  it.each([false, true])(
    'limits optional removed members and providers to admins (canManage=%s)',
    async (canManage) => {
      if (canManage)
        authorization.accessFor.mockResolvedValue(new Set(['roster.view', 'team.manage']));
      await makeController().current(session, 'ifAllowed');
      expect(roster.currentRoster).toHaveBeenCalledWith({
        includeRemoved: canManage,
        includeLinkedProviders: canManage,
      });
    },
  );

  it('returns an empty roster when the current season has no members', async () => {
    roster.currentRoster.mockResolvedValue({ season: current.season, members: [] });
    await expect(makeController().current(session, 'false')).resolves.toMatchObject({
      members: [],
    });
  });

  it('allows only Team Admins to correct current and explicitly selected past assignments', async () => {
    const input = { role: 'student_leader', studentExperience: 'veteran' };
    authorization.accessFor.mockResolvedValue(new Set(['roster.view', 'season.view']));
    await expect(makeController().updateCurrent(session, 5, input as never)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    authorization.accessFor.mockResolvedValue(
      new Set(['roster.view', 'season.view', 'team.manage']),
    );
    roster.updateCurrentMember.mockResolvedValue({ id: 5 });
    roster.updateSeasonMember.mockResolvedValue({ id: 5 });
    await expect(makeController().updateCurrent(session, 5, input as never)).resolves.toEqual({
      id: 5,
    });
    await expect(makeController().updateSeason(session, 2, 5, input as never)).resolves.toEqual({
      id: 5,
    });
    expect(roster.updateCurrentMember).toHaveBeenCalledWith(5, input, 'member-1');
    expect(roster.updateSeasonMember).toHaveBeenCalledWith(2, 5, input, 'member-1');
  });

  it('requires Team Admin access for season removal and restoration', async () => {
    authorization.accessFor.mockResolvedValue(new Set(['roster.view', 'season.view']));
    await expect(makeController().remove(session, 5)).rejects.toBeInstanceOf(ForbiddenException);
    authorization.accessFor.mockResolvedValue(
      new Set(['roster.view', 'season.view', 'team.manage']),
    );
    roster.removeCurrentMember.mockResolvedValue({ id: 5, state: 'removed' });
    roster.restoreCurrentMember.mockResolvedValue({ id: 5, state: 'active' });
    await expect(makeController().remove(session, 5)).resolves.toMatchObject({ state: 'removed' });
    await expect(makeController().restore(session, 5)).resolves.toMatchObject({ state: 'active' });
  });

  it('validates the membership ID before an authenticated request can enroll the actor', async () => {
    const ensureCurrentMembership = vi.fn();
    const getSession = vi.fn(async () => session);
    const auth = { options: {}, api: { getSession } };
    authorization.accessFor.mockResolvedValue(new Set(['team.manage']));
    roster.updateCurrentMember.mockResolvedValue({ id: 5 });
    const fixture = await Test.createTestingModule({
      imports: [AuthModule.forRoot({ auth, disableControllers: true })],
      controllers: [RosterController],
      providers: [
        MemberContextService,
        { provide: AccessService, useValue: { isSuspended: async () => false } },
        { provide: SeasonAuthorizationService, useValue: authorization },
        { provide: RosterService, useValue: { ...roster, ensureCurrentMembership } },
        { provide: MemberProfileService, useValue: memberProfile },
      ],
    }).compile();
    const app = await fixture.createNestApplication().init();
    try {
      const correct = (id: string) =>
        request(app.getHttpServer()).patch(`/api/roster/members/${id}`).send({ role: 'mentor' });
      await correct('invalid').expect(400);
      expect(ensureCurrentMembership).not.toHaveBeenCalled();
      expect(roster.updateCurrentMember).not.toHaveBeenCalled();

      await correct('5').expect(200, { id: 5 });
      expect(ensureCurrentMembership).toHaveBeenCalledWith(session.user.id, expect.any(Date));
      expect(roster.updateCurrentMember).toHaveBeenCalledWith(
        5,
        { role: 'mentor' },
        session.user.id,
      );
      expect(getSession).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });
});
