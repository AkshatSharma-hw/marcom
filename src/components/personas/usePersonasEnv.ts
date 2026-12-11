/** The module's shared reads and rights, built once and handed to each tab. */

import { useMemo } from "react";
import { toast } from "sonner";

import { getAccountsSeed } from "@/data/enterprise/accounts";
import {
  brandBusinessUnits, brandInScope, getAutomationSeed, leadInScope, type AutomationScope,
} from "@/data/enterprise/automation";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type PersonaProfile } from "@/data/enterprise/brandMarket";
import {
  PERSONA_COLLECTIONS, canApproveScoring, canEditEvents, canEditScoring, canSimulateWeek, driftActionBlockers,
  driftCases, driftDecision, eventLabel, getPersonasSeed, personaTiles, personaViews, publishedPosition,
  type BehaviourContext, type DriftAction, type DriftCase, type DriftDecision, type EventDefinition,
  type PersonaEventSeries, type ScoringApproval, type ScoringInputs, type ScoringRuleSet, type TypedBehaviour,
} from "@/data/enterprise/personas";
import { scopeText } from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function usePersonasEnv() {
  const seed = getPersonasSeed();
  const market = getBrandMarketSeed();
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<AutomationScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const profiles = useHeldCollection<PersonaProfile>(BRAND_COLLECTIONS.personas, market.personas);
  const events = useHeldCollection<EventDefinition>(PERSONA_COLLECTIONS.events, seed.events);
  const series = useHeldCollection<PersonaEventSeries>(PERSONA_COLLECTIONS.series, seed.series);
  const typed = useHeldCollection<TypedBehaviour>(PERSONA_COLLECTIONS.typed, seed.typed);
  const decisions = useHeldCollection<DriftDecision>(PERSONA_COLLECTIONS.decisions, seed.decisions);
  const ruleSets = useHeldCollection<ScoringRuleSet>(PERSONA_COLLECTIONS.ruleSets, seed.ruleSets);
  const approvals = useHeldCollection<ScoringApproval>(PERSONA_COLLECTIONS.approvals, seed.approvals);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? "";
  const units = useMemo(() => brandBusinessUnits(db.campaigns, getAccountsSeed().accounts), [db.campaigns]);

  const ctx: BehaviourContext = {
    events: events.records,
    series: series.records,
    typed: typed.records,
    plan: seed.trackingPlan,
  };
  const cases = driftCases({ events: events.records, series: series.records, decisions: decisions.records });
  const views = personaViews(profiles.records, db.customerPersonas, scope, units, ctx, cases);

  const inScope = (kase: Pick<DriftCase, "personaId" | "brandId">): boolean =>
    views.some((v) => v.id === kase.personaId && v.brands.some((b) => b.brandId === kase.brandId));
  const scopedCases = cases.filter(inScope);
  const scopedLeads = getAutomationSeed().leads.filter((lead) => leadInScope(lead, scope));
  const scoring: ScoringInputs = { leads: scopedLeads, facts: seed.leadFacts, profiles: profiles.records };
  const position = publishedPosition(ruleSets.records, scoring);

  const personaName = (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id;
  const brandName = (id: string) => (id ? (brandLabel(db.brands, id)) : "All brands");
  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? "Not assigned";
  const profileOf = (id: string) => profiles.records.find((p) => p.id === id);

  /** The owner's answer. Blocked here as well as on the button. */
  const answerAlert = (kase: DriftCase, action: DriftAction) => {
    const profile = profileOf(kase.personaId);
    if (!profile || driftActionBlockers(kase, profile, actorId).length > 0) return;
    decisions.createIn(driftDecision(kase, action, actorId), "DRD-");
    toast.success(action === "Acknowledged" ? "Alert acknowledged" : "Review opened", {
      description:
        action === "Acknowledged"
          ? "It will not fire again until the metric comes back and crosses the threshold again."
          : `${personaName(kase.personaId)} on ${brandName(kase.brandId)} is under review.`,
    });
  };

  return {
    seed, db, role, scope, me, actorId, units, ctx, cases, views,
    profiles, events, series, typed, decisions, ruleSets, approvals,
    scopeLabel: scopeText(scope, db),
    scopedCases,
    scopedEvents: events.records.filter((e) => views.some((v) => v.id === e.personaId)),
    scopedRuleSets: ruleSets.records.filter((r) => !r.brandId || brandInScope(r.brandId, scope, units)),
    scoring,
    position,
    tiles: personaTiles({
      personas: views.map((v) => v.persona),
      alerts: scopedCases.filter((c) => c.state === "Open").length,
      position,
    }),
    canEditEvents: canEditEvents(role),
    canEditScoring: canEditScoring(role),
    canApproveScoring: canApproveScoring(role),
    canSimulate: canSimulateWeek(role),
    personaName, brandName, personName, profileOf,
    metricLabel: (name: string) => eventLabel(name, seed.trackingPlan),
    answerAlert,
  };
}

export type PersonasEnv = ReturnType<typeof usePersonasEnv>;

/** What a tab asks the page to do, so the URL stays in one place. */
export interface PersonasActions {
  openTab: (tab: string) => void;
  openTimeline: (personaId: string, brandId: string) => void;
}
