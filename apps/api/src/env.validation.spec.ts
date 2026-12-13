import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configOptions } from './config.options.js';
import { envSchema } from './env.validation.js';

const valid = {
  BASECAMP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  DATABASE_URL: 'postgresql://user:password@localhost/basecamp',
  BETTER_AUTH_SECRET: 'test-secret-at-least-thirty-two-characters',
  BETTER_AUTH_URL: 'http://localhost:3000',
  ATTENDANCE_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS: '123456789012345678, 234567890123456789',
};

describe('API environment schema', () => {
  it('defaults the port and coerces an explicitly configured port', () => {
    expect(envSchema.parse(valid).PORT).toBe(8000);
    expect(envSchema.parse({ ...valid, PORT: '3001' }).PORT).toBe(3001);
  });

  it('does not require an admission bot token', () => {
    expect(envSchema.safeParse(valid).success).toBe(true);
    expect(
      envSchema.safeParse({ ...valid, DISCORD_ADMISSION_BOT_TOKEN: 'obsolete-token' }).success,
    ).toBe(true);
  });

  it('requires a 32-byte encryption key even with the bot disabled', () => {
    const key = Buffer.alloc(32, 1).toString('base64');
    expect(envSchema.safeParse({ ...valid, BASECAMP_ENCRYPTION_KEY: undefined }).success).toBe(
      false,
    );
    expect(
      envSchema.parse({ ...valid, BASECAMP_ENCRYPTION_KEY: key }).BASECAMP_ENCRYPTION_KEY,
    ).toBe(key);
  });

  it('allows a development guild setting without configuring a Discord bot token', () => {
    expect(envSchema.safeParse(valid).success).toBe(true);
    expect(
      envSchema.safeParse({ ...valid, DISCORD_DEVELOPMENT_GUILD_ID: '123456789012345678' }).success,
    ).toBe(true);
  });

  it('accepts optional form notification settings', () => {
    const parsed = envSchema.parse({
      ...valid,
      FORM_NOTIFICATIONS_SECRET: 'form-secret-at-least-thirty-two-chars',
      FORM_NOTIFICATIONS_CHANNEL_ID: '123456789012345678',
    });
    expect(parsed.FORM_NOTIFICATIONS_CHANNEL_ID).toBe('123456789012345678');
    expect(envSchema.parse(valid).FORM_NOTIFICATIONS_SECRET).toBeUndefined();
  });

  it.each([
    ['DATABASE_URL', ''],
    ['DATABASE_URL', 'https://user:secret@example.test/db'],
    ['DATABASE_URL', 'postgres:database'],
    ['BETTER_AUTH_SECRET', 'short'],
    ['BETTER_AUTH_SECRET', '                                '],
    ['BETTER_AUTH_URL', ''],
    ['BETTER_AUTH_URL', 'ftp://auth.example.test'],
    ['BASECAMP_ENCRYPTION_KEY', 'not-base64'],
    ['BASECAMP_ENCRYPTION_KEY', Buffer.alloc(16, 1).toString('base64')],
    ['BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS', 'not-a-snowflake'],
    ['PORT', '0'],
    ['PORT', '65536'],
    ['PORT', '3.5'],
    ['PORT', 'abc'],
    ['DISCORD_DEVELOPMENT_GUILD_ID', 'guild-id'],
    ['FORM_NOTIFICATIONS_SECRET', 'too-short'],
    ['FORM_NOTIFICATIONS_CHANNEL_ID', 'form-channel'],
  ])('rejects invalid %s configuration', (key, value) => {
    const result = envSchema.safeParse({ ...valid, [key]: value });
    expect(result.success).toBe(false);
    if (!result.success && key === 'DATABASE_URL') {
      expect(result.error.message).toContain('DATABASE_URL');
      expect(result.error.message).not.toContain('secret');
    }
  });
});

describe('ConfigModule environment validation', () => {
  const envKeys = [
    'DATABASE_URL',
    'BETTER_AUTH_SECRET',
    'BETTER_AUTH_URL',
    'ATTENDANCE_TOTP_SECRET',
    'BASECAMP_ENCRYPTION_KEY',
    'BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS',
    'DISCORD_DEVELOPMENT_GUILD_ID',
    'PORT',
  ];
  const previousEnv = new Map(envKeys.map((key) => [key, process.env[key]]));
  const modules: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>[] = [];
  let tempDirectory: string | undefined;

  beforeEach(() => {
    Object.assign(process.env, {
      DATABASE_URL: 'postgresql://user:password@localhost/basecamp',
      BETTER_AUTH_SECRET: 'test-secret-at-least-thirty-two-characters',
      BETTER_AUTH_URL: 'http://localhost:3000',
      ATTENDANCE_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      BASECAMP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
      BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS: '123456789012345678',
    });
  });

  afterEach(async () => {
    await Promise.all(modules.splice(0).map((module) => module.close()));
    for (const key of envKeys) {
      const value = previousEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
    tempDirectory = undefined;
  });

  it('exposes coerced schema values through ConfigService', async () => {
    process.env.PORT = '3001';
    const configModule = await ConfigModule.forRoot({ ...configOptions, ignoreEnvFile: true });
    const module = await Test.createTestingModule({ imports: [configModule] }).compile();
    modules.push(module);

    expect(module.get(ConfigService).get<number>('PORT')).toBe(3001);
  });

  it('keeps predefined environment values ahead of env file values', async () => {
    tempDirectory = mkdtempSync(join(tmpdir(), 'basecamp-config-'));
    const envFile = join(tempDirectory, '.env');
    writeFileSync(envFile, 'PORT=3002\n');
    process.env.PORT = '3001';
    const configModule = await ConfigModule.forRoot({ ...configOptions, envFilePath: [envFile] });
    const module = await Test.createTestingModule({ imports: [configModule] }).compile();
    modules.push(module);

    expect(module.get(ConfigService).get<number>('PORT')).toBe(3001);
  });

  it('rejects an invalid port before ConfigService is available', async () => {
    process.env.PORT = 'abc';
    await expect(ConfigModule.forRoot({ ...configOptions, ignoreEnvFile: true })).rejects.toThrow(
      'PORT',
    );
  });
});
