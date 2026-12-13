import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { BotRuntimeService } from '../bot/bot-runtime.service.js';
import {
  FormNotificationsService,
  formNotificationMessage,
  secretsMatch,
} from './form-notifications.service.js';

const secret = 'form-secret-at-least-thirty-two-chars';
const channelId = '123456789012345678';
const body = { formTitle: 'Sponsor interest', fieldLabel: 'Company', fieldValue: 'Acme Robotics' };

function makeService(config: Record<string, string> = {}) {
  const bot = { sendToChannel: vi.fn().mockResolvedValue(undefined) };
  const service = new FormNotificationsService(
    new ConfigService({
      FORM_NOTIFICATIONS_SECRET: secret,
      FORM_NOTIFICATIONS_CHANNEL_ID: channelId,
      ...config,
    }),
    bot as unknown as BotRuntimeService,
  );
  return { service, bot };
}

describe('FormNotificationsService', () => {
  it('posts a new response with the chosen field to the configured channel', async () => {
    const { service, bot } = makeService();

    await service.notify(secret, body);

    expect(bot.sendToChannel).toHaveBeenCalledOnce();
    const [sentChannel, message] = bot.sendToChannel.mock.calls[0];
    expect(sentChannel).toBe(channelId);
    expect(message.allowedMentions).toEqual({ parse: [] });
    expect(message.embeds[0].toJSON()).toMatchObject({
      title: 'New response: Sponsor interest',
      fields: [{ name: 'Company', value: 'Acme Robotics' }],
    });
  });

  it.each([
    ['a missing secret', undefined],
    ['a wrong secret', 'wrong-secret-that-is-also-thirty-two-chars'],
  ])('rejects %s without posting', async (_case, provided) => {
    const { service, bot } = makeService();
    await expect(service.notify(provided, body)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(bot.sendToChannel).not.toHaveBeenCalled();
  });

  it.each([
    ['secret', { FORM_NOTIFICATIONS_SECRET: '' }],
    ['channel', { FORM_NOTIFICATIONS_CHANNEL_ID: '' }],
  ])('stays hidden when no %s is configured', async (_case, config) => {
    const { service, bot } = makeService(config);
    await expect(service.notify(secret, body)).rejects.toBeInstanceOf(NotFoundException);
    expect(bot.sendToChannel).not.toHaveBeenCalled();
  });
});

describe('formNotificationMessage', () => {
  it('shows a placeholder for a blank answer', () => {
    const message = formNotificationMessage({ ...body, fieldValue: '   ' });
    expect(message.embeds?.[0]).toMatchObject({
      data: { fields: [{ name: 'Company', value: '(no answer)' }] },
    });
  });
});

describe('secretsMatch', () => {
  it('compares secrets of different lengths without throwing', () => {
    expect(secretsMatch('short', secret)).toBe(false);
    expect(secretsMatch(secret, secret)).toBe(true);
  });
});
