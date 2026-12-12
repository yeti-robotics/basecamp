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
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { z } from 'zod';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { TeamAdminGuard } from '../access/team-admin.guard.js';
import { EligibilityService } from './eligibility.service.js';
import { defaultRules } from './requirements.js';

const seasonId = z.int32().positive();
const rule = z
  .strictObject({
    metric: z.enum(['outreach', 'attendance']),
    audience: z.enum(['rookie', 'veteran', 'member', 'leadership']),
    operator: z.literal('gte'),
    threshold: z.number().nonnegative().multipleOf(0.01).max(9_999_999_999.99),
    enabled: z.boolean(),
  })
  .refine((row) => row.metric !== 'attendance' || row.threshold <= 100);

const ruleSet = z
  .array(rule)
  .length(defaultRules.length)
  .refine((rows) =>
    defaultRules.every(({ metric, audience }) =>
      rows.some((row) => row.metric === metric && row.audience === audience),
    ),
  );

const settings = z.strictObject({ seasonId, originalRules: ruleSet, rules: ruleSet });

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
