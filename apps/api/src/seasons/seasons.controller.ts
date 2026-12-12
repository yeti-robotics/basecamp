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
import { AuthenticatedActor, type SessionActor } from '../access/authenticated-actor.decorator.js';
import { SessionGuard } from '../access/session.guard.js';
import { MemberContextService } from '../roster/member-context.service.js';
import { type SeasonInput, SeasonsService } from './seasons.service.js';

@Controller('api/seasons')
@UseGuards(SessionGuard)
export class SeasonsController {
  constructor(
    private readonly memberContext: MemberContextService,
    private readonly seasons: SeasonsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@AuthenticatedActor() actor: SessionActor) {
    const userId = await this.memberContext.ensureMembership(actor);
    return this.seasons.viewFor(userId);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async create(@AuthenticatedActor() actor: SessionActor, @Body() input: SeasonInput) {
    const userId = await this.memberContext.ensureMembership(actor);
    return this.seasons.create(input, userId);
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  async update(
    @AuthenticatedActor() actor: SessionActor,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: SeasonInput,
  ) {
    const userId = await this.memberContext.ensureMembership(actor);
    return this.seasons.update(id, input, userId);
  }
}
