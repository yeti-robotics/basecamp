export type AdmissionPolicy = 'guild' | 'invite';

export interface AdmissionSettings<Instant = string> {
  policy: AdmissionPolicy;
  invitations: { discordId: string; expiresAt: Instant }[];
}
