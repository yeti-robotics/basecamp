import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BotModule } from '../bot/bot.module.js';
import { WikiRequestsController } from './wiki-requests.controller.js';
import { WikiRequestsService } from './wiki-requests.service.js';

@Module({
  imports: [ConfigModule, BotModule],
  controllers: [WikiRequestsController],
  providers: [WikiRequestsService],
})
export class WikiRequestsModule {}
