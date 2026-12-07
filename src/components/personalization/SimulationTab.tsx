/**
 * FR-9.1.01. Which variant each real sample profile would receive. Consent is read
 * first, and contact details go through `contactView`, so a search, a sort and the
 * CSV can only reach what this role may see.
 */

import { useMemo, useState } from "react";
import { Users } from "lucide-react";

import { FilteredEmpty } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { RestrictedValue, Panel } from "@/components/customers/shared";
import { SimulatedLabel } from "@/components/guardrails/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { PickList } from "@/components/programs/shared";
import { businessModelOf } from "@/data/enterprise";
import { contactView, type ContactView } from "@/data/enterprise/automation";
import type { Individual } from "@/data/enterprise/customerData";
import {
  byPriority, liveRulesOf, nextBestActions, offerLabel, personasForBrand, previewContext, samplePeople, simulate,
  type DecisionOutcome, type NextBestAction, type ProfileDecision,
} from "@/data/enterprise/personalization";
import { plural } from "@/lib/format";
import { OUTCOME_TONE } from "./tones";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

const LIVE = "live";
const OUTCOMES = Object.keys(OUTCOME_TONE) as DecisionOutcome[];
type OutcomeFilter = "all" | DecisionOutcome;

interface ProfileRow extends ProfileDecision {
  id: string;
  person: Individual;
  contact: ContactView;
  persona: string;
}

export function SimulationTab({ env }: { env: PersonalizationEnv }) {
  const [pickedBrand, setPickedBrand] = useState("");
  const [pickedSet, setPickedSet] = useState(LIVE);
  const [outcome, setOutcome] = useState<OutcomeFilter>("all");
  const brandId = env.brandIds.includes(pickedBrand) ? pickedBrand : (env.brandIds[0] ?? "");

  const brandRules = useMemo(() => env.scopedRules.filter((r) => r.brandId === brandId), [env.scopedRules, brandId]);
  const drafts = byPriority(brandRules.filter((r) => r.status === "Draft"));
  const live = useMemo(() => liveRulesOf(brandId, brandRules), [brandId, brandRules]);
  const setId = drafts.some((r) => r.id === pickedSet) ? pickedSet : live.length > 0 ? LIVE : (drafts[0]?.id ?? LIVE);
  const preview = drafts.find((r) => r.id === setId);

  const ctx = useMemo(() => (preview ? previewContext(preview, env.ctx) : env.ctx), [preview, env.ctx]);
  const ruleSet = useMemo(() => (preview ? ctx.rules.filter((r) => r.id === preview.id) : live), [preview, ctx, live]);
  const decisions = useMemo(
    () => simulate(brandId, ruleSet, ctx, env.sample, env.regionId),
    [brandId, ruleSet, ctx, env.sample, env.regionId],
  );

  const rows = useMemo<ProfileRow[]>(() => {
    const people = samplePeople(brandId, env.sample, env.regionId);
    return decisions.flatMap((decision) => {
      const person = people.find((p) => p.id === decision.personId);
      if (!person) return [];
      const held = env.sample.relationships.find((r) => r.individualId === person.id && r.brandId === brandId && r.personaId);
      return [{
        ...decision,
        id: person.id,
        person,
        contact: contactView(person, env.role),
        persona: held?.personaId ? env.personaName(held.personaId) : "None",
      }];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the name lookup reads the same stable seed
  }, [decisions, brandId, env.sample, env.regionId, env.role]);

  const personaIds = useMemo(
    () => personasForBrand(brandId, businessModelOf(brandId, env.edb), env.personaProfiles.records),
    [brandId, env.edb, env.personaProfiles.records],
  );
  const actions = useMemo(
    () => nextBestActions(brandId, decisions, env.sample.relationships, personaIds, ruleSet, ctx),
    [brandId, decisions, env.sample.relationships, personaIds, ruleSet, ctx],
  );

  if (env.brandIds.length === 0) {
    return <EmptyState icon={Users} title="No brand in this scope. Change the scope to simulate a decision." />;
  }

  const variantOf = (id: string) => ctx.variants.find((v) => v.id === id);
  const count = (outcome: DecisionOutcome) => decisions.filter((d) => d.outcome === outcome).length;
  const offersOf = (ruleId: string) =>
    (ctx.rules.find((r) => r.id === ruleId)?.offerIds ?? [])
      .map((id) => offerLabel(id, env.edb.offers, env.entries.records))
      .join(", ");

  const columns: Column<ProfileRow>[] = [
    { key: "person", label: "Person", cell: (r) => r.person.name, sort: (r) => r.person.name, csv: (r) => r.person.name },
    {
      key: "email", label: "Email",
      cell: (r) => <RestrictedValue text={r.contact.email} locked={r.contact.masked} />,
      csv: (r) => r.contact.email,
    },
    {
      key: "phone", label: "Phone",
      cell: (r) => <RestrictedValue text={r.contact.phone} locked={r.contact.masked} />,
      csv: (r) => r.contact.phone,
    },
    { key: "region", label: "Region", cell: (r) => env.regionName(r.person.regionId), sort: (r) => env.regionName(r.person.regionId), csv: (r) => env.regionName(r.person.regionId) },
    { key: "persona", label: "Persona", cell: (r) => r.persona, sort: (r) => r.persona, csv: (r) => r.persona },
    { key: "stage", label: "Stage", cell: (r) => r.person.lifecycleStage, sort: (r) => r.person.lifecycleStage, csv: (r) => r.person.lifecycleStage },
    {
      key: "consent", label: "Consent",
      cell: (r) => (r.eligible ? "Eligible" : <StatusBadge status="Blocked">No valid consent</StatusBadge>),
      sort: (r) => String(r.eligible), csv: (r) => (r.eligible ? "Eligible" : "No valid consent"),
    },
    {
      key: "variant", label: "Variant",
      cell: (r) => (r.variantId ? variantOf(r.variantId)?.name : <span className="text-destructive">None</span>),
      sort: (r) => variantOf(r.variantId)?.name ?? "", csv: (r) => variantOf(r.variantId)?.name ?? "None",
    },
    {
      key: "outcome", label: "Outcome",
      cell: (r) => <StatusBadge status={OUTCOME_TONE[r.outcome]}>{r.outcome}</StatusBadge>,
      sort: (r) => r.outcome, csv: (r) => r.outcome,
    },
    { key: "why", label: "Why", cell: (r) => <span className="text-xs">{r.reason}</span>, csv: (r) => r.reason },
  ];

  const actionColumns: Column<NextBestAction>[] = [
    { key: "persona", label: "Persona", cell: (a) => env.personaName(a.id), sort: (a) => env.personaName(a.id), csv: (a) => env.personaName(a.id) },
    { key: "people", label: "People", right: true, cell: (a) => a.people, sort: (a) => a.people, csv: (a) => a.people },
    { key: "eligible", label: "Eligible", right: true, cell: (a) => a.eligible, sort: (a) => a.eligible, csv: (a) => a.eligible },
    {
      key: "action", label: "Next best action",
      cell: (a) => variantOf(a.variantId)?.name ?? "Fallback only",
      csv: (a) => variantOf(a.variantId)?.name ?? "Fallback only",
    },
    {
      key: "surface", label: "Surface",
      cell: (a) => ctx.rules.find((r) => r.id === a.ruleId)?.surface ?? "None",
      csv: (a) => ctx.rules.find((r) => r.id === a.ruleId)?.surface ?? "None",
    },
    { key: "offers", label: "Offers", cell: (a) => offersOf(a.ruleId) || "None", csv: (a) => offersOf(a.ruleId) },
    { key: "fallback", label: "On fallback", right: true, cell: (a) => a.fallback, sort: (a) => a.fallback, csv: (a) => a.fallback },
    { key: "basis", label: "Read from", cell: (a) => a.basis, sort: (a) => a.basis, csv: (a) => a.basis },
  ];

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:w-2/3">
        <PickList
          label="Brand"
          value={brandId}
          hint="Decision rules are per brand."
          options={env.brandIds.map((id) => ({ value: id, label: env.brandName(id) }))}
          onChange={(id) => { setPickedBrand(id); setPickedSet(LIVE); }}
        />
        <PickList
          label="Rules to run"
          value={setId}
          hint={preview ? "Preview: as if this rule, its variants and their content were live. Guardrails still apply." : "Published rules, in priority order."}
          options={[
            ...(live.length > 0 ? [{ value: LIVE, label: `Published rules (${live.length})` }] : []),
            ...drafts.map((r) => ({ value: r.id, label: `Preview draft: ${r.name}` })),
          ]}
          onChange={setPickedSet}
        />
      </div>

      <p className="flex flex-wrap items-center gap-2 text-sm" data-testid="simulation-summary">
        <span>
          {plural(decisions.length, "sample profile")}: {count("Personalised")} personalised, {count("Fallback")} on fallback, {count("Nothing to serve")} with nothing to serve.
        </span>
        <SimulatedLabel>Simulated decision on seeded people</SimulatedLabel>
      </p>

      {rows.length > 0 && (
        <StatusFilterCards<OutcomeFilter>
          label="Filter sample profiles by outcome"
          value={outcome}
          onChange={setOutcome}
          options={[
            { value: "all", label: "All sample profiles", count: rows.length },
            ...OUTCOMES.map((value) => ({
              value,
              label: value,
              count: rows.filter((r) => r.outcome === value).length,
              // The card takes the colour of the outcome pill in the grid.
              tone: filterTone(OUTCOME_TONE[value]),
            })),
          ]}
        />
      )}
      <DataList
        id="personalization-simulation"
        rows={outcome === "all" ? rows : rows.filter((r) => r.outcome === outcome)}
        outside={{ total: rows.length, active: outcome !== "all", onClear: () => setOutcome("all") }}
        columns={columns}
        text={(r) => `${r.contact.searchText} ${r.persona} ${variantOf(r.variantId)?.name ?? ""}`}
        statusOf={(r) => r.outcome}
        statusLabel="outcomes"
        defaultHidden={["stage", "region"]}
        empty={
          rows.length > 0 ? (
            <FilteredEmpty onClear={() => setOutcome("all")}>No sample profile has that outcome under these rules.</FilteredEmpty>
          ) : (
            <EmptyState icon={Users} title="This brand has no sample people in this scope." />
          )
        }
      />

      <Panel title="Next best action by persona" note="What most of each persona would receive. Seeded personas sit on account contacts, so a persona with no sample person reads from the rule that would decide.">
        <DataList
          id="personalization-next-best"
          rows={actions}
          columns={actionColumns}
          text={(a) => env.personaName(a.id)}
          empty={<p className="text-sm text-muted-foreground">No persona applies to this brand yet.</p>}
        />
      </Panel>
    </div>
  );
}
