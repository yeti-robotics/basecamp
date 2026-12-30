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
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { ProcurementService } from './procurement.service.js';

@Controller('api/procurement/parts')
@UseGuards(ActiveAccountGuard)
export class ProcurementController {
  constructor(private readonly procurement: ProcurementService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Session() session: UserSession) {
    return this.procurement.list(session.user.id);
  }
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.procurement.detail(session.user.id, id);
  }
  @Post()
  create(@Session() session: UserSession, @Body() body: unknown) {
    return this.procurement.create(session.user.id, body);
  }
  @Patch(':id')
  edit(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.procurement.edit(session.user.id, id, body);
  }
  @Post(':id/movements')
  adjust(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.procurement.adjust(session.user.id, id, body);
  }
  @Patch(':id/status')
  transition(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.procurement.transition(session.user.id, id, body);
  }
}
