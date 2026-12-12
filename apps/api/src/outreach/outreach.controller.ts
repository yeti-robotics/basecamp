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
import { AuthenticatedActorId } from '../access/authenticated-actor-id.decorator.js';
import { SessionGuard } from '../access/session.guard.js';
import { type OpportunityInput, OutreachService } from './outreach.service.js';
import type { CreditInput } from './outreach-credit.js';

@Controller('api/outreach')
@UseGuards(SessionGuard)
export class OutreachController {
  constructor(private readonly outreach: OutreachService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@AuthenticatedActorId() actorId: string) {
    return this.outreach.list(actorId);
  }

  @Post()
  create(@AuthenticatedActorId() actorId: string, @Body() input: OpportunityInput) {
    return this.outreach.save(actorId, input);
  }

  @Put(':id')
  edit(
    @AuthenticatedActorId() actorId: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: OpportunityInput,
  ) {
    return this.outreach.save(actorId, input, id);
  }

  @Post(':id/cancel')
  cancel(@AuthenticatedActorId() actorId: string, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.cancel(actorId, id);
  }

  @Post(':id/register')
  register(@AuthenticatedActorId() actorId: string, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.register(actorId, id);
  }

  @Post(':id/withdraw')
  withdraw(@AuthenticatedActorId() actorId: string, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.withdraw(actorId, id);
  }

  @Get(':id/participants')
  @Header('Cache-Control', 'private, no-store')
  participants(@AuthenticatedActorId() actorId: string, @Param('id', ParseIntPipe) id: number) {
    return this.outreach.participants(actorId, id);
  }

  @Post(':id/participants/:userId')
  manageParticipant(
    @AuthenticatedActorId() actorId: string,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId') userId: string,
    @Body('registered') registered: unknown,
  ) {
    return this.outreach.manageParticipant(actorId, id, userId, registered);
  }

  @Get(':id/eligible-participants')
  @Header('Cache-Control', 'private, no-store')
  eligibleParticipants(
    @AuthenticatedActorId() actorId: string,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.outreach.eligibleParticipants(actorId, id);
  }

  @Post(':id/participants/:userId/credit')
  approve(
    @AuthenticatedActorId() actorId: string,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId') userId: string,
    @Body() input: CreditInput,
  ) {
    return this.outreach.credit(actorId, id, userId, input, false);
  }

  @Patch(':id/participants/:userId/credit')
  correct(
    @AuthenticatedActorId() actorId: string,
    @Param('id', ParseIntPipe) id: number,
    @Param('userId') userId: string,
    @Body() input: CreditInput,
  ) {
    return this.outreach.credit(actorId, id, userId, input, true);
  }
}
