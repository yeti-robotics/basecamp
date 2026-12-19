import { Injectable, Logger, UseFilters, UseGuards, ValidationPipe } from '@nestjs/common';
import { type ChatInputCommandInteraction, MessageFlags, type User } from 'discord.js';
import type { SlashCommandContext } from 'necord';
import { Context, Options, SlashCommand, UserOption } from 'necord';
import { type Result, ResultAsync } from 'neverthrow';
import { readAdmissionSettings } from '../auth/team-admission.js';
import { DatabaseService } from '../database/database.service.js';
import { AttendanceService } from './attendance.service.js';
import { AttendanceInteractionFilter } from './attendance-interaction.filter.js';
import { AttendanceCodeOptions } from './attendance-options.dto.js';
import { AttendanceOverviewService } from './attendance-overview.service.js';
import {
  formatAttendanceLeaderboard,
  formatAttendanceOverview,
  formatAttendanceReadError,
} from './attendance-response.js';
import { AttendanceThrottlerGuard } from './attendance-throttler.guard.js';

class MentorAttendanceOptions {
  @UserOption({
    name: 'user',
    description: 'The member to sign in or out',
    required: true,
  })
  user!: User;
}

function formatAttendanceError(error: Error): string {
  switch (error.message) {
    case 'Guild membership required':
      return 'Run /signin in the team’s Discord server to create your Basecamp account.';
    case 'Admission denied':
      return 'Ask a Team Admin for a Basecamp invitation, then try again.';
    case 'Invalid attendance code':
      return 'Invalid or expired code. Check the display and try again.';
    case 'User is already signed in':
      return "You're already signed in.";
    case 'User is already signed out':
      return "You're already signed out.";
    case 'User was not signed out because they have not signed in yet':
      return 'You need to sign in before signing out.';
    case 'Not authorized to manage attendance':
      return 'Only active mentors and Team Admins can use this command.';
    case 'Account is suspended':
      return 'Your Basecamp access is suspended. Contact a Team Admin for assistance.';
    case 'Season membership is removed':
      return 'Your membership in this season has been removed. Contact a Team Admin.';
    case 'No active season membership':
      return 'You need an active season membership to record attendance.';
    default:
      return 'Attendance could not be updated. Please try again or ask a mentor.';
  }
}

function formatMentorAttendanceError(error: Error, target: User): string {
  const member = `<@${target.id}>`;

  switch (error.message) {
    case 'User is already signed in':
      return `${member} is already signed in.`;
    case 'User is already signed out':
      return `${member} is already signed out.`;
    case 'User was not signed out because they have not signed in yet':
      return `${member} has not signed in yet.`;
    case 'Not authorized to manage attendance':
      return 'Only active mentors and Team Admins can use this command.';
    case 'Account is suspended':
      return 'The member’s Basecamp access is suspended.';
    case 'Season membership is removed':
      return 'The member has been removed from this season.';
    case 'No active season membership':
      return 'The member needs an active season membership.';
    default:
      return `Could not update attendance for ${member}. Please try again or ask a mentor.`;
  }
}

@Injectable()
export class AttendanceCommands {
  private readonly logger = new Logger(AttendanceCommands.name);

  constructor(
    private readonly attendanceService: AttendanceService,
    private readonly attendanceOverview: AttendanceOverviewService,
    private readonly database: DatabaseService,
  ) {}

  private async inConfiguredGuild(interaction: ChatInputCommandInteraction): Promise<boolean> {
    try {
      const { guildId } = await readAdmissionSettings(this.database.db);
      if (interaction.guildId === guildId) return true;
    } catch {
      this.logger.warn('Could not verify the configured Discord server');
    }
    await interaction.reply({
      content: 'Use attendance commands in the configured team Discord server.',
      flags: [MessageFlags.Ephemeral],
    });
    return false;
  }

  private async handleMentorAttendanceResult(
    interaction: ChatInputCommandInteraction,
    target: User,
    action: 'sign in' | 'sign out',
    result: Result<void, Error>,
  ) {
    if (result.isErr()) {
      this.logger.warn(`Mentor ${action} failed for target ${target.id}`);
      return interaction.editReply(formatMentorAttendanceError(result.error, target));
    }

    const pastTense = action === 'sign in' ? 'signed in' : 'signed out';
    const channel = interaction.channel;

    if (channel?.isSendable()) {
      await channel
        .send({
          content: `<@${target.id}> has been ${pastTense} by <@${interaction.user.id}>.`,
          allowedMentions: { parse: [], users: [target.id, interaction.user.id] },
        })
        .catch((error: unknown) => {
          this.logger.warn(
            `Could not announce mentor ${action} for ${target.id}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
    }

    return interaction.editReply(`Successfully ${pastTense} ${target.username}.`);
  }

  @SlashCommand({
    name: 'attendance',
    description: 'Get your current attendance and meeting progress',
  })
  async AttendanceCommand(@Context() [interaction]: SlashCommandContext) {
    if (!(await this.inConfiguredGuild(interaction))) return;
    // Personal attendance information should only be visible to its owner.
    await interaction.deferReply({
      flags: [MessageFlags.Ephemeral],
    });

    const now = new Date();
    const result = await this.attendanceService
      .resolveActiveDiscordUserId(interaction.user.id)
      .andThen((userId) =>
        ResultAsync.fromPromise(this.attendanceOverview.overview(userId, now), (error) =>
          error instanceof Error ? error : new Error(String(error)),
        ),
      );

    if (result.isErr()) {
      this.logger.warn(`Attendance overview failed for user ${interaction.user.id}`);

      return interaction.editReply(formatAttendanceReadError(result.error));
    }

    return interaction.editReply({
      content: formatAttendanceOverview(result.value),
      allowedMentions: { parse: [] },
    });
  }

  @SlashCommand({
    name: 'attendance-leaderboard',
    description: 'Show the top 5 students by meeting hours (mentors and Team Admins only)',
  })
  async AttendanceLeaderboardCommand(@Context() [interaction]: SlashCommandContext) {
    if (!(await this.inConfiguredGuild(interaction))) return;
    // Rankings contain identifiable student information.
    await interaction.deferReply({
      flags: [MessageFlags.Ephemeral],
    });

    const result = await this.attendanceService.getLeaderboardForDiscordUser(interaction.user.id);

    if (result.isErr()) {
      this.logger.warn(`Attendance leaderboard failed for user ${interaction.user.id}`);

      return interaction.editReply(formatAttendanceReadError(result.error));
    }

    return interaction.editReply({
      content: formatAttendanceLeaderboard(result.value),
      allowedMentions: { parse: [] },
    });
  }

  @UseGuards(AttendanceThrottlerGuard)
  @UseFilters(AttendanceInteractionFilter)
  @SlashCommand({
    name: 'signin',
    description: 'Sign in to a team meeting',
  })
  async SigninCommand(
    @Context() [interaction]: SlashCommandContext,
    @Options(new ValidationPipe({ validateCustomDecorators: true }))
    options: AttendanceCodeOptions,
  ) {
    if (!(await this.inConfiguredGuild(interaction))) return;
    await interaction.deferReply({
      flags: [MessageFlags.Ephemeral],
    });

    const { user, guildId, member } = interaction;
    // Discord.js exposes nickname on cached members and nick on raw interaction data.
    const nickname = member && 'nickname' in member ? member.nickname : member?.nick;
    const result = await this.attendanceService.signInWithCode(
      {
        discordId: user.id,
        name: nickname?.trim() || user.globalName || user.username,
        guildId,
      },
      options.code,
    );
    if (result.isErr()) return interaction.editReply(formatAttendanceError(result.error));
    return interaction.editReply(
      result.value.created
        ? 'Signed in! Your Basecamp account is ready. Use this Discord account to sign in on the website.'
        : 'Signed in.',
    );
  }

  @UseGuards(AttendanceThrottlerGuard)
  @UseFilters(AttendanceInteractionFilter)
  @SlashCommand({
    name: 'signout',
    description: 'Sign out of a team meeting',
  })
  async SignoutCommand(
    @Context() [interaction]: SlashCommandContext,
    @Options(new ValidationPipe({ validateCustomDecorators: true }))
    options: AttendanceCodeOptions,
  ) {
    if (!(await this.inConfiguredGuild(interaction))) return;
    await interaction.deferReply({
      flags: [MessageFlags.Ephemeral],
    });

    const result = await this.attendanceService.signOutWithCode(interaction.user.id, options.code);

    return interaction.editReply(
      result.isOk() ? 'Signed out.' : formatAttendanceError(result.error),
    );
  }

  @SlashCommand({
    name: 'mentor-signin',
    description: 'Sign in a member (mentor or Team Admin only)',
  })
  async MentorSigninCommand(
    @Context() [interaction]: SlashCommandContext,
    @Options() options: MentorAttendanceOptions,
  ) {
    if (!(await this.inConfiguredGuild(interaction))) return;
    await interaction.deferReply({
      flags: [MessageFlags.Ephemeral],
    });

    const result = await this.attendanceService.signInForMember(
      interaction.user.id,
      options.user.id,
    );

    return this.handleMentorAttendanceResult(interaction, options.user, 'sign in', result);
  }

  @SlashCommand({
    name: 'mentor-signout',
    description: 'Sign out a member (mentor or Team Admin only)',
  })
  async MentorSignoutCommand(
    @Context() [interaction]: SlashCommandContext,
    @Options() options: MentorAttendanceOptions,
  ) {
    if (!(await this.inConfiguredGuild(interaction))) return;
    await interaction.deferReply({
      flags: [MessageFlags.Ephemeral],
    });

    const result = await this.attendanceService.signOutForMember(
      interaction.user.id,
      options.user.id,
    );

    return this.handleMentorAttendanceResult(interaction, options.user, 'sign out', result);
  }
}
