import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BotModule } from '../bot/bot.module.js';
import { FormNotificationsController } from './form-notifications.controller.js';
import { FormNotificationsService } from './form-notifications.service.js';

@Module({
  imports: [ConfigModule, BotModule],
  controllers: [FormNotificationsController],
  providers: [FormNotificationsService],
})
export class FormsModule {}
