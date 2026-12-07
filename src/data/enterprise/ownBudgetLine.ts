/**
 * PLAN-007. A budget line a field role owns and charges its own requests to: the Local
 * Promotions Coordinator's "India local promotions FY2026". Its owner reads it with
 * amounts ("€64,200 approved / €12,000 committed / €52,200 remaining") while every other
 * plan line stays masked for that role. Pure apart from the seed, which reads the pack.
 */

import { OWN_BUDGET_LINES as CPG_OWN_BUDGET_LINES } from '@/data/seed/packs/cpg/plan';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { routablePeople } from './access';
import type { PlanRequest } from './planning';

export const OWN_LINE_COLLECTION = 'planning.ownLines';

export const OWN_LINE_BASIS =
  'Proposed: the data set holds no local promotions budget, so this line starts from a round figure until Finance sets its own.';

export interface OwnBudgetLine {
  id: string;
  name: string;
  ownerRole: string;
  ownerStakeholderId: string;
  regionId: string;
  fiscalYear: string;
  /** Held in USD. */
  amount: number;
  basis: string;
}

type SeedLine = Omit<OwnBudgetLine, 'ownerStakeholderId' | 'basis'>;

const SEED: Partial<Record<DemoPackId, readonly SeedLine[]>> = { cpg: CPG_OWN_BUDGET_LINES };

/** The pack's own lines, each held by the first person in its owner role. Empty for a pack with none. */
export function ownLineSeed(pack: DemoPackId = activeDemoPackId()): OwnBudgetLine[] {
  const people = routablePeople(pack);
  return (SEED[pack] ?? []).flatMap((line) => {
    const owner = people.find((p) => p.role === line.ownerRole);
    return owner ? [{ ...line, ownerStakeholderId: owner.id, basis: OWN_LINE_BASIS }] : [];
  });
}

/** The line a requester's request is charged to: theirs, for the request's region (any, when it has none). */
export function chargeLineFor(
  requesterId: string,
  regionId: string | undefined,
  lines: readonly Pick<OwnBudgetLine, 'id' | 'ownerStakeholderId' | 'regionId'>[],
): string | undefined {
  return lines.find((l) => l.ownerStakeholderId === requesterId && (!regionId || l.regionId === regionId))?.id;
}

export interface OwnLineStanding {
  line: OwnBudgetLine;
  /** Submitted or approved requests charged to the line. */
  charged: PlanRequest[];
  committed: number;
  remaining: number;
}

/** The lines a reader owns, with what their requests have committed against each. */
export function ownLinesOf(
  readerId: string,
  lines: readonly OwnBudgetLine[],
  requests: readonly PlanRequest[],
): OwnLineStanding[] {
  return lines
    .filter((l) => l.ownerStakeholderId === readerId)
    .map((line) => {
      const charged = requests.filter((r) => r.chargeLineId === line.id && (r.status === 'Submitted' || r.status === 'Approved'));
      const committed = charged.reduce((sum, r) => sum + r.requestedBudget, 0);
      return { line, charged, committed, remaining: line.amount - committed };
    });
}
