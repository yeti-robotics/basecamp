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
import type { SeasonInput } from '@repo/contracts/forms';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { MemberContextService } from '../roster/member-context.service.js';
import { SeasonsService } from './seasons.service.js';

@Controller('api/seasons')
@UseGuards(ActiveAccountGuard)
export class SeasonsController {
  constructor(
    private readonly memberContext: MemberContextService,
    private readonly seasons: SeasonsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Session() session: UserSession) {
    const userId = await this.memberContext.ensureMembership(session);
    return this.seasons.viewFor(userId);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async create(@Session() session: UserSession, @Body() input: SeasonInput) {
    const userId = await this.memberContext.ensureMembership(session);
    return this.seasons.create(input, userId);
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  async update(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: SeasonInput,
  ) {
    const userId = await this.memberContext.ensureMembership(session);
    return this.seasons.update(id, input, userId);
  }
}
