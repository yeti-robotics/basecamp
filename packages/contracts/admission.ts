export type AdmissionPolicy = 'guild' | 'invite';

export interface AdmissionSettings<Instant = string> {
  policy: AdmissionPolicy;
  guildId: string;
  invitations: { discordId: string; expiresAt: Instant }[];
}

export interface DiscordOAuthSettings {
  clientId: string;
  pendingClientId: string | null;
  loadedClientId: string;
  pendingLoaded: boolean;
  activeLoaded: boolean;
}
