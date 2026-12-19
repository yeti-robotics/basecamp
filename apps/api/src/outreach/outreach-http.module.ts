import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { EventsModule } from '../events/events.module.js';
import { OutreachController } from './outreach.controller.js';
import { OutreachService } from './outreach.service.js';

import { ProgramsController } from './programs.controller.js';
import { ProgramsService } from './programs.service.js';
import { RollController } from './roll.controller.js';
import { RollService } from './roll.service.js';

@Module({
  imports: [AccessModule, AuthModule, DatabaseModule, EventsModule],
  controllers: [ProgramsController, RollController, OutreachController],
  providers: [OutreachService, ProgramsService, RollService],
})
export class OutreachHttpModule {}
