/**
 * M8.1 Marketing Analytics, Attribution and MMM. Every rule lives in
 * `src/data/enterprise/attribution.ts`; this page holds the URL state and hands each tab
 * its reads. Channel totals come from `attributionTotals`, the same as the channel view.
 */

import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";

import { ForecastTab } from "@/components/attribution/ForecastTab";
import { JourneysTab } from "@/components/attribution/JourneysTab";
import { MmmResultsTab } from "@/components/attribution/MmmResultsTab";
import { MmmRunTab } from "@/components/attribution/MmmRunTab";
import { ModelsTab } from "@/components/attribution/ModelsTab";
import { PublishTab } from "@/components/attribution/PublishTab";
import { ALL_BRANDS, useAttributionEnv } from "@/components/attribution/useAttributionEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { PickList, SimulatedChip } from "@/components/programs/shared";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ATTRIBUTION_ROLE_NOTE, CURRENT_PLAN, attributionFigure, attributionTiles, currentRun, figureConfidence, missingSpendWeeks, modelLabel,
  startingModel,
} from "@/data/enterprise/attribution";
import { CURRENT_MIX_PERIOD, MIX_PERIODS } from "@/data/enterprise/channels";
import { rollupLabelOf } from "@/data/enterprise/scopeLabel";
import type { SeedDB } from "@/data/types";

const TABS = ["models", "journeys", "run", "results", "forecast", "publish"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function AttributionContent() {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "models";
  const rawPeriod = params.get("period");
  const periodId = MIX_PERIODS.find((p) => p.id === rawPeriod)?.id ?? CURRENT_MIX_PERIOD.id;
  const env = useAttributionEnv(params.get("brand"), periodId);

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  /* A ready set first, so the page opens on results rather than on a blocked import. */
  const rawSet = params.get("set");
  const firstReady = env.visibleSets.find((s) => missingSpendWeeks(s).length === 0) ?? env.visibleSets[0];
  const set = env.visibleSets.find((s) => s.id === rawSet) ?? firstReady;
  const setId = set?.id ?? "";
  const blockedSets = env.visibleSets.filter((s) => missingSpendWeeks(s).length > 0).length;

  const { comparison, rollup, lens, defaultModelKey } = env;
  const headlineKey = defaultModelKey ?? startingModel(env.selectedModel ?? "mixed");
  const value = env.isRollup ? rollup.value : rollup.rows[0]?.value ?? 0;
  /* ATTR-001. The roll-up is summed in the company's reporting currency, as its brand rows read. */
  const currency = env.isRollup ? rollup.currency : env.currencyOf(env.brandId);
  const credited = env.isRollup ? rollup.defaultCredited : comparison.totals[headlineKey];
  const run = set ? currentRun(env.runs.records, set.id) : undefined;
  const headlineBrand = env.isRollup ? set?.brandId ?? env.selectedBrandIds[0] ?? "" : env.brandId;
  const confidence = figureConfidence(
    attributionFigure({
      brandId: headlineBrand,
      model: headlineBrand ? env.modelOf(headlineBrand) : "mixed",
      currency,
      periodId,
      modelKey: headlineKey,
      value,
      dictionary: env.dictionary,
    }),
    env.tests,
  );
  const forecastResult = set ? env.forecastFor(set, CURRENT_PLAN, run) : null;
  const tiles = useMemo(
    () => attributionTiles({
      lens,
      credited,
      modelName: env.isRollup ? "each brand's default" : modelLabel(headlineKey),
      value,
      currency,
      periodId,
      run,
      setName: set?.name ?? "",
      forecastResult,
      confidence,
    }),
    [lens, credited, env.isRollup, headlineKey, value, currency, periodId, run, set?.name, forecastResult, confidence],
  );

  /* XC-003: a roll-up over some brands names them; only the whole company is "enterprise". */
  const rollupName =
    rollupLabelOf({ brands: env.brandOptions.map((id) => ({ id, name: env.brandName(id) })) as SeedDB["brands"] }) ??
    "All brands, enterprise roll-up";
  const brandChoices = [
    ...(env.brandOptions.length > 1 ? [{ value: ALL_BRANDS, label: rollupName }] : []),
    ...env.brandOptions.map((id) => ({ value: id, label: env.brandName(id) })),
  ];

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Attribution & MMM"
        description={`Scope: ${env.scopeLabel}. Showing ${env.isRollup ? (rollupName.startsWith("Your brands") ? rollupName.replace("Your brands: ", "your brands, ") : "the enterprise roll-up") : env.brandName(env.brandId)}.`}
        actions={<SimulatedChip>Seeded and simulated data</SimulatedChip>}
      />
      <ExternalSourcesStrip module="M8.1" />

      <div className="grid gap-3 md:grid-cols-3">
        <PickList
          id="attribution-brand"
          label="Brand"
          value={env.brandId}
          onChange={(id) => { update("brand", id); }}
          options={brandChoices}
          hint={env.selectedModel ? `${lens.title}. ${env.selectedModel === "mixed" ? "Mixed" : env.selectedModel} brand.` : "Each brand adds up to the enterprise."}
        />
        <PickList
          id="attribution-period"
          label="Period"
          value={periodId}
          onChange={(id) => update("period", id)}
          options={MIX_PERIODS.map((p) => ({ value: p.id, label: p.label }))}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="attribution-tiles">
        {tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={(next) => update("tab", next)}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="models">Attribution models</TabsTrigger>
          <TabsTrigger value="journeys">Journeys</TabsTrigger>
          <TabsTrigger value="run">MMM run{blockedSets > 0 ? ` (${blockedSets} blocked)` : ""}</TabsTrigger>
          <TabsTrigger value="results">MMM results</TabsTrigger>
          <TabsTrigger value="forecast">Forecast</TabsTrigger>
          <TabsTrigger value="publish">Publish</TabsTrigger>
        </TabsList>
        <TabsContent value="models"><ModelsTab env={env} onCurrentPeriod={() => update("period", CURRENT_MIX_PERIOD.id)} /></TabsContent>
        <TabsContent value="journeys"><JourneysTab env={env} onCurrentPeriod={() => update("period", CURRENT_MIX_PERIOD.id)} /></TabsContent>
        <TabsContent value="run">
          <MmmRunTab env={env} setId={setId} onSet={(id) => update("set", id)} onOpenResults={() => update("tab", "results")} onOpenModels={() => update("tab", "models")} />
        </TabsContent>
        <TabsContent value="results"><MmmResultsTab env={env} setId={setId} onSet={(id) => update("set", id)} onOpenRun={() => update("tab", "run")} /></TabsContent>
        <TabsContent value="forecast">
          <ForecastTab env={env} setId={setId} scenarioId={params.get("scenario") ?? ""} onSet={(id) => update("set", id)} onScenario={(id) => update("scenario", id)} onOpenRun={() => update("tab", "run")} />
        </TabsContent>
        <TabsContent value="publish"><PublishTab env={env} /></TabsContent>
      </Tabs>

      {(env.regionId || env.scope.businessUnitId) && (
        <p className="text-xs text-muted-foreground">MMM inputs are held per brand or product, so business unit and region narrow campaigns and journeys, not the model.</p>
      )}
      <p className="text-xs text-muted-foreground">{ATTRIBUTION_ROLE_NOTE}</p>
    </div>
  );
}

export default function AttributionPage() {
  return (
    <ErrorBoundary>
      <AttributionContent />
    </ErrorBoundary>
  );
}
