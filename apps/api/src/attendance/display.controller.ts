import {
  Body,
  ConflictException,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { IsNotEmpty, IsString } from 'class-validator';
import type { Request, Response } from 'express';
import { AttendanceSettingsService } from './attendance-settings.service.js';
import { DisplaySessionService, readCookie } from './display-session.service.js';

const sessionLifetimeMs = 43_200_000;
const cookieName = 'attendance_display';

class DisplayLoginDto {
  @IsString()
  @IsNotEmpty()
  password!: string;
}

@AllowAnonymous()
@Controller('api/attendance-display')
export class DisplayController {
  constructor(
    private readonly settings: AttendanceSettingsService,
    private readonly sessions: DisplaySessionService,
    private readonly config: ConfigService,
  ) {}

  @Post('login')
  @UseGuards(ThrottlerGuard)
  @Throttle({ attendance: { limit: 5, ttl: 900_000 } })
  async login(@Body(new ValidationPipe()) body: DisplayLoginDto, @Res() response: Response) {
    const version = await this.settings.verifyPassword(body.password);
    if (version === null) {
      if ((await this.settings.currentVersion()) === null) {
        throw new ConflictException('Display password has not been configured');
      }
      throw new UnauthorizedException();
    }
    response.cookie(cookieName, this.sessions.create(version), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: sessionLifetimeMs,
      path: '/',
    });
    return response.status(204).send();
  }

  private async requireSession(request: Request) {
    const token = readCookie(request.headers.cookie, cookieName);
    if (!token) throw new UnauthorizedException();
    const version = await this.settings.currentVersion();
    if (version === null) throw new UnauthorizedException();
    const expiresAt = this.sessions.verify(token, version);
    if (!expiresAt) throw new UnauthorizedException();
    return expiresAt;
  }

  @Get('session')
  async session(@Req() request: Request, @Res() response: Response) {
    await this.requireSession(request);
    return response.set('Cache-Control', 'no-store').status(204).send();
  }

  // The trusted facility display is the TOTP generator. See the device trust model in README.md.
  @Get('seed')
  async seed(@Req() request: Request, @Res() response: Response) {
    const expiresAt = await this.requireSession(request);
    response.setHeader('Cache-Control', 'no-store');
    return response.json({
      secret: this.config.getOrThrow<string>('ATTENDANCE_TOTP_SECRET'),
      expiresAt,
    });
  }

  @Post('logout')
  logout(@Res() response: Response) {
    response.clearCookie(cookieName, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
    return response.status(204).send();
  }
}
