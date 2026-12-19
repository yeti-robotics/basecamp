import { sql } from 'drizzle-orm';

/** Shared by account suspension, season membership/role changes, and attendance authorization. */
export function authorizationLock() {
  return sql`SELECT pg_advisory_xact_lock(hashtext('basecamp-roster-admins'))`;
}

export function attendanceUserLock(userId: string) {
  return sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
}
