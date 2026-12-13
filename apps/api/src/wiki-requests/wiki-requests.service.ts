import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmbedBuilder, type MessageCreateOptions } from 'discord.js';
import { BotRuntimeService } from '../bot/bot-runtime.service.js';
import type { WikiRequestDto } from './wiki-request.dto.js';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

export function secretsMatch(provided: string, expected: string): boolean {
  // Hash first so the comparison does not leak the secret's length.
  return timingSafeEqual(digest(provided), digest(expected));
}

export function wikiRequestMessage(request: WikiRequestDto): MessageCreateOptions {
  return {
    embeds: [
      new EmbedBuilder()
        .setTitle('New wiki request')
        .setDescription(`**${request.pageTitle.trim()}**\nThis page needs a writer.`)
        .setFooter({ text: 'YETI Wiki Requests' })
        .setTimestamp(new Date()),
    ],
    allowedMentions: { parse: [] },
  };
}

@Injectable()
export class WikiRequestsService {
  constructor(
    private readonly config: ConfigService,
    private readonly bot: BotRuntimeService,
  ) {}

  async announce(secret: string | undefined, request: WikiRequestDto): Promise<void> {
    const expected = this.config.get<string>('WIKI_REQUESTS_SECRET')?.trim();
    const channelId = this.config.get<string>('WIKI_REQUESTS_CHANNEL_ID')?.trim();
    if (!expected || !channelId) throw new NotFoundException();
    if (!secret || !secretsMatch(secret, expected)) throw new UnauthorizedException();

    await this.bot.sendToChannel(channelId, wikiRequestMessage(request));
  }
}
