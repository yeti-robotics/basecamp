import {
  BadRequestException,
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
import { IsInt, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { TeamAdminGuard } from '../access/team-admin.guard.js';
import { AttendanceSettingsService } from './attendance-settings.service.js';

class CreditRulesDto {
  @IsInt()
  @Min(1)
  @Max(1440)
  staleMinutes!: number;
  @IsInt()
  @Min(1)
  @Max(1440)
  creditMinutes!: number;
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(100)
  meetingPercent!: number | null;
}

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

  @Put('credit')
  @HttpCode(204)
  setCredit(@Session() session: UserSession, @Body(writeBody) body: CreditRulesDto) {
    if (body.creditMinutes > body.staleMinutes)
      throw new BadRequestException('Credit exceeds the minimum elapsed time');
    return this.settings.setCreditRules(body, session.user.id);
  }

  @Put('display-password')
  @HttpCode(204)
  setPassword(@Session() session: UserSession, @Body(writeBody) body: SetDisplayPasswordDto) {
    return this.settings.setPassword(body.password, session.user.id);
  }
}
