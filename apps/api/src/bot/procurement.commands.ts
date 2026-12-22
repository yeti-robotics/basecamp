import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessageFlags } from 'discord.js';
import { Context, SlashCommand, type SlashCommandContext } from 'necord';

@Injectable()
export class ProcurementCommands {
  constructor(private readonly config: ConfigService) {}

  @SlashCommand({
    name: 'procurement',
    description: 'Open the Basecamp procurement preview',
  })
  async openProcurement(@Context() [interaction]: SlashCommandContext) {
    const url = new URL('/procurement', this.config.getOrThrow<string>('BETTER_AUTH_URL'));
    return interaction.reply({
      content: `[Open Procurement in Basecamp](<${url.href}>)`,
      flags: MessageFlags.Ephemeral,
    });
  }
}
