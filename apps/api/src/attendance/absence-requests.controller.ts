import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { Request } from 'express';
import { z } from 'zod';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { AbsenceRequestsService } from './absence-requests.service.js';

const submission = z.strictObject({
  eventId: z.int().positive().max(2147483647),
  reason: z.string().trim().min(1).max(500),
});
const review = z.strictObject({ decision: z.enum(['approved', 'declined']) });

function requireJson(request: Request) {
  if (!request.is('application/json'))
    throw new UnsupportedMediaTypeException('Send the absence request as JSON');
}

@Controller('api/attendance/absence-requests')
@UseGuards(ActiveAccountGuard)
export class AbsenceRequestsController {
  constructor(private readonly requests: AbsenceRequestsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  own(@Session() session: UserSession) {
    return this.requests.own(session.user.id);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  submit(@Session() session: UserSession, @Req() request: Request, @Body() body: unknown) {
    requireJson(request);
    const parsed = submission.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Choose a meeting and enter a reason of up to 500 characters');
    return this.requests.submit(session.user.id, parsed.data.eventId, parsed.data.reason);
  }

  @Get('pending')
  @Header('Cache-Control', 'private, no-store')
  pending(@Session() session: UserSession) {
    return this.requests.pending(session.user.id);
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  decide(
    @Session() session: UserSession,
    @Req() request: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    requireJson(request);
    const parsed = review.safeParse(body);
    if (!parsed.success || id < 1 || id > 2147483647)
      throw new BadRequestException('Choose a valid request and decision');
    return this.requests.review(session.user.id, id, parsed.data.decision);
  }
}
