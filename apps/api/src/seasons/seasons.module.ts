import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { RosterModule } from '../roster/roster.module.js';
import { EligibilityController } from './eligibility.controller.js';
import { EligibilityService } from './eligibility.service.js';
import { SeasonsController } from './seasons.controller.js';
import { SeasonsService } from './seasons.service.js';

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule, AccessModule, RosterModule],
  controllers: [SeasonsController, EligibilityController],
  providers: [SeasonsService, EligibilityService],
  exports: [SeasonsService],
})
export class SeasonsModule {}
