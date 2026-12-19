import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AttendanceCreditRules } from '@repo/contracts/attendance';
import { eq, sql } from 'drizzle-orm';
import { SettingsCipher } from '../common/settings-cipher.js';
import { DatabaseService } from '../database/database.service.js';
import {
  attendanceCreditRules,
  attendance_settings as settings,
} from '../database/schema/attendance-settings.js';
import { user } from '../database/schema/auth.js';
import { readCreditRules } from './attendance-credit.js';

function deriveKey(password: string, salt: string): Promise<Buffer> {
  const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function generateSeed(): string {
  // Each uniform five-bit index contributes one Base32 character (160 bits total).
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  return Array.from(randomBytes(32), (byte) => alphabet.charAt(byte & 31)).join('');
}

@Injectable()
export class AttendanceSettingsService {
  private readonly cipher: SettingsCipher;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService,
  ) {
    this.cipher = new SettingsCipher(
      config.get<string>('BASECAMP_ENCRYPTION_KEY'),
      'attendance-totp',
    );
  }

  async readSeed(): Promise<string | null> {
    const [row] = await this.database.db
      .select({ ciphertext: settings.totp_seed_ciphertext })
      .from(settings)
      .limit(1);
    return row ? this.cipher.decrypt(row.ciphertext) : null;
  }

  async status() {
    const [row] = await this.database.db
      .select({ updatedAt: settings.updated_at, name: user.name })
      .from(settings)
      .leftJoin(user, eq(user.id, settings.updated_by))
      .limit(1);
    return {
      creditRules: await readCreditRules(this.database.db),
      displayPasswordConfigured: Boolean(row),
      updatedAt: row?.updatedAt ?? null,
      updatedBy: row?.name == null ? null : { name: row.name },
    };
  }

  async setCreditRules(rules: AttendanceCreditRules, actorId: string) {
    const values = { ...rules, updatedBy: actorId };
    await this.database.db
      .insert(attendanceCreditRules)
      .values(values)
      .onConflictDoUpdate({
        target: attendanceCreditRules.id,
        set: { ...values, updatedAt: sql`clock_timestamp()` },
      });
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
      // Only the first insert stores a seed. Concurrent saves and password changes
      // update the hash and session version without replacing that seed.
      .values({ ...values, totp_seed_ciphertext: this.cipher.encrypt(generateSeed()) })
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
    return row?.version ?? null;
  }

  async verifyPassword(password: string): Promise<number | null> {
    // Use the version from the same read as the hash, even if a rotation races login.
    const [row] = await this.database.db
      .select({ hash: settings.display_password_hash, version: settings.display_password_version })
      .from(settings)
      .limit(1);
    if (!row) return null;
    const match = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(row.hash);
    if (!match) return null;
    const supplied = await deriveKey(password, match[1]);
    return timingSafeEqual(supplied, Buffer.from(match[2], 'hex')) ? row.version : null;
  }
}
