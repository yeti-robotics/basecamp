import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  ParseIntPipe,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { recordId as seasonId, settings } from '@repo/contracts/forms';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { z } from 'zod';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { TeamAdminGuard } from '../access/team-admin.guard.js';
import { EligibilityService } from './eligibility.service.js';

const decision = z.strictObject({
  seasonId,
  userId: z.string().trim().min(1),
  eligible: z.boolean().nullable(),
  reason: z.string().trim().min(1).max(500),
});

@Controller('api/eligibility')
@UseGuards(ActiveAccountGuard, TeamAdminGuard)
export class EligibilityController {
  constructor(private readonly eligibility: EligibilityService) {}

  @Get('rules')
  @Header('Cache-Control', 'private, no-store')
  rules(@Query('seasonId', new ParseIntPipe({ optional: true })) id?: number) {
    if (id !== undefined && !seasonId.safeParse(id).success) {
      throw new BadRequestException('Invalid season');
    }
    return this.eligibility.rules(id);
  }

  @Put('rules')
  save(@Session() session: UserSession, @Body() body: unknown) {
    const parsed = settings.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        'Provide one target per group. Use nonnegative hours and percentages up to 100 with at most two decimal places.',
      );
    }
    return this.eligibility.save(session.user.id, parsed.data);
  }

  @Get('roster')
  @Header('Cache-Control', 'private, no-store')
  roster() {
    return this.eligibility.roster();
  }

  @Put('override')
  override(@Session() session: UserSession, @Body() body: unknown) {
    const parsed = decision.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        'Provide a season, student, decision and reason of 1 to 500 characters.',
      );
    }
    return this.eligibility.override(session.user.id, parsed.data);
  }
}
