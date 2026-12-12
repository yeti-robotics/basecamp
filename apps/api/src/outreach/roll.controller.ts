import { Body, Controller, Get, Header, Param, ParseIntPipe, Put, UseGuards } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { RollService } from './roll.service.js';

@Controller('api/outreach/:id/roll')
@UseGuards(ActiveAccountGuard)
export class RollController {
  constructor(private readonly roll: RollService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  sheet(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.roll.sheet(session.user.id, id);
  }

  @Put()
  save(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: unknown,
  ) {
    return this.roll.save(session.user.id, id, input);
  }
}
