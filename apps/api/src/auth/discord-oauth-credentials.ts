import { z } from 'zod';

export const credentials = z.strictObject({
  clientId: z.string().regex(/^\d{17,20}$/),
  clientSecret: z.string().min(1).max(512).regex(/^\S+$/),
});
export type DiscordOAuthCredentials = z.infer<typeof credentials>;
