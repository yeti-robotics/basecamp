import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Put,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Branding } from '@repo/contracts/branding';
import { AllowAnonymous, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { isNotNull } from 'drizzle-orm';
import sharp from 'sharp';
import { z } from 'zod';
import { DatabaseService } from '../database/database.service.js';
import { teamBranding } from '../database/schema/team-settings.js';
import { AccessService } from './access.service.js';
import { ActiveAccountGuard } from './active-account.guard.js';
import { authorizationLock } from './authorization-lock.js';
import { TeamAdminGuard } from './team-admin.guard.js';

const color = z.string().regex(/^#[a-f0-9]{6}$/i);
// Omitted images stay unchanged. An explicit null clears an upload.
const image = z.string().max(45000).startsWith('data:image/webp;base64,').nullish();
const input = z.strictObject({
  name: z.string().trim().min(1).max(64),
  primary: color,
  secondary: color,
  logo: image,
  favicon: image,
});

async function normalize(value: string | null | undefined, size: number) {
  if (value == null) return value;
  try {
    const source = Buffer.from(value.slice('data:image/webp;base64,'.length), 'base64');
    if (source.toString('ascii', 0, 4) !== 'RIFF' || source.toString('ascii', 8, 12) !== 'WEBP')
      throw new Error();
    const result = await sharp(source, { limitInputPixels: 256 * 256 })
      .resize(size, size, { fit: 'contain', background: 'transparent' })
      .png()
      .toBuffer();
    return result.toString('base64');
  } catch {
    throw new BadRequestException('Invalid branding image.');
  }
}

@Controller('api/access/branding')
export class BrandingController {
  constructor(
    private readonly database: DatabaseService,
    private readonly access: AccessService,
  ) {}

  @Get()
  @AllowAnonymous()
  @Header('Cache-Control', 'no-store')
  async read(): Promise<{ branding: Branding | null }> {
    const [row] = await this.database.db
      .select({
        name: teamBranding.name,
        primary: teamBranding.primary,
        secondary: teamBranding.secondary,
        revision: teamBranding.revision,
        logo: isNotNull(teamBranding.logo),
        favicon: isNotNull(teamBranding.favicon),
      })
      .from(teamBranding)
      .limit(1);
    if (!row) return { branding: null };
    const { name, primary, secondary, revision } = row;
    return {
      branding: {
        name,
        primary,
        secondary,
        logo: row.logo ? `/api/access/branding/logo?v=${revision}` : null,
        favicon: row.favicon ? `/api/access/branding/favicon?v=${revision}` : null,
      },
    };
  }

  @Get(':kind')
  @AllowAnonymous()
  @Header('Cache-Control', 'no-cache')
  async asset(@Param('kind') kind: string) {
    const [row] = await this.database.db.select().from(teamBranding).limit(1);
    const data =
      kind === 'logo' ? row?.logo : kind === 'favicon' ? (row?.favicon ?? row?.logo) : null;
    if (!data) throw new NotFoundException();
    const bytes = Buffer.from(data, 'base64');
    return new StreamableFile(
      kind === 'favicon' && !row.favicon ? await sharp(bytes).resize(48).png().toBuffer() : bytes,
      { type: 'image/png' },
    );
  }

  @Put()
  @UseGuards(ActiveAccountGuard, TeamAdminGuard)
  async save(@Session() { session, user }: UserSession, @Body() body: unknown) {
    if ('impersonatedBy' in session && session.impersonatedBy) throw new ForbiddenException();
    const parsed = input.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid team branding.');
    const { logo, favicon, ...fields } = parsed.data;
    const values = {
      ...fields,
      revision: randomUUID(),
      logo: await normalize(logo, 192),
      favicon: await normalize(favicon, 48),
    };
    await this.database.db.transaction(async (tx) => {
      await tx.execute(authorizationLock());
      await this.access.assertTeamAdmin(tx, user.id, new Date());
      await tx
        .insert(teamBranding)
        .values(values)
        .onConflictDoUpdate({ target: teamBranding.id, set: values });
    });
    return { saved: true };
  }
}
