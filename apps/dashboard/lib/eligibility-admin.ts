import { apiFetch } from './api-server';
import type { Eligibility, Rule } from './eligibility';

type AdminData = {
  rules: { rules: Rule[] };
  roster: { members: { userId: string; eligibility: Eligibility; noMeetings: boolean }[] };
};

export async function getEligibilityAdminData<K extends keyof AdminData>(
  resource: K,
  seasonId: number,
): Promise<AdminData[K] | null> {
  const query = resource === 'rules' ? `?seasonId=${seasonId}` : '';
  try {
    const response = await apiFetch(`/api/eligibility/${resource}${query}`);
    if (!response.ok) return null;
    const data = (await response.json()) as AdminData[K] & { seasonId: number };
    return data.seasonId === seasonId ? data : null;
  } catch {
    return null;
  }
}
