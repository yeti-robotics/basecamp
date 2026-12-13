import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmbedBuilder, type MessageCreateOptions } from 'discord.js';
import { BotRuntimeService } from '../bot/bot-runtime.service.js';
import type { FormNotificationDto } from './form-notification.dto.js';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

export function secretsMatch(provided: string, expected: string): boolean {
  // Hash first so the comparison does not leak the secret's length.
  return timingSafeEqual(digest(provided), digest(expected));
}

export function formNotificationMessage(body: FormNotificationDto): MessageCreateOptions {
  const value = body.fieldValue.trim() || '(no answer)';
  return {
    embeds: [
      new EmbedBuilder()
        .setTitle(`New response: ${body.formTitle.trim()}`)
        .addFields({ name: body.fieldLabel.trim(), value })
        .setTimestamp(new Date()),
    ],
    allowedMentions: { parse: [] },
  };
}

@Injectable()
export class FormNotificationsService {
  constructor(
    private readonly config: ConfigService,
    private readonly bot: BotRuntimeService,
  ) {}

  async notify(secret: string | undefined, body: FormNotificationDto): Promise<void> {
    const expected = this.config.get<string>('FORM_NOTIFICATIONS_SECRET')?.trim();
    const channelId = this.config.get<string>('FORM_NOTIFICATIONS_CHANNEL_ID')?.trim();
    if (!expected || !channelId) throw new NotFoundException();
    if (!secret || !secretsMatch(secret, expected)) throw new UnauthorizedException();

    await this.bot.sendToChannel(channelId, formNotificationMessage(body));
  }
}
