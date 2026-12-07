/**
 * FR-3.2.05. A statement's concept tests, read live from the store, so a returned
 * result shows here the moment it is written. No panel is connected, so the way
 * a result arrives is the labelled control below.
 */

import { FlaskConical } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { Positioning } from "@/data/enterprise/brandMarket";
import {
  CONCEPT_TEST_PASS_PCT, simulatedResult, statusAfterResult, testStateOf, testsOf,
  type ConceptTest, type ConceptTestOutcome,
} from "@/data/enterprise/stp";
import { fmtDateShort } from "@/lib/format";
import { SimulatedBadge, TestBadge } from "./shared";
import type { StpEnv } from "./useStpEnv";

interface PanelProps {
  env: StpEnv;
  positioning: Positioning;
  canEdit: boolean;
  onSend: () => void;
}

export function ConceptTestPanel({ env, positioning, canEdit, onSend }: PanelProps) {
  const tests = testsOf(positioning.id, env.tests.records);
  const state = testStateOf(positioning.id, env.tests.records);

  const returnResult = (test: ConceptTest, outcome: ConceptTestOutcome) => {
    env.tests.updateIn(test.id, simulatedResult(test, outcome));
    const status = statusAfterResult(positioning.status, outcome);
    if (status !== positioning.status) env.positionings.updateIn(positioning.id, { status });
    toast.success(`Simulated result returned: ${outcome.toLowerCase()}. The statement is now ${status.toLowerCase()}.`);
  };

  return (
    <section className="space-y-2 rounded-md border p-3" aria-label="Concept tests" data-testid="concept-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          Concept test <TestBadge state={state} />
        </div>
        {canEdit && (
          <Button size="sm" variant="outline" onClick={onSend}>
            <FlaskConical className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Send to concept test
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Simulated: no research panel is connected, so no respondents are contacted. Run this test here or on Briefs & testing. A pass needs {CONCEPT_TEST_PASS_PCT.toFixed(1)}% top-two-box.
      </p>
      {tests.map((test) => (
        <div key={test.id} className="space-y-1 rounded-md bg-muted/40 p-2 text-xs" data-testid="concept-test" data-test-id={test.id}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{test.id}</span>
            <SimulatedBadge />
            <TestBadge state={test.outcome ?? "Awaiting result"} />
            <span className="text-muted-foreground">Sent {fmtDateShort(test.sentOn)} by {env.personName(test.sentByStakeholderId)}</span>
          </div>
          <p className="text-muted-foreground">{test.statement}</p>
          {test.outcome ? (
            <p data-testid="concept-result">
              {test.outcome} at {test.topBoxPct?.toFixed(1)}% top-two-box from {test.respondents} simulated respondents, returned {fmtDateShort(test.returnedOn ?? test.sentOn)}.
            </p>
          ) : (
            canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" className="h-7" onClick={() => returnResult(test, "Passed")}>Simulate a passed result</Button>
                <Button size="sm" variant="outline" className="h-7" onClick={() => returnResult(test, "Failed")}>Simulate a failed result</Button>
              </div>
            )
          )}
        </div>
      ))}
    </section>
  );
}
