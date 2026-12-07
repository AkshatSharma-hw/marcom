/**
 * WF-001 step 4 (PLAN-012, CAMP-003). New campaign from a funded plan line, and the "Plan
 * line" and "Goal" pickers for a campaign made by hand. The campaign carries the line's
 * brand, market, goal, focus area, personas, KPI and a brief, with the budget fixed at the
 * funded amount; the line links to the campaign, and the owner is told. The rules are in
 * src/data/enterprise/planning.ts; this hook reads the stores and writes what they return.
 */

import { getEnterpriseDB } from "@/data/enterprise";
import { routablePeople } from "@/data/enterprise/access";
import { BRIEF_COLLECTIONS, campaignStarterBrief, getCreativeSeed, type CreativeBrief } from "@/data/enterprise/creative";
import { EXECUTION_COLLECTIONS, getExecutionSeed, type ExecutionRecord } from "@/data/enterprise/execution";
import { PACK_PROFILES } from "@/data/enterprise/packProfiles";
import {
  annualPlan, campaignFromLineBlock, campaignSeedFromLine, focusAreasForBrands, getPlanningSeed, planLineCampaignNotice,
  type LineCampaignSeed, type PlanLine, type PlanRequest,
} from "@/data/enterprise/planning";
import { linkableGoals } from "@/data/enterprise/strategy";
import type { FocusArea, Goal } from "@/data/enterprise/types";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useHeldCollection, useWholeLiveDB } from "@/data/useLiveDB";
import { activeDemoPackId } from "@/lib/demoPack";
import { fmtCurrency } from "@/lib/format";
import { useCollection } from "@/store/DataStore";

export interface LineChoice {
  line: PlanLine;
  request?: PlanRequest;
  seed: LineCampaignSeed;
}

export function usePlanLineCampaign() {
  const edb = getEnterpriseDB();
  const planning = getPlanningSeed();
  const whole = useWholeLiveDB();
  const lines = useHeldCollection<PlanLine>("planning.planLines", planning.planLines);
  const requests = useHeldCollection<PlanRequest>("intakeRequests", edb.intakeRequests);
  const goals = useHeldCollection<Goal>("strategy.goals", edb.goals).records;
  const focusAreas = useHeldCollection<FocusArea>("strategy.focusAreas", edb.focusAreas).records;
  const records = useHeldCollection<ExecutionRecord>(EXECUTION_COLLECTIONS.records, getExecutionSeed().records);
  /* CRE-014: the one brief store, so Briefs & testing lists the campaign's brief. */
  const briefs = useHeldCollection<CreativeBrief>(BRIEF_COLLECTIONS.briefs, getCreativeSeed().briefs);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const people = routablePeople();

  const plan = annualPlan(lines.records, requests.records);
  /** Funded lines with no campaign yet: what "Plan line" offers. */
  const funded = plan.filter((l) => campaignFromLineBlock(l) === null);

  /** What a campaign standing on this line and request carries; a promoted idea reads it too. */
  const seedOf = (line: Parameters<typeof campaignSeedFromLine>[0], request: PlanRequest | undefined): LineCampaignSeed =>
    campaignSeedFromLine(line, request, {
      focusAreas,
      goals,
      strategies: whole.strategies,
      kpis: whole.kpis,
      people,
      requestPersonas: planning.requestPersonas,
      seedMeasures: PACK_PROFILES[activeDemoPackId()].kpiDictionary?.seedMeasures,
    });

  const choiceOf = (lineId: string): LineChoice | null => {
    const line = plan.find((l) => l.id === lineId);
    if (!line) return null;
    const request = requests.records.find((r) => r.id === line.requestId);
    return { line, request, seed: seedOf(line, request) };
  };

  /** CAMP-003: the goals a campaign on this brand may serve, its own brand's first-class ones. */
  const goalsFor = (brandId: string): Goal[] => {
    const own = new Set(focusAreasForBrands(focusAreas, [brandId]).filter((f) => f.planBrandId === brandId).map((f) => f.id));
    return linkableGoals(goals).filter((g) => own.has(g.focusAreaId));
  };
  const goalTitle = (id: string) => goals.find((g) => g.id === id)?.title ?? id;
  const focusName = (id: string) => focusAreas.find((f) => f.id === id)?.name ?? id;
  const personName = (id: string) => people.find((p) => p.id === id)?.name ?? id;

  /**
   * After the campaign is written: the execution record carries its goal, focus area and
   * personas; a funded line links to it and gets a brief; the owner is told.
   */
  const afterCreate = (input: {
    campaignId: string;
    campaignName: string;
    ownerId: string;
    creatorId: string;
    creatorName: string;
    choice: LineChoice | null;
    /** A hand-made campaign's goal, from the Goal picker. */
    goalId?: string;
  }) => {
    const { campaignId, campaignName, ownerId, creatorId, creatorName, choice } = input;
    const goalId = choice?.seed.goalId || input.goalId || "";
    const focusAreaId = choice?.seed.focusAreaId || goals.find((g) => g.id === goalId)?.focusAreaId || "";
    if (goalId || focusAreaId) {
      const record: ExecutionRecord = {
        id: campaignId, focusAreaId, goalId, personaIds: choice?.seed.personaIds ?? [], partnerBrandIds: [], milestones: [],
      };
      if (records.records.some((r) => r.id === campaignId)) records.updateIn(campaignId, record);
      else records.createIn(record);
    }
    if (!choice) return;
    lines.updateIn(choice.line.id, { campaignId });
    briefs.createIn(
      campaignStarterBrief(
        { id: campaignId, brandId: choice.line.brandId, businessUnitId: choice.line.businessUnitId ?? "", regionIds: choice.line.regionIds },
        {
          title: `${campaignName} — campaign brief`,
          objective: `${goalTitle(goalId)} (${focusName(focusAreaId)}). Funded from plan line ${choice.line.name} at ${fmtCurrency(choice.seed.budget)}.`,
        },
        ownerId,
      ),
      "BRF-",
    );
    const notice = planLineCampaignNotice({
      campaignId, campaignName, lineName: choice.line.name, creatorId, creatorName, ownerId, budget: choice.seed.budget,
    });
    if (notice && !notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
  };

  return { funded, choiceOf, seedOf, goals, focusAreas, goalsFor, goalTitle, focusName, personName, afterCreate };
}

export type PlanLineCampaign = ReturnType<typeof usePlanLineCampaign>;
