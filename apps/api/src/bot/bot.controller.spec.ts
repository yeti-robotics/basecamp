import { describe, expect, it, vi } from 'vitest';
import { BotController } from './bot.controller.js';
import type { BotRuntimeService } from './bot-runtime.service.js';

describe('BotController', () => {
  const status = {
    desiredEnabled: true,
    tokenConfigured: true,
    connection: 'connected',
  } as const;

  it('returns only safe runtime status', async () => {
    const runtime = { status: vi.fn().mockResolvedValue(status) } as unknown as BotRuntimeService;
    const controller = new BotController(runtime);
    await expect(controller.getStatus()).resolves.toEqual(status);
  });

  it('routes token and enabled changes through runtime without returning secrets', async () => {
    const runtime = {
      status: vi.fn().mockResolvedValue(status),
      replaceToken: vi.fn().mockResolvedValue(status),
      setEnabled: vi.fn().mockResolvedValue(status),
      setStatusMessage: vi.fn().mockResolvedValue({
        ...status,
        statusMessage: 'Scrimmage tonight',
      }),
    } as unknown as BotRuntimeService;
    const controller = new BotController(runtime);
    const tokenResponse = await controller.setToken({ token: 'secret-token' });
    const enabledResponse = await controller.setEnabled({ enabled: false });
    expect(tokenResponse).toEqual(status);
    expect(enabledResponse).toEqual(status);
    expect(runtime.replaceToken).toHaveBeenCalledWith('secret-token');
    expect(runtime.setEnabled).toHaveBeenCalledWith(false);
    await expect(
      controller.setStatusMessage({ statusMessage: 'Scrimmage tonight' }),
    ).resolves.toMatchObject({ statusMessage: 'Scrimmage tonight' });
    expect(runtime.setStatusMessage).toHaveBeenCalledWith('Scrimmage tonight');
    expect(JSON.stringify([status, tokenResponse, enabledResponse])).not.toContain('secret-token');
  });
});
