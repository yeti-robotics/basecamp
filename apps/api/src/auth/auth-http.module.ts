import { Module } from '@nestjs/common';
import { AuthModule as BetterAuthModule } from '@thallesp/nestjs-better-auth';
import type { Auth } from '../auth.js';
import { AUTH, AuthModule } from './auth.module.js';

@Module({
  imports: [
    BetterAuthModule.forRootAsync({
      imports: [AuthModule],
      inject: [AUTH],
      useFactory: (auth: Auth) => ({ auth, disableTrustedOriginsCors: true }),
    }),
  ],
})
export class AuthHttpModule {}
