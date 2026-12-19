import { timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { generateAttendanceCode } from '@repo/attendance-code';
import { AttendanceSettingsService } from './attendance-settings.service.js';

@Injectable()
export class AttendanceCodeService {
  constructor(private readonly settings: AttendanceSettingsService) {}

  async verify(code: string, nowMs = Date.now()): Promise<boolean> {
    if (!/^[0-9]{4}$/.test(code)) return false;

    const seed = await this.settings.readSeed();
    if (!seed) return false;

    let valid = false;
    for (const shift of [-30_000, 0, 30_000]) {
      if (nowMs + shift < 0) continue;
      const candidate = await generateAttendanceCode(seed, nowMs + shift);
      valid = timingSafeEqual(Buffer.from(code), Buffer.from(candidate)) || valid;
    }
    return valid;
  }
}
