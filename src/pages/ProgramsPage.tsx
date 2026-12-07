/**
 * M9.2 Program Review and Decision Engine. Every rule lives in
 * `src/data/enterprise/programs.ts`; this page holds the URL state and hands each
 * tab its reads. Nothing here reaches finance: the pool is a local ledger.
 */

import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Gavel } from "lucide-react";

import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { AgendaTab } from "@/components/programs/AgendaTab";
import { DecisionDialog, type DecisionTarget } from "@/components/programs/DecisionDialog";
import { HistoryTab } from "@/components/programs/HistoryTab";
import { ReallocationTab } from "@/components/programs/ReallocationTab";
import { RegisterTab } from "@/components/programs/RegisterTab";
import { ReviewPackTab } from "@/components/programs/ReviewPackTab";
import { useProgramsEnv, type ProgramsActions } from "@/components/programs/useProgramsEnv";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  canDecideGate, overdueDecisions, programsDueForReview, undecidedTests,
} from "@/data/enterprise/programs";

const TABS = ["register", "agenda", "pack", "reallocation", "history"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function ProgramsContent() {
  const env = useProgramsEnv();
  const [params, setParams] = useSearchParams();
  const [picked, setPicked] = useState<DecisionTarget | null>(null);

  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "register";
  const testParam = params.get("test");
  /* FR-8.2.05: a link from a test opens the form straight on that test's program. */
  const target: DecisionTarget | null = testParam ? { testId: testParam } : picked;

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const openTab = (next: string) => update({ tab: next });

  const actions = useMemo<ProgramsActions>(
    () => ({
      recordDecision: (programId) => setPicked({ programId }),
      recordDecisionForTest: (testId) => setPicked({ testId }),
      openPack: (programId) => {
        const next = new URLSearchParams(params);
        next.set("tab", "pack");
        next.set("program", programId);
        setParams(next, { replace: true });
      },
    }),
    [params, setParams],
  );

  const closeDecision = () => {
    setPicked(null);
    if (testParam) update({ test: null });
  };

  const agendaCount =
    programsDueForReview(env.scopedPrograms).length +
    undecidedTests(env.scopedTests).length +
    overdueDecisions(env.scopedDecisions).length;
  const waiting = env.scopedPool.filter(
    (e) =>
      e.kind === "Allocation" &&
      e.status === "In approval" &&
      e.approvals.some((g) => g.status === "Pending" && canDecideGate(env.role, g.gate)),
  ).length;
  const overdue = overdueDecisions(env.scopedDecisions).length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        className="programs-no-print"
        title="Program review"
        description={`Scope: ${env.scopeLabel}`}
        actions={
          env.canDecide ? (
            <Button size="sm" onClick={() => actions.recordDecision()}>
              <Gavel className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Record decision
            </Button>
          ) : undefined
        }
      />

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="programs-no-print h-auto flex-wrap justify-start">
          <TabsTrigger value="register">Register</TabsTrigger>
          <TabsTrigger value="agenda">Review agenda ({agendaCount})</TabsTrigger>
          <TabsTrigger value="pack">Review pack</TabsTrigger>
          <TabsTrigger value="reallocation">Reallocation{waiting > 0 ? ` (${waiting} to decide)` : ""}</TabsTrigger>
          <TabsTrigger value="history">Decision history{overdue > 0 ? ` (${overdue} overdue)` : ""}</TabsTrigger>
        </TabsList>
        <TabsContent value="register"><RegisterTab env={env} actions={actions} /></TabsContent>
        <TabsContent value="agenda"><AgendaTab env={env} actions={actions} onOpenTab={openTab} /></TabsContent>
        <TabsContent value="pack">
          <ReviewPackTab
            env={env}
            programId={params.get("program")}
            onPick={(program) => update({ program })}
            onOpenTab={openTab}
          />
        </TabsContent>
        <TabsContent value="reallocation"><ReallocationTab env={env} /></TabsContent>
        <TabsContent value="history"><HistoryTab env={env} /></TabsContent>
      </Tabs>

      {target && (
        <DecisionDialog
          key={`${target.testId ?? ""}|${target.programId ?? ""}`}
          env={env}
          target={target}
          onClose={closeDecision}
        />
      )}
    </div>
  );
}

export default function ProgramsPage() {
  return (
    <ErrorBoundary>
      <ProgramsContent />
    </ErrorBoundary>
  );
}
