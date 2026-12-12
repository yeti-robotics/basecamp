import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthenticatedActorId } from '../access/authenticated-actor-id.decorator.js';
import { SessionGuard } from '../access/session.guard.js';
import { type EventInput, EventsService, type EventUpdate } from './events.service.js';

@Controller('api/events')
@UseGuards(SessionGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list() {
    return this.events.list();
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async create(@AuthenticatedActorId() actorId: string, @Body() input: EventInput) {
    return this.events.create(input, actorId);
  }

  @Post('recurring/preview')
  @Header('Cache-Control', 'private, no-store')
  async previewRecurring(@AuthenticatedActorId() actorId: string, @Body() input: unknown) {
    return this.events.previewRecurring(input, actorId);
  }

  @Post('recurring')
  @Header('Cache-Control', 'private, no-store')
  async publishRecurring(@AuthenticatedActorId() actorId: string, @Body() input: unknown) {
    return this.events.publishRecurring(input, actorId);
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  async update(
    @AuthenticatedActorId() actorId: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: EventUpdate,
  ) {
    return this.events.update(id, input, actorId);
  }

  @Post(':id/cancel')
  @Header('Cache-Control', 'private, no-store')
  async cancel(@AuthenticatedActorId() actorId: string, @Param('id', ParseIntPipe) id: number) {
    return this.events.cancel(id, actorId);
  }
}
