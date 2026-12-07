/**
 * What a company sets on top of the generic strategy builders in strategy.ts:
 *  - STRAT-004: who owns each business unit's target, and who may own a target or goal
 *    (the org chart's marketing roles, not everyone in the company);
 *  - STRAT-006: goal titles without the source notes and ids the data set writes into them;
 *  - STRAT-007: the planning scenarios the company already holds, on the Scenarios tab.
 * A company with no entry keeps the generic behaviour.
 */

import { strategyDepartment as cpgStrategy } from '@/data/companies/cpg/strategy';
import type { CompanyTable } from '@/data/companies/types';
import { OVERLAY_SLOTS, orgPersonIdAt, type OverlayKey } from '@/data/seed/overlaySlots';
import type { AppRole, SeedDB, Stakeholder } from '@/data/types';
import { demoYearDate } from '@/lib/demoClock';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { NEW_ORG_ROLES, type NewOrgRole } from '@/lib/orgRoles';
import type { CascadeNode, CascadeScenario, FocusArea, Goal } from './types';

const orgId = (role: NewOrgRole): string => orgPersonIdAt(NEW_ORG_ROLES.indexOf(role));
const slotId = (key: OverlayKey): string => OVERLAY_SLOTS.find((slot) => slot.key === key)?.id ?? '';

interface StrategyPackProfile {
  /** Business unit id to the person who owns its target. */
  unitOwners: Readonly<Record<string, string>>;
  /** The people a target or goal may be given to, in the order the select lists them. */
  ownerIds: readonly string[];
  /** Move bracketed notes and ids out of goal titles into `source`. */
  goalSources: boolean;
  scenarios: () => CascadeScenario[];
  /** STRAT-004. Company goals that stand under no strategy, each with its own focus area. */
  companyGoals?: readonly CompanyGoal[];
}

/** STRAT-004. A goal the company sets outside its strategies, on a focus area of its own. */
interface CompanyGoal {
  focusArea: { name: string; description: string };
  title: string;
  ownerId: string;
  /** The dictionary measure. */
  kpiId: string;
  /** The seed KPI whose target the goal takes, when the measure has one. */
  seedKpiId: string;
  /** Oldest first; the last point is the current value. */
  trend: number[];
  endDate: string;
  commentary: string;
}

/** STRAT-007. Which markets each Meridian scenario moves: SC-02 is the rupee, SC-03 UK grocery. */
const CPG_SCENARIO_MARKETS: Readonly<Record<string, readonly string[] | 'all'>> = {
  'SC-01': 'all',
  'SC-02': ['IN'],
  'SC-03': ['GB'],
};

function tableOf(id: string): CompanyTable | undefined {
  return cpgStrategy.tables.find((t) => t.id === id);
}

function cpgScenarios(): CascadeScenario[] {
  const table = tableOf('strategy-scenarios');
  const initiatives = tableOf('strategy-initiatives')?.rows ?? [];
  if (!table) return [];
  const driverColumns = table.columns.filter((c) => c.numeric);
  return table.rows.map((row) => {
    const markets = CPG_SCENARIO_MARKETS[String(row.scenarioId)] ?? 'all';
    return {
      id: String(row.scenarioId),
      name: String(row.name),
      overrides: [],
      createdBy: 'Strategy data set',
      shared: true,
      drivers: driverColumns.map((c) => ({
        label: c.label,
        value: `${Number(row[c.key]).toLocaleString('en-US')}${c.unit === '%' ? '%' : c.unit ? ` ${c.unit}` : ''}`,
      })),
      initiativeIds: initiatives
        .filter((i) => markets === 'all' || markets.includes(String(i.marketCode)))
        .map((i) => String(i.initiativeId)),
    };
  });
}

const PROFILES: Partial<Record<DemoPackId, StrategyPackProfile>> = {
  /* Meridian: the VP of Brand runs Home Care and Beauty & Personal Care, the VP of Retail
     Foods & Refreshment (**Assumption**, STRAT-004). The two one-brand Brand Managers are
     the overlay slots: oneBrand is Beauty & Personal Care, otherBrand Home Care. */
  cpg: {
    unitOwners: {
      'BU-HC': orgId('VP of Brand'),
      'BU-BPC': orgId('VP of Brand'),
      'BU-FR': orgId('VP of Retail'),
    },
    ownerIds: [
      'STK-001',
      orgId('VP of Brand'),
      orgId('VP of Retail'),
      orgId('VP of Digital Marketing'),
      'STK-006',
      slotId('otherBrand'),
      slotId('oneBrand'),
      orgId('Regional Retail Manager'),
    ],
    goalSources: true,
    scenarios: cpgScenarios,
    /* STRAT-004 (decided 1 Dec): the VP of Brand's goal on the brand health index, under a
       brand health focus area. The target is KPI-006's 46.0 (SCORE-006); the readings are the
       brand tracker's quarters, 45.9 in Q2 2026 and 43.0 in Q3 2026 (the scorecard tile). */
    companyGoals: [
      {
        focusArea: { name: 'Brand health', description: 'Lift the brand health index across the portfolio' },
        title: 'Lift the brand health index to 46.0 by Q2 2027',
        ownerId: orgId('VP of Brand'),
        kpiId: 'KPD-015',
        seedKpiId: 'KPI-006',
        trend: [44.6, 45.1, 45.5, 45.9, 44.4, 43.0],
        endDate: demoYearDate(6, 30, 1),
        commentary: 'Behind plan: 43.0 in Q3 2026, down 2.9 points from Q2; the 46.0 target is for Q2 2027.',
      },
    ],
  },
};

/** STRAT-004. The cascade with each business unit owned by the person the company names. */
export function withUnitOwners(nodes: CascadeNode[], pack: DemoPackId = activeDemoPackId()): CascadeNode[] {
  const owners = PROFILES[pack]?.unitOwners;
  if (!owners) return nodes;
  return nodes.map((node) =>
    node.level === 'business-unit' && node.refId && owners[node.refId]
      ? { ...node, ownerStakeholderId: owners[node.refId] }
      : node,
  );
}

/**
 * STRAT-004. Who a target or goal may be given to. The current owner stays listed even
 * when outside the list, so a row still reads its owner; every other choice is the list.
 */
export function targetOwnerOptions(
  stakeholders: readonly Stakeholder[],
  currentOwnerId?: string,
  pack: DemoPackId = activeDemoPackId(),
): Stakeholder[] {
  const ids = PROFILES[pack]?.ownerIds;
  if (!ids) return [...stakeholders];
  const listed = ids.flatMap((id) => stakeholders.find((s) => s.id === id) ?? []);
  const current = stakeholders.find((s) => s.id === currentOwnerId);
  return current && !listed.includes(current) ? [...listed, current] : listed;
}

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  SI: 'Strategic initiative',
  RD: 'R&D project',
  CL: 'Claim',
  LN: 'Production line',
};

function sourceOf(note: string): string {
  const initiative = /^([A-Z]{2}-\d{4}-\d{3}); (.+), (Green|Amber|Red)$/.exec(note);
  if (initiative) {
    const [, id, reading, rag] = initiative;
    return `${SOURCE_LABELS[id.slice(0, 2)]} ${id} · ${reading} (${rag})`;
  }
  const reference = /^([A-Z]{2}(?:-[A-Z0-9]+)+)(?:[,;] (.+))?$/.exec(note);
  if (reference) {
    const [, id, rest] = reference;
    const label = SOURCE_LABELS[id.slice(0, 2)];
    return [label ? `${label} ${id}` : id, rest].filter(Boolean).join(' · ');
  }
  return note;
}

/**
 * STRAT-006. "Hold … 72.0% (SI-2026-001; Aug-Oct 2026 actual 72.1%, Green)" becomes the
 * title "Hold … 72.0%" and the source "Strategic initiative SI-2026-001 · Aug-Oct 2026
 * actual 72.1% (Green)". A title with no bracket is returned as it is.
 */
export function splitGoalSource(text: string): { title: string; source?: string } {
  const notes: string[] = [];
  const title = text
    .replace(/\s*\(([^()]*)\)/g, (_, note: string) => {
      notes.push(sourceOf(note));
      return '';
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
  return notes.length > 0 ? { title, source: notes.join('; ') } : { title };
}

/** STRAT-006. The goals with their source notes moved out of the title, where the company asks it. */
export function withGoalSources(goals: Goal[], pack: DemoPackId = activeDemoPackId()): Goal[] {
  if (!PROFILES[pack]?.goalSources) return goals;
  return goals.map((goal) => ({ ...goal, ...splitGoalSource(goal.title) }));
}

/** STRAT-007. The planning scenarios the company holds, seeded on the Scenarios tab. */
export function seededScenarios(pack: DemoPackId = activeDemoPackId()): CascadeScenario[] {
  return PROFILES[pack]?.scenarios() ?? [];
}

/**
 * STRAT-008. Who models scenarios: the CMO, the VPs and the Brand Managers (**Assumption**).
 * Their scenarios are private and never change the live plan; every other role reads the
 * company's own scenarios only.
 */
const SCENARIO_MODELLER_ROLES: readonly AppRole[] = [
  'CMO',
  'VP of Brand',
  'VP of Retail',
  'VP of Digital Marketing',
  'Brand Manager',
];

export const canModelScenarios = (role: AppRole): boolean => SCENARIO_MODELLER_ROLES.includes(role);

/** STRAT-008. The scenarios a person sees: the company's own, and the private ones they made. */
export function visibleScenarios(scenarios: readonly CascadeScenario[], actor: string): CascadeScenario[] {
  return scenarios.filter((s) => s.shared || s.createdBy === actor);
}

/**
 * STRAT-004. The company's own goals added after the strategy goals, each on a focus area
 * of its own, so the strategy goals and the requests built from them keep their ids.
 */
export function withCompanyGoals(
  db: Pick<SeedDB, 'kpis'>,
  focusAreas: FocusArea[],
  goals: Goal[],
  pack: DemoPackId = activeDemoPackId(),
): { focusAreas: FocusArea[]; goals: Goal[] } {
  const extra = PROFILES[pack]?.companyGoals ?? [];
  const areas = [...focusAreas];
  const all = [...goals];
  for (const g of extra) {
    const focus: FocusArea = { id: `FOC-${String(areas.length + 1).padStart(3, '0')}`, ...g.focusArea };
    areas.push(focus);
    const target = db.kpis.find((k) => k.id === g.seedKpiId)?.target;
    if (target === undefined) continue;
    all.push({
      id: `GOL-${String(all.length + 1).padStart(3, '0')}`,
      title: g.title,
      ownerStakeholderId: g.ownerId,
      kpiId: g.kpiId,
      targetValue: target,
      currentValue: g.trend[g.trend.length - 1],
      startDate: demoYearDate(1, 1),
      endDate: g.endDate,
      focusAreaId: focus.id,
      status: 'Active',
      commentary: g.commentary,
      trend: [...g.trend],
      history: [{ at: demoYearDate(1, 5), decision: 'Created', note: 'Set in the annual plan.', actor: 'CMO' }],
    });
  }
  return { focusAreas: areas, goals: all };
}
