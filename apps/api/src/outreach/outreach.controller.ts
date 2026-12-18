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
  UseGuards,
} from '@nestjs/common';
import type { OpportunityInput } from '@repo/contracts/outreach';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { OutreachService } from './outreach.service.js';
import type { CreditInput } from './outreach-credit.js';

@Controller('api/outreach')
@UseGuards(ActiveAccountGuard)
export class OutreachController {
  constructor(private readonly outreach: OutreachService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Session() session: UserSession) {
    return this.outreach.list(session.user.id);
  }

  @Post()
  create(@Session() session: UserSession, @Body() input: OpportunityInput) {
    return this.outreach.save(session.user.id, input);
  }

  @Put(':id')
  edit(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: OpportunityInput,
  ) {
    return this.outreach.save(session.user.id, input, id);
  }

  @Patch(':id/reach')
  reach(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: unknown,
  ) {
    return this.outreach.saveReach(session.user.id, id, input);
  }

  @Post(':id/cancel')
  cancel(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.cancel(session.user.id, id);
  }

  @Post(':id/register')
  register(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.register(session.user.id, id);
  }

  @Post(':id/withdraw')
  withdraw(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.withdraw(session.user.id, id);
  }

  @Get(':id/swap-candidates')
  @Header('Cache-Control', 'private, no-store')
  swapCandidates(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.swapCandidates(session.user.id, id);
  }

  @Post(':id/swaps')
  requestSwap(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body('incomingUserId') incomingUserId: unknown,
  ) {
    return this.outreach.requestSwap(session.user.id, id, incomingUserId);
  }

  @Post(':id/swaps/:swapId/:action')
  resolveSwap(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Param('swapId', ParseIntPipe) swapId: number,
    @Param('action') action: string,
  ) {
    return this.outreach.resolveSwap(session.user.id, id, swapId, action);
  }

  @Get(':id/participants')
  @Header('Cache-Control', 'private, no-store')
  participants(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.participants(session.user.id, id);
  }

  @Post(':id/participants/:userId')
  manageParticipant(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId') userId: string,
    @Body('registered') registered: unknown,
  ) {
    return this.outreach.manageParticipant(session.user.id, id, userId, registered);
  }

  @Get(':id/eligible-participants')
  @Header('Cache-Control', 'private, no-store')
  eligibleParticipants(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.eligibleParticipants(session.user.id, id);
  }

  @Post(':id/participants/:userId/credit')
  approve(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId') userId: string,
    @Body() input: CreditInput,
  ) {
    return this.outreach.credit(session.user.id, id, userId, input, false);
  }

  @Patch(':id/participants/:userId/credit')
  correct(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId') userId: string,
    @Body() input: CreditInput,
  ) {
    return this.outreach.credit(session.user.id, id, userId, input, true);
  }
}
