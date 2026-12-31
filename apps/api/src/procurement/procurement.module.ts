import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { OrdersController } from './orders.controller.js';
import { ProcurementController } from './procurement.controller.js';
import { ProcurementService } from './procurement.service.js';

@Module({
  imports: [AccessModule, AuthModule, DatabaseModule],
  controllers: [ProcurementController, OrdersController],
  providers: [ProcurementService],
})
export class ProcurementModule {}
