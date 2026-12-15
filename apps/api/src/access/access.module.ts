import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module.js';
import { LinkedDiscordAdmissionModule } from '../auth/linked-discord-admission.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { AccessController } from './access.controller.js';
import { ActiveAccountGuard } from './active-account.guard.js';
import { BootstrapService } from './bootstrap.service.js';
import { BrandingController } from './branding.controller.js';
import { TeamAdminGuard } from './team-admin.guard.js';
import { TimeZoneController } from './time-zone.controller.js';

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule, LinkedDiscordAdmissionModule],
  controllers: [AccessController, TimeZoneController, BrandingController],
  providers: [BootstrapService, SeasonAuthorizationService, ActiveAccountGuard, TeamAdminGuard],
  exports: [BootstrapService, SeasonAuthorizationService, ActiveAccountGuard, TeamAdminGuard],
})
export class AccessModule {}
