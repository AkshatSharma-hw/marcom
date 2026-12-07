/**
 * XC-003. Tells a record the reader may not see apart from one that does not exist.
 *
 * Detail pages look a record up in the reader's own view (`useLiveDB`), where an
 * out-of-scope record is simply absent, so it used to read "does not exist" and people
 * raised duplicates. This looks the id up in the whole graph only to say that it
 * exists and who owns it; nothing else of the record is returned.
 */
import type { SeedDB } from '@/data/types';
import { useLiveDB, useWholeLiveDB } from '@/data/useLiveDB';

export interface OutsideScope {
  /** The record's owner, to ask for access. Undefined when the record names none. */
  ownerName?: string;
  /** The reader's own scope in a few words: "Silk Hair, India". */
  readerScope: string;
}

type Rows = Pick<SeedDB, 'brands' | 'businessUnits' | 'regions'>;

/** "Silk Hair, India": the parts of the reader's scope that are narrower than everything. */
export function readerScopeOf(mine: Rows, whole: Rows): string {
  const narrower = (rows: readonly { name: string }[], total: number): string[] =>
    rows.length > 0 && rows.length < total ? rows.map((r) => r.name) : [];
  const brands = narrower(mine.brands, whole.brands.length);
  const units = brands.length > 0 ? [] : narrower(mine.businessUnits, whole.businessUnits.length);
  const parts = [...brands, ...units, ...narrower(mine.regions, whole.regions.length)];
  return parts.length > 0 ? parts.join(', ') : 'your scope';
}

const OWNER_FIELDS = ['ownerStakeholderId', 'ownerId', 'submittedBy', 'requestedBy', 'createdBy'] as const;

/** Null when the record is visible or does not exist at all. */
export function outsideScopeOf(
  collection: keyof SeedDB,
  id: string | undefined,
  mine: SeedDB,
  whole: SeedDB,
): OutsideScope | null {
  if (!id) return null;
  const rowsOf = (db: SeedDB) => (Array.isArray(db[collection]) ? (db[collection] as unknown as { id: string }[]) : []);
  if (rowsOf(mine).some((r) => r.id === id)) return null;
  const row = rowsOf(whole).find((r) => r.id === id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const ownerId = OWNER_FIELDS.map((f) => row[f]).find((v): v is string => typeof v === 'string');
  return {
    ownerName: ownerId ? whole.stakeholders.find((s) => s.id === ownerId)?.name : undefined,
    readerScope: readerScopeOf(mine, whole),
  };
}

export function useOutsideScope(collection: keyof SeedDB | undefined, id: string | undefined): OutsideScope | null {
  const mine = useLiveDB();
  const whole = useWholeLiveDB();
  return collection ? outsideScopeOf(collection, id, mine, whole) : null;
}

/** The fix list's sentence for a record outside the reader's scope. */
export function outsideScopeSentence(noun: string, outside: OutsideScope): string {
  const ask = outside.ownerName ? `Ask the owner, ${outside.ownerName}, for access.` : "Ask the record's owner for access.";
  return `This ${noun} is outside your brands and regions (${outside.readerScope}). ${ask}`;
}
