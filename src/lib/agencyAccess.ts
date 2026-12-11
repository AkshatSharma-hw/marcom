/**
 * Report R18 and R63. An agency's people reach the client's work only while the agency is
 * under contract and active, and only on the brands its contract covers. One rule, read by
 * the agency scope (every page an Agency User opens), the app shell, and Roles & access
 * when a grant or a new agency user is requested.
 *
 * Pure and free of data imports: the agency records are the live `agencies.records` rows,
 * passed in, so src/lib/agencyScope.ts can read it without an import cycle.
 */

/** The fields of an agency record the rule reads (src/data/enterprise/agencies.ts `AgencyRecord`). */
export interface AgencyAccessRecord {
  id: string;
  name: string;
  status: string;
  contractReference: string;
  /** ISO date, empty when none is set. */
  exitDate: string;
  scope: readonly { brandId: string }[];
}

/** The collection the agency records live in. */
export const AGENCY_RECORDS_COLLECTION = 'agencies.records';

/**
 * Why the agency's people have no access now, or null while they do: an Inactive agency,
 * one with no signed contract, or one past its exit date.
 */
export function agencyAccessEnded(record: AgencyAccessRecord | undefined, today: string): string | null {
  if (!record) return null;
  if (record.status === 'Inactive') return `${record.name} is inactive, so its people have no access to the client's work.`;
  if (record.contractReference.trim() === '') return `${record.name} has no signed contract, so its people have no access yet.`;
  if (record.exitDate && record.exitDate < today) return `${record.name} exited on ${record.exitDate}, so its people have no access.`;
  return null;
}

/** The brands the agency's contract covers. */
export const contractBrandIds = (record: Pick<AgencyAccessRecord, 'scope'>): string[] => record.scope.map((line) => line.brandId);

/**
 * Why a grant for one of the agency's people is refused, or null. Only a brand grant inside
 * the contract, while the agency's access stands: a business unit, region or enterprise
 * grant reaches brands the contract does not name.
 */
export function agencyGrantRefusal(input: {
  record: AgencyAccessRecord | undefined;
  level: string;
  scopeId: string;
  brandName: (id: string) => string;
  today: string;
}): string | null {
  const { record, level, scopeId, brandName, today } = input;
  if (!record) return 'This person is not linked to an agency on the roster, so no grant can be made.';
  const ended = agencyAccessEnded(record, today);
  if (ended) return ended;
  if (level !== 'Brand') return `An agency is granted brands its contract names, never a whole ${level.toLowerCase()}.`;
  const covered = contractBrandIds(record);
  if (!covered.includes(scopeId)) {
    return `${brandName(scopeId)} is outside ${record.name}'s contract (${covered.map(brandName).join(', ') || 'no brand'}). Procurement amends the contract first.`;
  }
  return null;
}
