import type { AttendanceSession } from '@repo/contracts/attendance';

export function failureMessage(status: number): string {
  switch (status) {
    case 400:
      return 'Incorrect or expired code. Use the current code on the facility display.';
    case 401:
      return 'Your session has expired. Sign in to Basecamp again.';
    case 403:
      return 'An active season membership is required. Contact a Team Admin.';
    case 409:
      return 'Your attendance state changed. Refresh the status and try again.';
    case 429:
      return 'Too many attempts. Wait one minute before trying again.';
    default:
      return 'Attendance could not be updated. Try again.';
  }
}

export type SessionResult =
  | { session: AttendanceSession; error: null }
  | { session: null; error: string };
export type SessionSnapshot = { data: SessionResult; updatedAt: number };
export const unavailableSession: SessionResult = {
  session: null,
  error: 'Attendance status is unavailable. Try again shortly.',
};

export async function readSession(response: Response): Promise<SessionResult> {
  if (!response.ok) return { session: null, error: failureMessage(response.status) };
  const result: unknown = await response.json();
  if (
    typeof result !== 'object' ||
    result === null ||
    !('checkedInAt' in result) ||
    (result.checkedInAt !== null &&
      (typeof result.checkedInAt !== 'string' || !Number.isFinite(Date.parse(result.checkedInAt))))
  )
    return unavailableSession;
  return {
    session: {
      checkedInAt: result.checkedInAt,
      ...('missingSignOut' in result &&
      result.missingSignOut === true &&
      result.checkedInAt === null
        ? { missingSignOut: true }
        : {}),
    },
    error: null,
  };
}
