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
    name: 'pending-orders',
    description: 'View pending orders that haven\n\'t been fulfilled yet',
  })
  public async pendingOrders(@Context() [interaction]: SlashCommandContext) {
    return interaction.reply({
      content: `Pending Orders Command`,
      flags: [MessageFlags.Ephemeral],
    });
  }

@SlashCommand({
    name: 'unapproved-orders',
    description: 'View unapproved orders that haven\n\'t been fulfilled yet',
  })
  public async unapprovedOrders(@Context() [interaction]: SlashCommandContext) {
    return interaction.reply({
      content: `Unapproved Orders Command`,
      flags: [MessageFlags.Ephemeral],
    });
  }

  @SlashCommand({
    name: 'part-inventory',
    description: 'Check the current inventory level for a part',
  })
  public async partInventory(@Context() [interaction]: SlashCommandContext) {
    return interaction.reply({
      content: `Part Inventory Command`,
      flags: [MessageFlags.Ephemeral],
    });
  }

  @SlashCommand({
    name: 'full-inventory',
    description: 'Check the inventory levels for all parts',
  })
  public async fullInventory(@Context() [interaction]: SlashCommandContext) {
    return interaction.reply({
      content: `Full Inventory Command`,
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