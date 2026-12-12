import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module.js';
import { LinkedDiscordAdmissionModule } from '../auth/linked-discord-admission.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { AccessController } from './access.controller.js';
import { BootstrapService } from './bootstrap.service.js';
import { SessionGuard } from './session.guard.js';
import { SessionValidationService } from './session-validation.service.js';
import { TeamAdminGuard } from './team-admin.guard.js';

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule, LinkedDiscordAdmissionModule],
  controllers: [AccessController],
  providers: [
    BootstrapService,
    SeasonAuthorizationService,
    SessionGuard,
    SessionValidationService,
    TeamAdminGuard,
  ],
  exports: [
    BootstrapService,
    SeasonAuthorizationService,
    SessionGuard,
    SessionValidationService,
    TeamAdminGuard,
  ],
})
export class AccessModule {}
