import { readOptional } from './api-server';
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
  const data = await readOptional<AdminData[K] & { seasonId: number }>(
    `/api/eligibility/${resource}${query}`,
  );
  return data?.seasonId === seasonId ? data : null;
}
