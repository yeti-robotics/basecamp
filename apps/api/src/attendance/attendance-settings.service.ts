import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { attendance_settings as settings } from '../database/schema/attendance-settings.js';
import { user } from '../database/schema/auth.js';

function deriveKey(password: string, salt: string): Promise<Buffer> {
  const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

@Injectable()
export class AttendanceSettingsService {
  private readonly fallbackPassword: string | undefined;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService,
  ) {
    this.fallbackPassword = config.get<string>('ATTENDANCE_DISPLAY_PASSWORD')?.trim() || undefined;
  }

  async status() {
    const [row] = await this.database.db
      .select({ updatedAt: settings.updated_at, name: user.name })
      .from(settings)
      .leftJoin(user, eq(user.id, settings.updated_by))
      .limit(1);
    return {
      displayPasswordConfigured: Boolean(row || this.fallbackPassword),
      updatedAt: row?.updatedAt ?? null,
      updatedBy: row?.name == null ? null : { name: row.name },
    };
  }

  async setPassword(password: string, actorId: string): Promise<void> {
    const salt = randomBytes(16).toString('hex');
    const key = await deriveKey(password, salt);
    const values = {
      display_password_hash: `scrypt-v1:${salt}:${key.toString('hex')}`,
      updated_by: actorId,
    };
    await this.database.db
      .insert(settings)
      .values(values)
      .onConflictDoUpdate({
        target: settings.id,
        set: {
          ...values,
          updated_at: sql`clock_timestamp()`,
          display_password_version: sql`${settings.display_password_version} + 1`,
        },
      });
  }

  async currentVersion(): Promise<number | null> {
    const [row] = await this.database.db
      .select({ version: settings.display_password_version })
      .from(settings)
      .limit(1);
    return row?.version ?? (this.fallbackPassword ? 0 : null);
  }

  async verifyPassword(password: string): Promise<number | null> {
    // Use the version from the same read as the hash, even if a rotation races login.
    const [row] = await this.database.db
      .select({ hash: settings.display_password_hash, version: settings.display_password_version })
      .from(settings)
      .limit(1);
    if (!row) {
      if (!this.fallbackPassword) return null;
      const supplied = createHash('sha256').update(password).digest();
      const expected = createHash('sha256').update(this.fallbackPassword).digest();
      return timingSafeEqual(supplied, expected) ? 0 : null;
    }
    const match = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(row.hash);
    if (!match) return null;
    const supplied = await deriveKey(password, match[1]);
    return timingSafeEqual(supplied, Buffer.from(match[2], 'hex')) ? row.version : null;
  }
}
