import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { LinkedDiscordAdmissionModule } from '../auth/linked-discord-admission.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { AdmissionController } from './admission.controller.js';
import { AdmissionService } from './admission.service.js';

@Module({
  imports: [AccessModule, AuthModule, DatabaseModule, LinkedDiscordAdmissionModule],
  controllers: [AdmissionController],
  providers: [AdmissionService],
})
export class AdmissionModule {}
