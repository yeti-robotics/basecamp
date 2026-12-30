import { Body, Controller, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { ProcurementService } from './procurement.service.js';

@Controller('api/procurement/orders')
@UseGuards(ActiveAccountGuard)
export class OrdersController {
  constructor(private readonly procurement: ProcurementService) {}
  @Post()
  create(@Session() session: UserSession, @Body() body: unknown) {
    return this.procurement.createOrder(session.user.id, body);
  }
  @Patch(':id/status')
  update(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.procurement.updateOrder(session.user.id, id, body);
  }
}
