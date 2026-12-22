import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { RosterModule } from '../roster/roster.module.js';
import { AbsenceRequestsController } from './absence-requests.controller.js';
import { AbsenceRequestsService } from './absence-requests.service.js';
import { AttendanceController } from './attendance.controller.js';
import { AttendanceRepository } from './attendance.repository.js';
import { AttendanceService } from './attendance.service.js';
import { AttendanceCodeService } from './attendance-code.service.js';
import { AttendanceInteractionFilter } from './attendance-interaction.filter.js';
import { AttendanceOverviewService } from './attendance-overview.service.js';
import { AttendanceRecordReadsService } from './attendance-record-reads.service.js';
import { AttendanceRecordsController } from './attendance-records.controller.js';
import { AttendanceRecordsService } from './attendance-records.service.js';
import { AttendanceSettingsController } from './attendance-settings.controller.js';
import { AttendanceSettingsService } from './attendance-settings.service.js';
import { AttendanceThrottlerGuard } from './attendance-throttler.guard.js';
import { AttendanceWebThrottlerGuard } from './attendance-web-throttler.guard.js';
import { DisplayController } from './display.controller.js';
import { DisplaySessionService } from './display-session.service.js';

@Module({
  imports: [
    AccessModule,
    AuthModule,
    DatabaseModule,
    RosterModule,
    ConfigModule,
    ThrottlerModule.forRoot([{ name: 'attendance', ttl: 60_000, limit: 5 }]),
  ],
  controllers: [
    AbsenceRequestsController,
    AttendanceController,
    AttendanceRecordsController,
    AttendanceSettingsController,
    DisplayController,
  ],
  providers: [
    AbsenceRequestsService,
    AttendanceService,
    AttendanceOverviewService,
    AttendanceRecordsService,
    AttendanceRecordReadsService,
    AttendanceCodeService,
    AttendanceRepository,
    AttendanceThrottlerGuard,
    AttendanceWebThrottlerGuard,
    AttendanceInteractionFilter,
    AttendanceSettingsService,
    DisplaySessionService,
  ],
  exports: [
    AttendanceService,
    AttendanceOverviewService,
    AttendanceThrottlerGuard,
    AttendanceInteractionFilter,
  ],
})
export class AttendanceModule {}
