import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { GoogleStatus } from '@repo/contracts/google';
import { AccessService } from '../access/access.service.js';
import { authorizationLock } from '../access/authorization-lock.js';
import { DatabaseService } from '../database/database.service.js';
import { googleSettings } from '../database/schema/google.js';
import { GoogleCredentialStore } from './google-credential-store.js';
import { GoogleSheets, GoogleSheetsError, parseCredentials } from './google-sheets.js';
import { calendar, type Settings, type Transaction, tryLock } from './google-store.js';
import { GoogleSyncService } from './google-sync.service.js';
import { current } from './schedule.js';

type Connection = { spreadsheetUrl: string; credentials?: unknown };

@Injectable()
export class GoogleSettingsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly access: AccessService,
    private readonly keys: GoogleCredentialStore,
    private readonly worker: GoogleSyncService,
  ) {}

  async status(): Promise<GoogleStatus> {
    const db = this.database.db;
    const [saved] = await db.select().from(googleSettings);
    const { today, list } = await calendar(db);
    return {
      email: saved?.email ?? null,
      spreadsheetUrl: saved
        ? `https://docs.google.com/spreadsheets/d/${saved.spreadsheetId}/edit`
        : null,
      enabled: saved?.enabled ?? false,
      lastSuccessAt: saved?.lastSuccessAt?.toISOString() ?? null,
      recordCount: saved?.recordCount ?? null,
      error: saved?.error ?? null,
      syncing: saved?.pending != null,
      seasons: list.map((season) => ({
        id: season.id,
        name: season.name,
        current: current(season, today),
      })),
    };
  }

  async test(input: Connection) {
    await this.verify(input);
  }

  private spreadsheetId(url: string) {
    const id =
      /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{1,255})(?:[/?#]|$)/.exec(
        url,
      )?.[1];
    if (!id) throw new BadRequestException('Enter a Google Sheets spreadsheet URL.');
    return id;
  }

  private async verify(input: Connection) {
    const spreadsheetId = this.spreadsheetId(input.spreadsheetUrl);
    const [saved] = await this.database.db.select().from(googleSettings);
    try {
      if (!saved && !input.credentials)
        throw new BadRequestException('Upload a service account JSON file.');
      const credentials =
        input.credentials === undefined && saved
          ? this.keys.read(saved.ciphertext)
          : parseCredentials(input.credentials);
      await new GoogleSheets(credentials, spreadsheetId).test();
      return { credentials, spreadsheetId, saved };
    } catch (error) {
      if (error instanceof GoogleSheetsError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  private async change(
    actorId: string,
    write: (tx: Transaction, saved: Settings | undefined) => Promise<void>,
  ) {
    await this.database.db.transaction(async (tx) => {
      if (!(await tryLock(tx)))
        throw new ConflictException('Google export is busy. Try again shortly.');
      await tx.execute(authorizationLock());
      await this.access.assertTeamAdmin(tx, actorId, new Date());
      const [saved] = await tx.select().from(googleSettings);
      if (saved?.pending != null)
        throw new ConflictException('An attendance sync is already queued.');
      await write(tx, saved);
    });
    const status = await this.status();
    if (status.syncing) this.worker.wake();
    return status;
  }

  async save(actorId: string, input: Connection & { enabled: boolean }) {
    // An administrator can always pause the existing schedule during a Google outage.
    if (!input.enabled && input.credentials === undefined) {
      const id = this.spreadsheetId(input.spreadsheetUrl);
      const [existing] = await this.database.db.select().from(googleSettings);
      if (existing?.spreadsheetId === id) {
        return this.change(actorId, async (tx, saved) => {
          if (saved?.spreadsheetId !== id)
            throw new ConflictException('Google settings changed. Reload and try again.');
          await tx.update(googleSettings).set({ enabled: false });
        });
      }
    }
    const tested = await this.verify(input);
    return this.change(actorId, async (tx, saved) => {
      if (saved?.ciphertext !== tested.saved?.ciphertext)
        throw new ConflictException('Google settings changed. Reload and try again.');
      const settings = {
        email: tested.credentials.client_email,
        ciphertext: this.keys.seal(tested.credentials),
        spreadsheetId: tested.spreadsheetId,
        enabled: input.enabled,
      };
      if (saved?.spreadsheetId === settings.spreadsheetId) {
        await tx.update(googleSettings).set(settings);
      } else {
        const { today } = await calendar(tx);
        await tx.delete(googleSettings);
        await tx
          .insert(googleSettings)
          .values({ ...settings, pending: 'all', lastAttemptDay: today });
      }
    });
  }

  sync(actorId: string, input: { seasonId?: number; all?: boolean }) {
    return this.change(actorId, async (tx, saved) => {
      if (!saved) throw new BadRequestException('Connect a spreadsheet first.');
      const { today, list } = await calendar(tx);
      const season = list.find((s) =>
        input.seasonId !== undefined ? s.id === input.seasonId : current(s, today),
      );
      const pending = input.all ? 'all' : season?.id;
      if (!pending) throw new BadRequestException('Choose an existing season to sync.');
      await tx.update(googleSettings).set({ pending });
    });
  }

  disconnect(actorId: string) {
    return this.change(actorId, async (tx) => {
      await tx.delete(googleSettings);
    });
  }
}
