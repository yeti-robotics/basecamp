import { Injectable } from '@nestjs/common';
import { MessageFlags } from 'discord.js';
import { Context, SlashCommand, type SlashCommandContext } from 'necord';

@Injectable()
export class ProcurementCommands {
  constructor() {}

  @SlashCommand({
    name: 'request-order',
    description: 'Request a new order',
  })
  public async requestOrder(@Context() [interaction]: SlashCommandContext) {
    return interaction.reply({
      content: `Request Order Command`,
      flags: [MessageFlags.Ephemeral],
    });
  }

@SlashCommand({
    name: 'view-pending',
    description: 'View pending orders that haven\n\'t been fulfilled yet',
  })
  public async viewPending(@Context() [interaction]: SlashCommandContext) {
    return interaction.reply({
      content: `View Pending Command`,
      flags: [MessageFlags.Ephemeral],
    });
  }

@SlashCommand({
    name: 'view-unapproved',
    description: 'View unapproved orders that haven\n\'t been fulfilled yet',
  })
  public async viewUnapproved(@Context() [interaction]: SlashCommandContext) {
    return interaction.reply({
      content: `View Unapproved Command`,
      flags: [MessageFlags.Ephemeral],
    });
  }

  @SlashCommand({
    name: 'check-inventory',
    description: 'Check the current inventory level for a part',
  })
  public async checkInventory(@Context() [interaction]: SlashCommandContext) {
    return interaction.reply({
      content: `Check Inventory Command`,
      flags: [MessageFlags.Ephemeral],
    });
  }

  @SlashCommand({
    name: 'move-inventory',
    description: 'Change (move) the current inventory level for a part',
  })
  public async moveInventory(@Context() [interaction]: SlashCommandContext) {
    return interaction.reply({
      content: `Move Inventory Command`,
      flags: [MessageFlags.Ephemeral],
    });
  }

}