import 'server-only';
import type { ManufacturingDetail, ManufacturingList } from '@repo/contracts/procurement';
import { apiReadJson } from './api-server';

export async function getProcurementParts(): Promise<ManufacturingList | null> {
  const result = await apiReadJson<ManufacturingList>('/api/procurement/parts');
  return result.kind === 'success' ? result.data : null;
}

export async function getProcurementPart(id: number): Promise<ManufacturingDetail | null> {
  const result = await apiReadJson<ManufacturingDetail>(`/api/procurement/parts/${id}`);
  return result.kind === 'success' ? result.data : null;
}
