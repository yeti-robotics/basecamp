export type AdmissionPolicy = 'guild' | 'invite';

export interface AdmissionSettings<Instant = string> {
  policy: AdmissionPolicy;
  guildId: string;
  invitations: { discordId: string; expiresAt: Instant }[];
}
