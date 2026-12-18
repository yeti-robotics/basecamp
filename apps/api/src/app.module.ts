import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AdmissionModule } from './admission/admission.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AttendanceModule } from './attendance/attendance.module.js';
import { AuthHttpModule } from './auth/auth-http.module.js';
import { BotModule } from './bot/bot.module.js';
import { configOptions } from './config.options.js';
import { EventsModule } from './events/events.module.js';
import { GoogleModule } from './google/google.module.js';
import { HandbookModule } from './handbook/handbook.module.js';
import { HealthModule } from './health/health.module.js';
import { IntegrationsModule } from './integrations/integrations.module.js';
import { LifecycleModule } from './lifecycle/lifecycle.module.js';
import { OutreachModule } from './outreach/outreach.module.js';
import { OutreachHttpModule } from './outreach/outreach-http.module.js';
import { RosterModule } from './roster/roster.module.js';
import { SeasonsModule } from './seasons/seasons.module.js';

@Module({
  imports: [
    ConfigModule.forRoot(configOptions),
    AdmissionModule,
    BotModule,
    AttendanceModule,
    EventsModule,
    AuthHttpModule,
    LifecycleModule,
    GoogleModule,
    IntegrationsModule,
    HandbookModule,
    OutreachModule,
    OutreachHttpModule,
    RosterModule,
    SeasonsModule,
    HealthModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
