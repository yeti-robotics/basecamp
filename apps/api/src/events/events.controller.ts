import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { type EventInput, EventsService, type EventUpdate } from './events.service.js';

@Controller('api/events')
@UseGuards(ActiveAccountGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list() {
    return this.events.list();
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async create(@Session() session: UserSession, @Body() input: EventInput) {
    return this.events.create(input, session.user.id);
  }

  @Post('recurring/preview')
  @Header('Cache-Control', 'private, no-store')
  async previewRecurring(@Session() session: UserSession, @Body() input: unknown) {
    return this.events.previewRecurring(input, session.user.id);
  }

  @Post('recurring')
  @Header('Cache-Control', 'private, no-store')
  async publishRecurring(@Session() session: UserSession, @Body() input: unknown) {
    return this.events.publishRecurring(input, session.user.id);
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  async update(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: EventUpdate,
  ) {
    return this.events.update(id, input, session.user.id);
  }

  @Delete(':id')
  @Header('Cache-Control', 'private, no-store')
  async removeMeeting(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.events.removeMeeting(id, session.user.id);
  }

  @Post(':id/cancel')
  @Header('Cache-Control', 'private, no-store')
  async cancel(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.events.cancel(id, session.user.id);
  }
}
