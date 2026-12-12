import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AccessService } from '../access/access.service.js';
import { createAuth } from '../auth.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { DiscordAdmissionService } from './discord-admission.service.js';
import { DiscordOAuthSettings } from './discord-oauth-settings.js';
import { forgetGuildApproval } from './team-admission.js';

export const AUTH = Symbol('AUTH');
export const DISCORD_ADMISSION = Symbol('DISCORD_ADMISSION');

@Module({
  imports: [ConfigModule, DatabaseModule],
  providers: [
    {
      provide: DISCORD_ADMISSION,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) =>
        new DiscordAdmissionService((discordId, guildId) =>
          forgetGuildApproval(database.db, discordId, guildId),
        ),
    },
    {
      provide: AUTH,
      inject: [
        DatabaseService,
        ConfigService,
        DISCORD_ADMISSION,
        AccessService,
        DiscordOAuthSettings,
      ],
      useFactory: async (
        database: DatabaseService,
        config: ConfigService,
        admission: DiscordAdmissionService,
        access: AccessService,
        oauth: DiscordOAuthSettings,
      ) => createAuth(database.db, config, admission, access, await oauth.load(), oauth),
    },
    AccessService,
    DiscordOAuthSettings,
  ],
  exports: [AUTH, DISCORD_ADMISSION, AccessService, DiscordOAuthSettings],
})
export class AuthModule {}
