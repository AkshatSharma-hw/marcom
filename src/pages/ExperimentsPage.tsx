/**
 * M8.2 Incrementality and Experimentation. Every rule lives in
 * `src/data/enterprise/experiments.ts`; `useExperiments` wires those rules to
 * the store, and each tab lives in `src/components/experiments`.
 *
 * Nothing here reaches a live platform. Exposure is seeded and labelled
 * simulated, and a launched test starts from zero.
 */

import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";

import { DesignTab } from "@/components/experiments/DesignTab";
import { MonitorTab } from "@/components/experiments/MonitorTab";
import { RegistryTab } from "@/components/experiments/RegistryTab";
import { ResultsTab } from "@/components/experiments/ResultsTab";
import { TestDesignForm } from "@/components/experiments/TestDesignForm";
import { TestDetailSheet } from "@/components/experiments/TestDetailSheet";
import { DefinedKpi } from "@/components/experiments/parts";
import { useExperiments } from "@/components/experiments/useExperiments";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { experimentTiles } from "@/data/enterprise/experiments";
import type { LoopTest } from "@/data/enterprise/loop";
import { fmtCurrency } from "@/lib/format";
import { useScope } from "@/lib/scope";

const TABS = ["registry", "design", "monitor", "results"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

/** `null` is closed; `{}` is a new test. */
type FormState = { existing?: LoopTest } | null;

export default function ExperimentsPage() {
  const env = useExperiments();
  const { brandId } = useScope();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<FormState>(null);

  const tabParam = params.get("tab");
  const tab: TabId = isTab(tabParam) ? tabParam : "registry";
  const testId = params.get("test");
  const openTest = env.visible.find((t) => t.id === testId);

  const patchParams = (key: string, value: string | null): void =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  const showTest = (id: string | null): void => patchParams("test", id);
  const showDesign = (): void => patchParams("tab", "design");

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Experiments"
        description={`Holdouts, geo tests, A/B tests and lift results. Scope: ${env.scopeLabel}`}
        actions={
          env.canDesign && (
            <Button size="sm" onClick={() => setForm({})}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              New test
            </Button>
          )
        }
      />
      <ExternalSourcesStrip module="M8.2" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {experimentTiles(env.scoped, env.decisions, env.directionOf, fmtCurrency).map((tile) => (
          <DefinedKpi key={tile.label} tile={tile} />
        ))}
      </div>

      {testId && !openTest && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm" data-testid="test-not-found">
          <span>No test {testId} is open to you in this pack.</span>
          <Button size="sm" variant="ghost" onClick={() => showTest(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <Tabs value={tab} onValueChange={(value) => patchParams("tab", value)}>
        <TabsList>
          <TabsTrigger value="registry">Registry</TabsTrigger>
          <TabsTrigger value="design">Test design</TabsTrigger>
          <TabsTrigger value="monitor">Live monitor</TabsTrigger>
          <TabsTrigger value="results">Results</TabsTrigger>
        </TabsList>
        <TabsContent value="registry">
          <RegistryTab env={env} onOpen={showTest} onDesign={showDesign} />
        </TabsContent>
        <TabsContent value="design">
          <DesignTab env={env} onNew={() => setForm({})} onEdit={(existing) => setForm({ existing })} onOpen={showTest} />
        </TabsContent>
        <TabsContent value="monitor">
          <MonitorTab env={env} onOpen={showTest} onDesign={showDesign} />
        </TabsContent>
        <TabsContent value="results">
          <ResultsTab env={env} onOpen={showTest} />
        </TabsContent>
      </Tabs>

      {openTest && <TestDetailSheet test={openTest} env={env} onClose={() => showTest(null)} />}

      {form && (
        <TestDesignForm
          env={env}
          existing={form.existing}
          defaultBrandId={brandId}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            showDesign();
          }}
        />
      )}
    </div>
  );
}
