import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { ImportsController, IntegrationsController } from './integrations.controller.js';
import { IntegrationsService } from './integrations.service.js';
@Module({
  imports: [AuthModule, AccessModule, DatabaseModule],
  controllers: [IntegrationsController, ImportsController],
  providers: [IntegrationsService],
})
export class IntegrationsModule {}
