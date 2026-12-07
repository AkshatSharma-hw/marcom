/**
 * The overlay people every pack seats beside its seeded roster (src/data/enterprise/accessUsers.ts
 * names them per pack). Their ids are fixed, so a seed row may point at one, for example
 * a brand's own Brand Manager as the approver of that brand's item (AGOV-002). Kept here,
 * with no imports, so the seed's link check can know them without an import cycle.
 */
import type { AppRole } from '@/data/types';

export type OverlayKey =
  | 'sales'
  | 'account'
  | 'regional'
  | 'trade'
  | 'field'
  | 'finance'
  | 'success'
  | 'oneBrand'
  | 'otherBrand';

export interface OverlaySlot {
  key: OverlayKey;
  id: string;
  role: AppRole;
}

export const OVERLAY_SLOTS: readonly OverlaySlot[] = [
  { key: 'sales', id: 'STK-G01', role: 'Sales Executive' },
  { key: 'account', id: 'STK-G02', role: 'Account Executive' },
  { key: 'regional', id: 'STK-G03', role: 'Regional Marketing Lead' },
  { key: 'trade', id: 'STK-G04', role: 'Trade Marketer' },
  { key: 'field', id: 'STK-G05', role: 'Field and Store Team' },
  { key: 'finance', id: 'STK-G06', role: 'Finance Analyst' },
  { key: 'success', id: 'STK-G07', role: 'Customer Success Manager' },
  { key: 'oneBrand', id: 'STK-G08', role: 'Brand Manager' },
  { key: 'otherBrand', id: 'STK-G09', role: 'Brand Manager' },
];

/** The organizational structure's sample people: one per role, `STK-O01` on, in role order. */
export const ORG_PERSON_PREFIX = 'STK-O';

/** The id of the person seated in the role at this index of the structure's role list. */
export const orgPersonIdAt = (index: number): string => `${ORG_PERSON_PREFIX}${String(index + 1).padStart(2, '0')}`;
