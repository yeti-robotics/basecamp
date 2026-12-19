import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseService } from './database.service.js';
import { TeamTimeZone } from './team-time-zone.js';

@Module({
  imports: [ConfigModule],
  providers: [DatabaseService, TeamTimeZone],
  exports: [DatabaseService, TeamTimeZone],
})
export class DatabaseModule {}
