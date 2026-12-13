import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { BotRuntimeService } from '../bot/bot-runtime.service.js';
import { secretsMatch, WikiRequestsService, wikiRequestMessage } from './wiki-requests.service.js';

const secret = 'wiki-secret-at-least-thirty-two-chars';
const channelId = '123456789012345678';
const request = { pageTitle: 'Swerve module maintenance' };

function makeService(config: Record<string, string> = {}) {
  const bot = { sendToChannel: vi.fn().mockResolvedValue(undefined) };
  const service = new WikiRequestsService(
    new ConfigService({
      WIKI_REQUESTS_SECRET: secret,
      WIKI_REQUESTS_CHANNEL_ID: channelId,
      ...config,
    }),
    bot as unknown as BotRuntimeService,
  );
  return { service, bot };
}

describe('WikiRequestsService', () => {
  it('announces the requested page title in the configured channel', async () => {
    const { service, bot } = makeService();

    await service.announce(secret, { pageTitle: '  Swerve module maintenance  ' });

    expect(bot.sendToChannel).toHaveBeenCalledOnce();
    const [sentChannel, message] = bot.sendToChannel.mock.calls[0];
    expect(sentChannel).toBe(channelId);
    expect(message.allowedMentions).toEqual({ parse: [] });
    expect(message.embeds[0].toJSON()).toMatchObject({
      title: 'New wiki request',
      description: '**Swerve module maintenance**\nThis page needs a writer.',
      footer: { text: 'YETI Wiki Requests' },
    });
  });

  it.each([
    ['a missing secret', undefined],
    ['a wrong secret', 'wrong-secret-that-is-also-thirty-two-chars'],
  ])('rejects %s without posting', async (_case, provided) => {
    const { service, bot } = makeService();
    await expect(service.announce(provided, request)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(bot.sendToChannel).not.toHaveBeenCalled();
  });

  it.each([
    ['secret', { WIKI_REQUESTS_SECRET: '' }],
    ['channel', { WIKI_REQUESTS_CHANNEL_ID: '' }],
  ])('stays hidden when no %s is configured', async (_case, config) => {
    const { service, bot } = makeService(config);
    await expect(service.announce(secret, request)).rejects.toBeInstanceOf(NotFoundException);
    expect(bot.sendToChannel).not.toHaveBeenCalled();
  });
});

describe('wikiRequestMessage', () => {
  it('does not ping anyone named in the page title', () => {
    const message = wikiRequestMessage({ pageTitle: '@everyone read this' });
    expect(message.allowedMentions).toEqual({ parse: [] });
  });
});

describe('secretsMatch', () => {
  it('compares secrets of different lengths without throwing', () => {
    expect(secretsMatch('short', secret)).toBe(false);
    expect(secretsMatch(secret, secret)).toBe(true);
  });
});
