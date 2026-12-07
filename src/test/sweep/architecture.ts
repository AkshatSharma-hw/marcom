/**
 * ARCH-001: no gate signs a version while it has open items. Tests that are about the
 * sign-off route itself first do what the approver would: give every brand a role and
 * make every live card fit its portfolio's model, written to the store before mounting.
 */

import {
  ARCHITECTURE_COLLECTIONS, cardsNeedingUpdate, getArchitectureSeed, workingVersion,
  type ArchitectureVersion, type BrandRoleRecord,
} from '@/data/enterprise/architecture';
import { BRAND_COLLECTIONS, getBrandMarketSeed, type BrandCard } from '@/data/enterprise/brandMarket';
import { activeDemoPackId } from '@/lib/demoPack';
import { storeRows, storedRows } from './orgMount';

const held = <T>(collectionId: string, seed: readonly T[]): T[] => {
  const rows = storedRows<T>(collectionId);
  return rows.length > 0 ? rows : [...seed];
};

export function settleOpenItems(): void {
  const pack = activeDemoPackId();
  const seed = getArchitectureSeed(pack);
  const versions = held<ArchitectureVersion>(ARCHITECTURE_COLLECTIONS.versions, seed.versions);
  const working = workingVersion(versions);
  if (!working) return;
  const roles = held<BrandRoleRecord>(ARCHITECTURE_COLLECTIONS.roles, seed.roles).map((r) =>
    r.role ? r : { ...r, role: 'Product brand' as const },
  );
  const cards = held<BrandCard>(BRAND_COLLECTIONS.brandCards, getBrandMarketSeed(pack).brandCards).map((card) => {
    const portfolio = working.portfolios.find((p) => p.brandIds.includes(card.brandId));
    if (!portfolio || cardsNeedingUpdate(portfolio, portfolio.model, { cards: [card], roles }).length === 0) return card;
    return { ...card, endorsementRule: portfolio.model === 'House of brands' ? 'Stands alone.' : 'Endorsed by the master brand.' };
  });
  storeRows(ARCHITECTURE_COLLECTIONS.roles, roles);
  storeRows(BRAND_COLLECTIONS.brandCards, cards);
}
