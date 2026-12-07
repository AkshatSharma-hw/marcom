/**
 * XC-003. The one scope line: "Silk Hair · Beauty & Personal Care · All regions".
 *
 * Built from the filter set in the top bar and, where a part is left open, from what
 * the reader holds. `db` must be the reader's own view (`useLiveDB`), so an open part
 * names the person's brands, units or regions rather than claiming "All". Every page
 * label and empty-state hint reads this; none builds its own.
 */
import { getPackDB } from '@/data/seed';
import type { SeedDB } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';

export interface ScopeFilter {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

type Named = { id: string; name: string };
type ScopeRows = Pick<SeedDB, 'brands' | 'businessUnits' | 'regions'>;

/** Names shown before the rest are counted: "A, B, C +2". */
const NAMES_SHOWN = 3;

function part(rows: readonly Named[], total: number, id: string | undefined, noun: string): string {
  const chosen = id ? rows.find((row) => row.id === id) : undefined;
  if (chosen) return chosen.name;
  if (rows.length === 0 || rows.length >= total) return `All ${noun}`;
  const names = rows.map((row) => row.name);
  const extra = names.length - NAMES_SHOWN;
  return extra > 0 ? `${names.slice(0, NAMES_SHOWN).join(', ')} +${extra}` : names.join(', ');
}

/**
 * "Silk Hair · Beauty & Personal Care · All regions", without the "Scope:" prefix. PLAN-008:
 * a store-scoped reader's stores close the line: "… · India · Bazaar Square".
 */
export function scopeLabelOf(
  scope: ScopeFilter,
  db: ScopeRows,
  whole: ScopeRows = getPackDB(activeDemoPackId()),
  storeNames: readonly string[] = [],
): string {
  return [
    part(db.brands, whole.brands.length, scope.brandId, 'brands'),
    part(db.businessUnits, whole.businessUnits.length, scope.businessUnitId, 'business units'),
    part(db.regions, whole.regions.length, scope.regionId, 'regions'),
    ...(storeNames.length > 0 ? [storeNames.join(', ')] : []),
  ].join(' · ');
}

/** What a person holds, as access grants resolve it (`heldScope`): null means all. */
export interface HeldIds {
  brandIds: readonly string[] | null;
  businessUnitIds: readonly string[] | null;
  regionIds: readonly string[] | null;
}

/**
 * XC-007. The scope line for a person before they sign in, from the grants that decide
 * what the app then shows them, so the login picker and the page header name the same
 * scope: "All brands · All business units · All regions" for the CMO on both.
 */
export function heldScopeLabelOf(held: HeldIds, whole: ScopeRows = getPackDB(activeDemoPackId())): string {
  const keep = <T extends Named>(rows: readonly T[], ids: readonly string[] | null): T[] =>
    ids === null ? [...rows] : rows.filter((row) => ids.includes(row.id));
  return scopeLabelOf(
    {},
    {
      brands: keep(whole.brands, held.brandIds),
      businessUnits: keep(whole.businessUnits, held.businessUnitIds),
      regions: keep(whole.regions, held.regionIds),
    },
    whole,
  );
}

/** A roll-up over the reader's brands: "Your brands: Sparkle Dish + Silk Hair", or null when it is every brand. */
export function rollupLabelOf(db: Pick<SeedDB, 'brands'>, whole: Pick<SeedDB, 'brands'> = getPackDB(activeDemoPackId())): string | null {
  if (db.brands.length === 0 || db.brands.length >= whole.brands.length) return null;
  return `Your brands: ${db.brands.map((b) => b.name).join(' + ')}`;
}
