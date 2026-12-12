import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Put,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import type { AttendanceSettings } from '@repo/contracts/attendance';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { IsString, Length, Matches } from 'class-validator';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { TeamAdminGuard } from '../access/team-admin.guard.js';
import { AttendanceSettingsService } from './attendance-settings.service.js';

class SetDisplayPasswordDto {
  @IsString()
  @Length(8, 128)
  @Matches(/\S/, { message: 'Password cannot be blank' })
  password!: string;
}

const writeBody = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

@Controller('api/settings/attendance')
@UseGuards(ActiveAccountGuard, TeamAdminGuard)
export class AttendanceSettingsController {
  constructor(private readonly settings: AttendanceSettingsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  getStatus(): Promise<AttendanceSettings<Date>> {
    return this.settings.status();
  }

  @Put('display-password')
  @HttpCode(204)
  setPassword(@Session() session: UserSession, @Body(writeBody) body: SetDisplayPasswordDto) {
    return this.settings.setPassword(body.password, session.user.id);
  }
}
