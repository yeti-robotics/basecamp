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
  UnauthorizedException,
  UnsupportedMediaTypeException,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, Matches } from 'class-validator';
import type { Request } from 'express';
import { type AuthenticatedRequest, SessionGuard } from '../access/session.guard.js';
import { MemberContextService } from '../roster/member-context.service.js';
import { AttendanceService } from './attendance.service.js';
import { AttendanceWebThrottlerGuard } from './attendance-web-throttler.guard.js';

class AttendanceCodeDto {
  @IsString()
  @Matches(/^[0-9]{4}$/)
  code!: string;
}

const codeBody = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

function actorId(request: AuthenticatedRequest): string {
  if (!request.authUserId) throw new UnauthorizedException();
  return request.authUserId;
}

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

function submissionActor(request: AuthenticatedRequest): string {
  const userId = actorId(request);
  if (!request.is('application/json')) {
    throw new UnsupportedMediaTypeException('Send the attendance code as JSON');
  }
  return userId;
}

@Controller('api/attendance')
export class AttendanceController {
  constructor(
    private readonly memberContext: MemberContextService,
    private readonly attendance: AttendanceService,
  ) {}

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  async overview(@Req() request: Request) {
    const userId = await this.memberContext.authenticateAndEnsureMembership(request.headers);
    return this.attendance.overview(userId);
  }

  @Get('session')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  async currentSession(@Req() request: AuthenticatedRequest) {
    const result = await this.attendance.currentSessionForWebUser(actorId(request));
    if (result.isErr()) throw attendanceError(result.error);
    return { checkedInAt: result.value?.checkedInAt ?? null };
  }

  @Post('check-in')
  @UseGuards(SessionGuard, AttendanceWebThrottlerGuard)
  @Throttle({ attendance: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  async checkIn(@Req() request: AuthenticatedRequest, @Body(codeBody) body: AttendanceCodeDto) {
    const userId = submissionActor(request);
    const result = await this.attendance.signInForWebUser(userId, body.code);
    if (result.isErr()) throw attendanceError(result.error);
    return { message: 'Signed in successfully' };
  }

  @Post('check-out')
  @UseGuards(SessionGuard, AttendanceWebThrottlerGuard)
  @Throttle({ attendance: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  async checkOut(@Req() request: AuthenticatedRequest, @Body(codeBody) body: AttendanceCodeDto) {
    const userId = submissionActor(request);
    const result = await this.attendance.signOutForWebUser(userId, body.code);
    if (result.isErr()) throw attendanceError(result.error);
    return { message: 'Signed out successfully' };
  }
}
