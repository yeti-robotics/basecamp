import type { AttendanceSettings } from '@repo/contracts/attendance';
import { readOptional } from './api-server';

export function getAttendanceSettings() {
  return readOptional<AttendanceSettings>('/api/settings/attendance');
}
