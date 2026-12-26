import {
  BadGatewayException,
  HttpException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { TaskAlertChannel } from '@repo/contracts/task-alerts';
import {
  ChannelType,
  type Client,
  DiscordAPIError,
  type Guild,
  type NewsChannel,
  PermissionFlagsBits,
  type TextChannel,
} from 'discord.js';

const discordMessageLimit = 2000;

export type TaskAlert = {
  subteam: string;
  channelId: string;
  message: string;
};

type AlertChannel = TextChannel | NewsChannel;

/** Some or all of the alert may already be in Discord, so sending it again could duplicate it. */
export class TaskAlertUnconfirmedError extends BadGatewayException {}

function teamServer(client: Client, guildId: string) {
  const guild = client.guilds.cache.get(guildId);
  const bot = guild?.members.me;
  if (!guild?.available || !bot) {
    throw new ServiceUnavailableException(
      'The Discord bot cannot see the team server. Check that the bot has been added to it.',
    );
  }
  return { guild, bot };
}

function usableChannels(guild: Guild, bot: NonNullable<Guild['members']['me']>) {
  return guild.channels.cache.filter(
    (channel): channel is AlertChannel =>
      (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement) &&
      channel
        .permissionsFor(bot)
        .has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]),
  );
}

type Positioned = { id: string; rawPosition: number };

// Discord breaks position ties by ID, oldest first.
function byPosition(a: Positioned, b: Positioned) {
  return a.rawPosition - b.rawPosition || (BigInt(a.id) < BigInt(b.id) ? -1 : 1);
}

/** Matches Discord's sidebar: channels without a category first, then each category in turn. */
function sidebarOrder(a: AlertChannel, b: AlertChannel) {
  if (a.parentId === b.parentId) return byPosition(a, b);
  if (!a.parent) return -1;
  if (!b.parent) return 1;
  return byPosition(a.parent, b.parent);
}

export function listTaskAlertChannels(client: Client, guildId: string): TaskAlertChannel[] {
  const { guild, bot } = teamServer(client, guildId);
  return [...usableChannels(guild, bot).values()].sort(sidebarOrder).map((channel) => ({
    id: channel.id,
    name: channel.name,
    category: channel.parent?.name ?? null,
  }));
}

function subteamRole(guild: Guild, subteam: string) {
  const name = subteam.trim().toLowerCase();
  if (/^@*\s*(everyone|here)$/.test(name)) {
    throw new UnprocessableEntityException(
      `“${subteam}” would ping the whole server. Enter a subteam role instead.`,
    );
  }
  const roles = guild.roles.cache.filter((role) => role.name.trim().toLowerCase() === name);
  const role = roles.first();
  if (!role) {
    throw new UnprocessableEntityException(
      `No Discord role is named “${subteam}”. Check the spelling and try again.`,
    );
  }
  if (roles.size > 1) {
    throw new UnprocessableEntityException(
      `More than one Discord role is named “${subteam}”. Rename the duplicates and try again.`,
    );
  }
  return role;
}

/** Splits at line breaks. A single line over the limit splits at a space, or mid-word if it must. */
export function splitDiscordMessage(content: string): string[] {
  const parts: string[] = [];
  let rest = content;
  while (rest.length > discordMessageLimit) {
    const window = rest.slice(0, discordMessageLimit + 1);
    let end = window.lastIndexOf('\n');
    if (end < 1) end = window.lastIndexOf(' ');
    if (end < 1) {
      end = discordMessageLimit;
      // Keep both halves of an emoji's surrogate pair together.
      if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end -= 1;
    }
    parts.push(rest.slice(0, end));
    rest = rest.slice(/\s/.test(rest[end]) ? end + 1 : end);
  }
  parts.push(rest);
  // Discord rejects blank messages.
  return parts.filter((part) => part.trim());
}

function definitelyRejected(error: unknown) {
  return error instanceof DiscordAPIError && error.status >= 400 && error.status < 500;
}

function deliveryError(error: unknown, posted: number): HttpException {
  if (posted > 0) {
    return new TaskAlertUnconfirmedError(
      'Only the first part of the alert is confirmed in Discord. Check the channel before sending it again.',
    );
  }
  if (!definitelyRejected(error)) {
    return new TaskAlertUnconfirmedError(
      'Discord did not confirm the alert. Check the channel before sending it again.',
    );
  }
  return new UnprocessableEntityException(
    'Discord rejected the alert, so nothing was posted. Check the bot’s access to that channel.',
  );
}

export async function sendTaskAlert(
  client: Client,
  guildId: string,
  { subteam, channelId, message }: TaskAlert,
): Promise<void> {
  const { guild, bot } = teamServer(client, guildId);
  // Looking the channel up in the team server also rules out channels from other servers.
  const channel = usableChannels(guild, bot).get(channelId);
  if (!channel) {
    throw new UnprocessableEntityException(
      'The bot cannot post in that channel. Reload the channel list and pick another one.',
    );
  }
  const role = subteamRole(guild, subteam);
  if (!role.mentionable && !channel.permissionsFor(bot).has(PermissionFlagsBits.MentionEveryone)) {
    throw new UnprocessableEntityException(
      `The bot is not allowed to ping “${subteam}” in #${channel.name}. Allow anyone to mention that role in Discord’s role settings.`,
    );
  }

  const parts = splitDiscordMessage(`<@&${role.id}>\n${message}`);
  for (const [index, content] of parts.entries()) {
    try {
      await channel.send({
        content,
        allowedMentions: { parse: [], roles: index === 0 ? [role.id] : [] },
      });
    } catch (error) {
      throw deliveryError(error, index);
    }
  }
}
