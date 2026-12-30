export type ProcurementAccess = {
  canRequest: boolean;
  canEditCatalog: boolean;
  canApprove: boolean;
  canReceive: boolean;
  canAdjust: boolean;
};

export type Part = {
  id: number;
  name: string;
  upc: string;
  description: string | null;
  quantityOnHand: number;
};
export type PartInput = { name: string; upc: string; description?: string };
export type MovementKind = 'incoming' | 'outgoing' | 'adjustment' | 'receipt';
export type MovementInput = {
  kind: Exclude<MovementKind, 'receipt'>;
  delta: number;
  reason: string;
};
export type Movement<T = string> = {
  id: number;
  partId: number | null;
  partName: string | null;
  delta: number;
  kind: string;
  reason: string | null;
  occurredAt: T;
  actor: string | null;
  orderId: number | null;
};
export type OrderState = 'requested' | 'approved' | 'ordered' | 'received' | 'cancelled';
export type OrderInput = { partId: number; seller: string; quantity: number; notes?: string };
export type Order = {
  id: number;
  partId: number | null;
  partName: string | null;
  seller: string;
  date: string;
  quantity: number;
  requester: string | null;
  notes: string | null;
  state: string;
};
export type ProcurementList<T> = { access: ProcurementAccess; items: T[]; hasMore: boolean };
export type PartDetail<T = string> = {
  access: ProcurementAccess;
  part: Part;
  movements: Movement<T>[];
  orders: Order[];
  moreMovements: boolean;
  moreOrders: boolean;
};

export type ManufacturingPart = {
  id: number;
  name: string;
  partNumber: string | null;
  description: string | null;
  revision: string | null;
  category: string | null;
  upc: string | null;
  version: number;
  source: string;
  status: string | null;
  quantityOnHand: number;
};
export type ManufacturingList = { items: ManufacturingPart[]; canManage: boolean };
export type ManufacturingDetail = {
  part: ManufacturingPart;
  movements: { id: number; reason: string; quantity: number }[];
  orders: { id: number; seller: string; quantity: number; state: string }[];
  revisions: {
    id: number;
    revision: string | null;
    name: string;
    description: string | null;
    category: string | null;
    upc: string | null;
    actor: string | null;
    changedAt: string;
  }[];
  canRequest: boolean;
  canManage: boolean;
};
