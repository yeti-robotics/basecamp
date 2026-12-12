import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { ProgramsService } from './programs.service.js';

@Controller('api/outreach/programs')
@UseGuards(ActiveAccountGuard)
export class ProgramsController {
  constructor(private readonly programs: ProgramsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Session() session: UserSession) {
    return this.programs.list(session.user.id);
  }

  @Post()
  create(@Session() session: UserSession, @Body() input: unknown) {
    return this.programs.save(session.user.id, input);
  }

  @Put(':id')
  edit(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: unknown,
  ) {
    return this.programs.save(session.user.id, input, id);
  }

  @Post(':id/schedules/preview')
  preview(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: unknown,
  ) {
    return this.programs.schedule(session.user.id, id, input, true);
  }

  @Post(':id/schedules')
  publish(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: unknown,
  ) {
    return this.programs.schedule(session.user.id, id, input, false);
  }

  @Post(':id/roster')
  add(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: unknown,
  ) {
    return this.programs.add(session.user.id, id, input);
  }

  @Post(':id/roster/:membershipId/end')
  end(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Param('membershipId', ParseIntPipe) membershipId: number,
  ) {
    return this.programs.end(session.user.id, id, membershipId);
  }

  @Post(':id/sessions/:eventId')
  change(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Body() input: unknown,
  ) {
    return this.programs.change(session.user.id, id, eventId, input);
  }
}
