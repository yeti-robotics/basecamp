import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  InternalServerErrorException,
  Post,
  Req,
  UnsupportedMediaTypeException,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AttendanceOverview, AttendanceSession, Progress } from '@repo/contracts/attendance';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { IsString, Matches } from 'class-validator';
import type { Request } from 'express';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { MemberContextService } from '../roster/member-context.service.js';
import { AttendanceService } from './attendance.service.js';
import { AttendanceOverviewService } from './attendance-overview.service.js';
import { AttendanceWebThrottlerGuard } from './attendance-web-throttler.guard.js';

class AttendanceCodeDto {
  @IsString()
  @Matches(/^[0-9]{4}$/)
  code!: string;
}

const codeBody = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

function attendanceError(error: Error): Error {
  if (error instanceof ForbiddenException) {
    return new ForbiddenException('An active season membership is required');
  }
  switch (error.message) {
    case 'Invalid attendance code':
      return new BadRequestException('Invalid attendance code');
    case 'User is already signed in':
    case 'User is already signed out':
    case 'User was not signed out because they have not signed in yet':
      return new ConflictException(error.message);
    case 'Account is suspended':
    case 'No active season membership':
    case 'Season membership is removed':
      return new ForbiddenException('An active season membership is required');
    default:
      return new InternalServerErrorException('Attendance could not be updated. Try again.');
  }
}

function requireJson(request: Request): void {
  if (!request.is('application/json')) {
    throw new UnsupportedMediaTypeException('Send the attendance code as JSON');
  }
}

@Controller('api/attendance')
@UseGuards(ActiveAccountGuard)
export class AttendanceController {
  constructor(
    private readonly memberContext: MemberContextService,
    private readonly attendance: AttendanceService,
    private readonly attendanceOverview: AttendanceOverviewService,
  ) {}

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  async overview(@Session() session: UserSession): Promise<AttendanceOverview> {
    const userId = await this.memberContext.ensureMembership(session);
    return this.attendanceOverview.overview(userId);
  }

  @Get('member-progress')
  @Header('Cache-Control', 'private, no-store')
  async memberProgress(@Session() session: UserSession): Promise<Progress[]> {
    return this.attendance.memberProgress(session.user.id);
  }

  @Get('session')
  @Header('Cache-Control', 'private, no-store')
  async currentSession(@Session() session: UserSession): Promise<AttendanceSession> {
    const result = await this.attendance.currentSessionForWebUser(session.user.id);
    if (result.isErr()) throw attendanceError(result.error);
    return { checkedInAt: result.value?.checkedInAt ?? null };
  }

  @Post('check-in')
  @UseGuards(AttendanceWebThrottlerGuard)
  @Throttle({ attendance: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  async checkIn(
    @Session() session: UserSession,
    @Req() request: Request,
    @Body(codeBody) body: AttendanceCodeDto,
  ) {
    requireJson(request);
    const result = await this.attendance.signInForWebUser(session.user.id, body.code);
    if (result.isErr()) throw attendanceError(result.error);
    return { message: 'Signed in successfully' };
  }

  @Post('check-out')
  @UseGuards(AttendanceWebThrottlerGuard)
  @Throttle({ attendance: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  async checkOut(
    @Session() session: UserSession,
    @Req() request: Request,
    @Body(codeBody) body: AttendanceCodeDto,
  ) {
    requireJson(request);
    const result = await this.attendance.signOutForWebUser(session.user.id, body.code);
    if (result.isErr()) throw attendanceError(result.error);
    return { message: 'Signed out successfully' };
  }
}
