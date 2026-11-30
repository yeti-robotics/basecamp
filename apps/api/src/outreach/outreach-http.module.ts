import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { EventsModule } from '../events/events.module.js';
import { OutreachController } from './outreach.controller.js';
import { OutreachService } from './outreach.service.js';

@Module({
  imports: [AccessModule, AuthModule, DatabaseModule, EventsModule],
  controllers: [OutreachController],
  providers: [OutreachService],
})
export class OutreachHttpModule {}
