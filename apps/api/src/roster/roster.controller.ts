import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { CurrentRoster, MembershipCorrection, OwnMembership } from '@repo/contracts/roster';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { Response } from 'express';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { MemberContextService } from './member-context.service.js';
import { MemberProfileService } from './member-profile.service.js';
import { RosterService } from './roster.service.js';

@Controller('api/roster')
@UseGuards(ActiveAccountGuard)
export class RosterController {
  constructor(
    private readonly memberContext: MemberContextService,
    private readonly authorization: SeasonAuthorizationService,
    private readonly roster: RosterService,
    private readonly memberProfile: MemberProfileService,
  ) {}

  @Get('current')
  @Header('Cache-Control', 'private, no-store')
  async current(
    @Session() session: UserSession,
    @Query('includeRemoved') includeRemoved?: string,
  ): Promise<CurrentRoster<Date>> {
    const userId = await this.memberContext.ensureMembership(session);
    const access = await this.authorization.accessFor(userId);
    if (!access.has('roster.view'))
      throw new ForbiddenException('Roster access is limited to Team Admins and Mentors');
    const canManage = access.has('team.manage');
    if (includeRemoved === 'true' && !canManage) {
      throw new ForbiddenException('Only Team Admins can view removed members');
    }
    const [roster, seasons] = await Promise.all([
      this.roster.currentRoster({
        includeRemoved: canManage && (includeRemoved === 'true' || includeRemoved === 'ifAllowed'),
        includeLinkedProviders: canManage,
      }),
      canManage ? this.roster.listSeasons() : Promise.resolve([]),
    ]);
    return { ...roster, canManage, seasons };
  }

  /** Everything the roster page needs for the current or a selected past season, in one request. */
  @Get('view')
  @Header('Cache-Control', 'private, no-store')
  async view(
    @Session() session: UserSession,
    @Query('seasonId') seasonIdParam?: string,
  ): Promise<CurrentRoster<Date> & { selectedSeasonId?: number }> {
    const seasonId = seasonIdParam === undefined ? undefined : Number(seasonIdParam);
    if (seasonId !== undefined && (!Number.isSafeInteger(seasonId) || seasonId < 1)) {
      throw new BadRequestException('Choose a valid season');
    }
    const userId = await this.memberContext.ensureMembership(session);
    const access = await this.authorization.accessFor(userId);
    if (!access.has('roster.view'))
      throw new ForbiddenException('Roster access is limited to Team Admins and Mentors');
    const canManage = access.has('team.manage');
    if (seasonId === undefined) {
      const [roster, seasons] = await Promise.all([
        this.roster.currentRoster({ includeRemoved: canManage, includeLinkedProviders: canManage }),
        canManage ? this.roster.listSeasons() : Promise.resolve([]),
      ]);
      return { ...roster, canManage, seasons };
    }
    if (!canManage) throw new ForbiddenException('Only Team Admins can view past rosters');
    const [roster, seasons] = await Promise.all([
      this.roster.seasonRoster(seasonId, { includeRemoved: true, includeLinkedProviders: true }),
      this.roster.listSeasons(),
    ]);
    return { ...roster, canManage, seasons, selectedSeasonId: seasonId };
  }

  @Get('seasons/:seasonId')
  @Header('Cache-Control', 'private, no-store')
  async season(
    @Session() session: UserSession,
    @Param('seasonId', ParseIntPipe) seasonId: number,
    @Query('includeRemoved') includeRemoved?: string,
  ) {
    const userId = await this.memberContext.ensureMembership(session);
    const access = await this.authorization.accessFor(userId);
    if (!access.has('team.manage'))
      throw new ForbiddenException('Only Team Admins can view past rosters');
    return this.roster.seasonRoster(seasonId, {
      includeRemoved: includeRemoved === 'true',
      includeLinkedProviders: true,
    });
  }

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  async me(@Session() session: UserSession): Promise<OwnMembership<Date> | null> {
    const userId = await this.memberContext.ensureMembership(session);
    const membership = await this.roster.getOwnCurrent(userId, new Date());
    if (!membership) return null;
    return {
      id: membership.id,
      userId: membership.user_id,
      role: membership.role,
      studentExperience: membership.student_experience,
      state: membership.state,
      joinedAt: membership.joined_at,
      removedAt: membership.removed_at,
    };
  }

  @Get('profile')
  @Header('Cache-Control', 'private, no-store')
  async profile(@Session() session: UserSession) {
    const userId = await this.memberContext.ensureMembership(session);
    return this.memberProfile.profile(userId);
  }

  @Patch('profile')
  @Header('Cache-Control', 'private, no-store')
  async updateProfile(
    @Session() session: UserSession,
    @Body() input: { firstName?: unknown; lastName?: unknown },
    @Headers('x-basecamp-onboarding') onboarding: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const userId = await this.memberContext.ensureMembership(session);
    const updated = await this.memberProfile.setPreferredName(
      userId,
      input?.firstName,
      input?.lastName,
    );
    if (!updated) throw new NotFoundException('Member profile could not be updated');
    if (onboarding === '1') {
      response.cookie('basecamp-welcome', '1', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 60_000,
      });
    }
    return updated;
  }

  @Patch('members/:id')
  @Header('Cache-Control', 'private, no-store')
  async updateCurrent(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) membershipId: number,
    @Body() input: MembershipCorrection,
  ) {
    const actorId = await this.adminActor(session);
    return this.roster.updateCurrentMember(membershipId, input, actorId);
  }

  @Patch('seasons/:seasonId/members/:id')
  @Header('Cache-Control', 'private, no-store')
  async updateSeason(
    @Session() session: UserSession,
    @Param('seasonId', ParseIntPipe) seasonId: number,
    @Param('id', ParseIntPipe) membershipId: number,
    @Body() input: MembershipCorrection,
  ) {
    const actorId = await this.adminActor(session);
    return this.roster.updateSeasonMember(seasonId, membershipId, input, actorId);
  }

  @Post('members/:id/remove')
  @Header('Cache-Control', 'private, no-store')
  async remove(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) membershipId: number,
    @Body() body?: { reason?: string },
  ) {
    const actorId = await this.adminActor(session);
    return this.roster.removeCurrentMember(membershipId, actorId, body?.reason);
  }

  @Post('members/:id/restore')
  @Header('Cache-Control', 'private, no-store')
  async restore(@Session() session: UserSession, @Param('id', ParseIntPipe) membershipId: number) {
    const actorId = await this.adminActor(session);
    return this.roster.restoreCurrentMember(membershipId, actorId);
  }

  private async adminActor(session: UserSession): Promise<string> {
    const userId = await this.memberContext.ensureMembership(session);
    const access = await this.authorization.accessFor(userId);
    if (!access.has('team.manage')) throw new ForbiddenException('Team Admin access is required');
    return userId;
  }
}
