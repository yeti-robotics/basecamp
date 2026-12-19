import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AttendanceExportService } from '../attendance/attendance-export.service.js';
import { DatabaseService } from '../database/database.service.js';
import { googleSettings } from '../database/schema/google.js';
import { readTeamTimeZone } from '../database/team-time-zone.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';
import { GoogleCredentialStore } from './google-credential-store.js';
import { GoogleSheets, GoogleSheetsError } from './google-sheets.js';
import { calendar, tryLock } from './google-store.js';
import { exportSeasons, schedule } from './schedule.js';

@Injectable()
export class GoogleSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GoogleSyncService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopped = false;
  constructor(
    private readonly database: DatabaseService,
    private readonly records: AttendanceExportService,
    private readonly keys: GoogleCredentialStore,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => this.wake(), 60_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }

  wake() {
    if (this.stopped || this.running) return;
    this.running = this.poll()
      .catch(() => {
        this.logger.error('Google export worker unavailable. Check the database and migrations.');
      })
      .finally(() => {
        this.running = undefined;
      });
  }

  private async poll() {
    // Commit the request before publishing. Other API instances can see pending
    // work, and a process crash leaves the request available for replay.
    const ready = await this.database.db.transaction(async (tx) => {
      if (!(await tryLock(tx))) return false;
      const [saved] = await tx.select().from(googleSettings);
      if (saved?.pending != null) return true;
      if (!saved?.enabled) return false;
      const zone = await readTeamTimeZone(tx);
      const now = new Date();
      const pending = schedule(now, zone, saved.lastAttemptDay, saved.lastCoverageDay);
      if (!pending) return false;
      await tx
        .update(googleSettings)
        .set({ pending, lastAttemptDay: localDateInTimeZone(now, zone) });
      return true;
    });
    if (!ready) return;
    await this.database.db.transaction(async (tx) => {
      if (!(await tryLock(tx))) return;
      const [saved] = await tx.select().from(googleSettings);
      if (saved?.pending == null) return;
      const { today, zone, list } = await calendar(tx);
      const selected = exportSeasons(list, saved.pending, today, saved.lastCoverageDay);
      const scheduled = saved.pending === 'daily' || saved.pending === 'all';
      try {
        const sheets = new GoogleSheets(this.keys.read(saved.ciphertext), saved.spreadsheetId);
        const tabs: Parameters<GoogleSheets['publish']>[0] = [];
        let recordCount = 0;
        for (const season of selected) {
          const rows = await this.records.rows(season, zone);
          tabs.push({ id: season.id, name: season.name, rows });
          recordCount += rows.length - 1;
        }
        if (tabs.length) await sheets.publish(tabs);
        else if (!scheduled)
          throw new GoogleSheetsError('Season no longer exists. Choose another season.');
        await tx.update(googleSettings).set({
          pending: null,
          error: null,
          ...(tabs.length ? { lastSuccessAt: new Date(), recordCount } : {}),
          ...(scheduled ? { lastCoverageDay: today } : {}),
        });
      } catch (error) {
        await tx.update(googleSettings).set({
          pending: null,
          error:
            error instanceof GoogleSheetsError
              ? error.message
              : 'Attendance export failed. Check the connection and retry.',
        });
      }
    });
  }
}
