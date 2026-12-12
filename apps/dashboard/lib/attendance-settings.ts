import { apiFetch } from './api-server';

type AttendanceSettings = {
  displayPasswordConfigured: boolean;
  updatedAt: string | null;
  updatedBy: { name: string } | null;
};

export async function getAttendanceSettings(): Promise<AttendanceSettings | null> {
  try {
    const response = await apiFetch('/api/settings/attendance');
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}
