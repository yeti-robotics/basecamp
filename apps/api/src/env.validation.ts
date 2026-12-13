import { isIP } from 'node:net';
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
const optionalDiscordSnowflake = optionalNonblank.refine(
  (value) => value === undefined || /^\d{17,20}$/.test(value),
  'DISCORD_DEVELOPMENT_GUILD_ID must be a Discord snowflake',
);
function trustedNetwork(entry: string) {
  if (entry === 'loopback') return true;
  const [address, prefix, ...extra] = entry.split('/');
  const family = isIP(address);
  if (!family || extra.length) return false;
  return (
    prefix === undefined ||
    (/^[1-9]\d*$/.test(prefix) && Number(prefix) <= (family === 4 ? 32 : 128))
  );
}

export const envSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    DATABASE_URL: postgresUrl,
    BETTER_AUTH_SECRET: z.string().trim().min(32),
    BETTER_AUTH_URL: httpUrl.refine((value) => {
      if (!URL.canParse(value)) return false;
      const origin = new URL(value).origin;
      return value === origin || value === `${origin}/`;
    }, 'Use a canonical dashboard origin without credentials, path, query or fragment'),
    ATTENDANCE_TRUSTED_PROXY: optionalNonblank.refine(
      (value) => !value || value.split(',').every((entry) => trustedNetwork(entry.trim())),
      'Specify loopback, exact proxy IPs or scoped CIDRs',
    ),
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
    DISCORD_DEVELOPMENT_GUILD_ID: optionalDiscordSnowflake,
    PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.BETTER_AUTH_URL.startsWith('https://'), {
    path: ['BETTER_AUTH_URL'],
    message: 'Production requires an HTTPS dashboard origin',
  });

export type ApiEnv = z.infer<typeof envSchema>;
