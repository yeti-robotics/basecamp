import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, SessionGuard } from '../access/session.guard.js';
import { type OpportunityInput, OutreachService } from './outreach.service.js';
import type { CreditInput } from './outreach-credit.js';

@Controller('api/outreach')
@UseGuards(SessionGuard)
export class OutreachController {
  constructor(private readonly outreach: OutreachService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() request: AuthenticatedRequest) {
    return this.outreach.list(this.actor(request));
  }

  @Post()
  create(@Req() request: AuthenticatedRequest, @Body() input: OpportunityInput) {
    return this.outreach.save(this.actor(request), input);
  }

  @Put(':id')
  edit(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: OpportunityInput,
  ) {
    return this.outreach.save(this.actor(request), input, id);
  }

  @Post(':id/cancel')
  cancel(@Req() request: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.cancel(this.actor(request), id);
  }

  @Post(':id/register')
  register(@Req() request: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.register(this.actor(request), id);
  }

  @Post(':id/withdraw')
  withdraw(@Req() request: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.withdraw(this.actor(request), id);
  }

  @Get(':id/participants')
  @Header('Cache-Control', 'private, no-store')
  participants(@Req() request: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.participants(this.actor(request), id);
  }

  @Post(':id/participants/:userId')
  manageParticipant(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId') userId: string,
    @Body('registered') registered: unknown,
  ) {
    return this.outreach.manageParticipant(this.actor(request), id, userId, registered);
  }

  @Get(':id/eligible-participants')
  @Header('Cache-Control', 'private, no-store')
  eligibleParticipants(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.outreach.eligibleParticipants(this.actor(request), id);
  }

  @Post(':id/participants/:userId/credit')
  approve(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId') userId: string,
    @Body() input: CreditInput,
  ) {
    return this.outreach.credit(this.actor(request), id, userId, input, false);
  }

  @Patch(':id/participants/:userId/credit')
  correct(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId') userId: string,
    @Body() input: CreditInput,
  ) {
    return this.outreach.credit(this.actor(request), id, userId, input, true);
  }

  private actor(request: AuthenticatedRequest) {
    if (!request.authUserId) throw new UnauthorizedException();
    return request.authUserId;
  }
}
