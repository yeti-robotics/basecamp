import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessModule } from '../access/access.module.js';
import { AttendanceExportService } from '../attendance/attendance-export.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { GoogleController } from './google.controller.js';
import { GoogleCredentialStore } from './google-credential-store.js';
import { GoogleSettingsService } from './google-settings.service.js';
import { GoogleSyncService } from './google-sync.service.js';

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule, AccessModule],
  controllers: [GoogleController],
  providers: [
    GoogleCredentialStore,
    GoogleSettingsService,
    GoogleSyncService,
    AttendanceExportService,
  ],
})
export class GoogleModule {}
