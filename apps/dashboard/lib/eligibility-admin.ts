import { headers } from 'next/headers';
import type { Eligibility, Rule } from './eligibility';

type AdminData = {
  rules: { rules: Rule[] };
  roster: { members: { userId: string; eligibility: Eligibility; noMeetings: boolean }[] };
};

export async function getEligibilityAdminData<K extends keyof AdminData>(
  resource: K,
  seasonId: number,
): Promise<AdminData[K] | null> {
  const cookie = (await headers()).get('cookie');
  if (!cookie) return null;
  const api = process.env.API_INTERNAL_URL ?? 'http://localhost:8000';
  const query = resource === 'rules' ? `?seasonId=${seasonId}` : '';
  try {
    const response = await fetch(`${api}/api/eligibility/${resource}${query}`, {
      headers: { cookie },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const data = (await response.json()) as AdminData[K] & { seasonId: number };
    return data.seasonId === seasonId ? data : null;
  } catch {
    return null;
  }
}
