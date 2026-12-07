/**
 * SC-05. Personas, segments, claims, assets, templates and channel plans have an owner
 * scope. One reading for all of them, so a list and an edit gate cannot disagree.
 */

import type { OwnerScope } from '@/data/enterprise/brandMarket';

export type { OwnerScope };

/** Any of the fields a shared object carries its ownership in. */
export interface OwnedRecord {
  ownerScope?: OwnerScope;
  shared?: boolean;
  productId?: string;
  brandId?: string;
  brandIds?: readonly string[];
  businessUnitId?: string;
  overrideAllowed?: boolean;
}

/** A row naming no owner belongs to the enterprise, as a persona used by many brands does. */
export function ownerScopeOf(record: OwnedRecord): OwnerScope {
  if (record.ownerScope) return record.ownerScope;
  if (record.shared) return 'Enterprise';
  if (record.productId) return 'Product';
  if (record.brandId || (record.brandIds?.length ?? 0) > 0) return 'Brand';
  return record.businessUnitId ? 'Business unit' : 'Enterprise';
}

/**
 * SC-05, generalised from `canOverrideClaim`. A brand may use an enterprise object, and
 * may override it only where the owner allows. `holdsEnterprise` is the person who owns it.
 */
export function canOverrideObject(record: OwnedRecord, holdsEnterprise: boolean): boolean {
  return ownerScopeOf(record) !== 'Enterprise' || holdsEnterprise || record.overrideAllowed === true;
}

export const OVERRIDE_BLOCKED = 'An enterprise object. You can use it, but only its owner can change it.';
