import { decodeSeed } from '@repo/attendance-code';
import { z } from 'zod';

const nonblank = z.string().trim().min(1);
const optionalNonblank = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);
const encryptionKey = nonblank.refine((value) => {
  const key = Buffer.from(value, 'base64');
  return key.length === 32 && key.toString('base64') === value;
}, 'BASECAMP_ENCRYPTION_KEY must be a base64-encoded 32-byte key');

const httpUrl = z.url({ protocol: /^https?$/, hostname: /.+/ }).trim();
const postgresUrl = z.url({ protocol: /^postgres(?:ql)?$/, hostname: /.+/ }).trim();
const bootstrapDiscordIds = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined)
  .refine(
    (value) => value === undefined || value.split(',').every((id) => /^\d{17,20}$/.test(id.trim())),
    'BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS must be a comma-separated list of Discord snowflakes',
  );
const optionalDiscordSnowflake = (name: string) =>
  optionalNonblank.refine(
    (value) => value === undefined || /^\d{17,20}$/.test(value),
    `${name} must be a Discord snowflake`,
  );
const optionalFormSecret = optionalNonblank.refine(
  (value) => value === undefined || value.length >= 32,
  'FORM_NOTIFICATIONS_SECRET must be at least 32 characters',
);

export const envSchema = z.object({
  DATABASE_URL: postgresUrl,
  BETTER_AUTH_SECRET: z.string().trim().min(32),
  BETTER_AUTH_URL: httpUrl,
  ATTENDANCE_TRUSTED_PROXY: optionalNonblank,
  ATTENDANCE_TOTP_SECRET: z.string().refine((value) => {
    try {
      decodeSeed(value);
      return true;
    } catch {
      return false;
    }
  }, 'ATTENDANCE_TOTP_SECRET must be a Base32 seed of at least 20 bytes'),
  BASECAMP_ENCRYPTION_KEY: encryptionKey,
  BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS: bootstrapDiscordIds,
  BASECAMP_LOCAL_IMPERSONATION: z.enum(['true', 'false']).optional(),
  DISCORD_DEVELOPMENT_GUILD_ID: optionalDiscordSnowflake('DISCORD_DEVELOPMENT_GUILD_ID'),
  FORM_NOTIFICATIONS_SECRET: optionalFormSecret,
  FORM_NOTIFICATIONS_CHANNEL_ID: optionalDiscordSnowflake('FORM_NOTIFICATIONS_CHANNEL_ID'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
});

export type ApiEnv = z.infer<typeof envSchema>;
