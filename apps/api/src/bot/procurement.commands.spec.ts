import { ConfigService } from '@nestjs/config';
import { MessageFlags } from 'discord.js';
import { expect, it, vi } from 'vitest';
import { ProcurementCommands } from './procurement.commands.js';

it('replies privately with the procurement URL on the configured dashboard', async () => {
  const commands = new ProcurementCommands(
    new ConfigService({ BETTER_AUTH_URL: 'https://dashboard.example.test' }),
  );
  const reply = vi.fn();

  await commands.openProcurement([{ reply }] as never);

  expect(reply).toHaveBeenCalledWith({
    content: '[Open Procurement in Basecamp](<https://dashboard.example.test/procurement>)',
    flags: MessageFlags.Ephemeral,
  });
});
