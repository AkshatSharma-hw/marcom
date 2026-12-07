/**
 * FR-9.1.03. The allocation is `banditAllocation`, a pure function of the counts.
 * The demo clock never moves, so a test only advances on the simulate control.
 */

import { useState } from "react";
import { FlaskConical, Plus, StepForward } from "lucide-react";
import {
  CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { toast } from "sonner";

import { Panel } from "@/components/customers/shared";
import { BlockNote, SimulatedLabel } from "@/components/guardrails/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  banditAllocation, floorHeld, liveArms, servableVariants, stepBandit, stepBlock, validateMinimumShare,
  type BanditStep, type BanditTest,
} from "@/data/enterprise/personalization";
import { CHART_MUTED, CHART_SERIES } from "@/lib/chartPalette";
import { plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { BanditDialog } from "./BanditDialog";
import { VariantStatusBadge } from "./shared";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

const pct = (value: number): string => `${value.toFixed(1)}%`;

interface ArmRow {
  id: string;
  exposures: number;
  conversions: number;
  nextVisitors: number | null;
  nextSharePct: number | null;
  totalSharePct: number;
}

function ShareChart(props: { env: PersonalizationEnv; test: BanditTest; ids: string[] }) {
  const { env, test, ids } = props;
  const data = test.history.map((h) => ({
    step: h.step,
    ...Object.fromEntries(h.allocations.map((a) => [a.variantId, Number(a.sharePct.toFixed(1))])),
  }));
  /* The legend sits under the chart in the platform's shape, one dot per variant
     in the colour its line keeps, with the share it took in the latest step. */
  const latest = test.history[test.history.length - 1];
  const legend = [
    ...ids.map((id, index) => {
      const share = latest?.allocations.find((a) => a.variantId === id)?.sharePct;
      return {
        label: env.variantName(id),
        colour: CHART_SERIES[index % CHART_SERIES.length],
        value: share === undefined ? "Out" : pct(share),
      };
    }),
    { label: "Minimum share", colour: CHART_MUTED, value: pct(test.minimumSharePct) },
  ];
  return (
    <ChartCard
      title="Share of traffic by step"
      basis={`Each variant's share of the ${test.trafficPerStep.toLocaleString(DEFAULT_LOCALE)} exposures in a step, per ${test.unit}. Simulated traffic; the dashed line is the minimum share.`}
      action={<CountChip>{plural(test.history.length, "step")}</CountChip>}
      legend={legend}
      footnote="Shares in the legend are from the latest step. The table below holds every step."
    >
      <div className="h-64 w-full" role="img" aria-label={`Share of traffic by step for ${test.name}. The table below holds the same figures.`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="step" tickLine={false} axisLine={false} fontSize={11} allowDecimals={false} />
            <YAxis domain={[0, 100]} tickFormatter={pct} tickLine={false} axisLine={false} fontSize={11} width={48} />
            <Tooltip formatter={(value: number, name: string) => [pct(value), env.variantName(name)]} labelFormatter={(step) => `Step ${step}`} />
            <ReferenceLine
              y={test.minimumSharePct}
              stroke={CHART_MUTED}
              strokeDasharray="4 4"
              label={{ value: `Minimum ${pct(test.minimumSharePct)}`, position: "insideBottomRight", fontSize: 11, fill: CHART_MUTED }}
            />
            {ids.map((id, index) => (
              <Line key={id} type="monotone" dataKey={id} stroke={CHART_SERIES[index % CHART_SERIES.length]} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} connectNulls />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

function TestDetail({ env, test }: { env: PersonalizationEnv; test: BanditTest }) {
  const [share, setShare] = useState(String(test.minimumSharePct));
  const [shareError, setShareError] = useState<string>();

  const live = servableVariants(test.ruleId, env.ctx);
  const arms = liveArms(test, live);
  const next = banditAllocation(arms, test.minimumSharePct, test.trafficPerStep);
  const block = stepBlock(test, env.ctx);
  const everyStepHeld = test.history.every((h) => floorHeld(h.allocations, h.minimumSharePct, test.trafficPerStep));
  const held = everyStepHeld && floorHeld(next, test.minimumSharePct, test.trafficPerStep);

  /* Ordered by id, so a variant keeps its colour however the counts move. */
  const ids = [...new Set([...test.arms.map((a) => a.variantId), ...arms.map((a) => a.variantId)])]
    .sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
  const totalExposures = test.arms.reduce((sum, a) => sum + a.exposures, 0);
  const rows = ids.map((id): ArmRow => {
    const arm = test.arms.find((a) => a.variantId === id);
    const planned = next.find((a) => a.variantId === id);
    return {
      id,
      exposures: arm?.exposures ?? 0,
      conversions: arm?.conversions ?? 0,
      nextVisitors: planned?.visitors ?? null,
      nextSharePct: planned?.sharePct ?? null,
      totalSharePct: totalExposures > 0 ? ((arm?.exposures ?? 0) / totalExposures) * 100 : 0,
    };
  });

  const step = () => {
    if (block) return;
    env.tests.updateIn(test.id, stepBandit(test, live));
    toast.success(`Simulated step ${test.history.length + 1} on ${test.name}`);
  };
  const saveShare = () => {
    const problem = validateMinimumShare(share, Math.max(live.length, 1), test.trafficPerStep);
    setShareError(problem);
    if (problem) return;
    env.tests.updateIn(test.id, { minimumSharePct: Number(share) });
    toast.success(`Minimum share is now ${pct(Number(share))}`);
  };
  const end = () => {
    env.tests.updateIn(test.id, { status: "Complete" });
    toast.success(`${test.name} has ended`);
  };

  const columns: Column<ArmRow>[] = [
    { key: "variant", label: "Variant", cell: (r) => env.variantName(r.id), sort: (r) => env.variantName(r.id), csv: (r) => env.variantName(r.id) },
    {
      key: "status", label: "Status",
      cell: (r) => {
        const variant = env.variants.records.find((v) => v.id === r.id);
        return variant ? <VariantStatusBadge status={variant.status} /> : "Deleted";
      },
      csv: (r) => env.variants.records.find((v) => v.id === r.id)?.status ?? "Deleted",
    },
    { key: "exposures", label: `Exposures, per ${test.unit}`, right: true, cell: (r) => r.exposures.toLocaleString(DEFAULT_LOCALE), sort: (r) => r.exposures, csv: (r) => r.exposures },
    { key: "conversions", label: "Conversions", right: true, cell: (r) => r.conversions.toLocaleString(DEFAULT_LOCALE), sort: (r) => r.conversions, csv: (r) => r.conversions },
    { key: "total", label: "Share so far", right: true, cell: (r) => pct(r.totalSharePct), sort: (r) => r.totalSharePct, csv: (r) => pct(r.totalSharePct) },
    {
      key: "next", label: "Next step share", right: true,
      cell: (r) => (r.nextSharePct === null ? <span className="text-xs text-muted-foreground">Out of the test</span> : `${pct(r.nextSharePct)} (${r.nextVisitors})`),
      sort: (r) => r.nextSharePct ?? -1,
      csv: (r) => (r.nextSharePct === null ? "Out of the test" : pct(r.nextSharePct)),
    },
  ];

  const stepColumns: Column<BanditStep & { id: string }>[] = [
    { key: "step", label: "Step", right: true, cell: (h) => h.step, sort: (h) => h.step, csv: (h) => h.step },
    { key: "minimum", label: "Minimum share", right: true, cell: (h) => pct(h.minimumSharePct), csv: (h) => pct(h.minimumSharePct) },
    ...ids.map((id): Column<BanditStep & { id: string }> => {
      const shareOf = (h: BanditStep) => h.allocations.find((a) => a.variantId === id)?.sharePct;
      const text = (h: BanditStep) => {
        const value = shareOf(h);
        return value === undefined ? "Out" : pct(value);
      };
      return { key: id, label: env.variantName(id), right: true, cell: text, sort: (h) => shareOf(h) ?? -1, csv: text };
    }),
    {
      key: "floor", label: "Floor",
      cell: (h) => (floorHeld(h.allocations, h.minimumSharePct, test.trafficPerStep) ? <StatusBadge status="On track">Held</StatusBadge> : <StatusBadge status="Blocked">Breached</StatusBadge>),
      csv: (h) => (floorHeld(h.allocations, h.minimumSharePct, test.trafficPerStep) ? "Held" : "Breached"),
    },
  ];

  return (
    <Panel
      title={test.name}
      testId="bandit-detail"
      note={`Every live variant keeps at least ${pct(test.minimumSharePct)} of each step's ${test.trafficPerStep.toLocaleString(DEFAULT_LOCALE)} exposures. The rest follows performance.`}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <ExternalDataLabel feed="m9.1-variant-events" />
          <SimulatedLabel>Simulated traffic</SimulatedLabel>
          {env.canSimulate && (
            <Button size="sm" onClick={step} disabled={Boolean(block)}>
              <StepForward className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Simulate next step
            </Button>
          )}
          {env.canTune && test.status === "Running" && <Button size="sm" variant="outline" onClick={end}>End test</Button>}
        </div>
      }
    >
      <div className="space-y-3">
        {block && test.status === "Running" && <BlockNote title="This test cannot step">{block}</BlockNote>}
        <p className="flex flex-wrap items-center gap-2 text-sm" data-testid="floor-status">
          {held ? <StatusBadge status="On track">Floor held</StatusBadge> : <StatusBadge status="Blocked">Floor breached</StatusBadge>}
          <span className="text-muted-foreground">{test.history.length} simulated steps so far.</span>
        </p>
        <DataList
          id="personalization-arms"
          rows={rows}
          columns={columns}
          text={(r) => env.variantName(r.id)}
          empty={<p className="text-sm text-muted-foreground">This test has no arms.</p>}
        />
        {test.history.length > 0 ? (
          <>
            <ShareChart env={env} test={test} ids={ids} />
            <DataList
              id="personalization-steps"
              rows={test.history.map((h) => ({ ...h, id: String(h.step) }))}
              columns={stepColumns}
              text={(h) => `Step ${h.step}`}
              empty={null}
            />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No steps yet. Simulate one to see traffic move.</p>
        )}
        {env.canTune && test.status === "Running" && (
          <div className="flex flex-wrap items-end gap-2">
            <Field id="tune-share" label="Minimum share, percent" error={shareError}>
              <Input id="tune-share" inputMode="decimal" className="w-28" value={share} onChange={(e) => setShare(e.target.value)} />
            </Field>
            <Button size="sm" variant="outline" onClick={saveShare}>Save minimum share</Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

export function BanditTab({ env }: { env: PersonalizationEnv }) {
  const [picked, setPicked] = useState("");
  const [creating, setCreating] = useState(false);
  const test = env.scopedTests.find((t) => t.id === picked) ?? env.scopedTests[0];

  const columns: Column<BanditTest>[] = [
    { key: "name", label: "Test", cell: (t) => t.name, sort: (t) => t.name, csv: (t) => t.name },
    { key: "brand", label: "Brand", cell: (t) => env.brandName(t.brandId), sort: (t) => env.brandName(t.brandId), csv: (t) => env.brandName(t.brandId) },
    { key: "minimum", label: "Minimum share", right: true, cell: (t) => pct(t.minimumSharePct), sort: (t) => t.minimumSharePct, csv: (t) => pct(t.minimumSharePct) },
    { key: "steps", label: "Steps", right: true, cell: (t) => t.history.length, sort: (t) => t.history.length, csv: (t) => t.history.length },
    { key: "unit", label: "Unit", cell: (t) => `Per ${t.unit}`, sort: (t) => t.unit, csv: (t) => t.unit },
    { key: "status", label: "Status", cell: (t) => <StatusBadge status={t.status === "Running" ? "Running" : "Completed"}>{t.status}</StatusBadge>, sort: (t) => t.status, csv: (t) => t.status },
    {
      key: "open", label: "Open",
      cell: (t) => (
        <Button size="sm" variant={t.id === test?.id ? "secondary" : "outline"} onClick={() => setPicked(t.id)} aria-label={`Open ${t.name}`}>
          {t.id === test?.id ? "Showing" : "Open"}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <DataList
        id="personalization-bandits"
        rows={env.scopedTests}
        columns={columns}
        text={(t) => `${t.name} ${env.brandName(t.brandId)}`}
        statusOf={(t) => t.status}
        actions={env.canTune ? (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New test
          </Button>
        ) : undefined}
        empty={
          <EmptyState
            icon={FlaskConical}
            title="A bandit test moves traffic towards the better variants of a published rule."
            hint={env.canTune ? undefined : "Tests are started by the data scientist."}
            action={env.canTune ? { label: "New test", onClick: () => setCreating(true) } : undefined}
          />
        }
      />
      {test && <TestDetail key={test.id} env={env} test={test} />}
      {creating && <BanditDialog env={env} onClose={() => setCreating(false)} onCreated={setPicked} />}
    </div>
  );
}
