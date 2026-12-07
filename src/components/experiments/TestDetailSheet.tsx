/** One test, opened from a list or from `/experiments?test=<id>`. */

import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Separator } from "@/components/ui/separator";
import {
  APPROVAL_LABELS, belowMinimum, calculatedMinimum, designLabel, fmtCount, fmtRate, plannedArms, requiredApprovals,
  visibleResult,
} from "@/data/enterprise/experiments";
import type { LoopTest } from "@/data/enterprise/loop";
import { fmtCurrency, fmtDate } from "@/lib/format";
import { MonitorPanel } from "./MonitorPanel";
import { ResultPanel } from "./ResultPanel";
import { TestWorkflow } from "./TestWorkflow";
import { DecisionPanel, TestStatusBadge } from "./parts";
import type { ExperimentsEnv } from "./useExperiments";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function TestDetailSheet(props: { test: LoopTest; env: ExperimentsEnv; onClose: () => void }) {
  const { test, env, onClose } = props;
  const governance = env.governanceOf(test.id);
  const arms = plannedArms(test);
  const inScope = env.scoped.some((t) => t.id === test.id);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{test.name}</SheetTitle>
          <SheetDescription>
            {test.id}
            {!inScope && ". This test sits outside the active scope"}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <TestStatusBadge status={test.status} />
          <TestWorkflow
            className="rounded-md border p-3"
            test={test}
            governance={governance}
            decisions={env.decisions}
            ownerName={env.context.personName(test.ownerStakeholderId)}
          />
          <p className="text-sm">{test.hypothesis}</p>

          <dl className="grid gap-3 sm:grid-cols-2">
            <Fact label="Brand">{env.brandIdsOf(test).map(env.context.brandName).join(", ")}</Fact>
            <Fact label="Design">{designLabel(test)}</Fact>
            <Fact label="Primary measure">{env.kpiName(test.primaryKpiId)}</Fact>
            <Fact label="Owner">{env.context.personName(test.ownerStakeholderId)}</Fact>
            <Fact label="Dates">
              {fmtDate(test.startDate)} to {fmtDate(test.endDate)}
            </Fact>
            <Fact label="Linked campaign">
              {test.campaignId ? (
                <Link to={`/campaigns/${test.campaignId}`} className="text-info underline-offset-2 hover:underline">
                  {env.context.campaignName(test.campaignId)}
                </Link>
              ) : (
                "None"
              )}
            </Fact>
            <Fact label="Minimum detectable effect">{fmtRate(test.minimumDetectableEffectPct)}</Fact>
            <Fact label="Baseline rate">{fmtRate(test.baselineRatePct)}</Fact>
            <Fact label="Planned sample">
              Control {fmtCount(arms.control)}, treatment {fmtCount(arms.treatment)}
            </Fact>
            <Fact label="Calculated minimum">{fmtCount(calculatedMinimum(test))} per arm</Fact>
            <Fact label="Test reserve">{fmtCurrency(test.reserveAmount)}</Fact>
            <Fact label="Approvals">
              {requiredApprovals(test, governance)
                .map((kind) => {
                  const approval = governance.approvals.find((a) => a.kind === kind);
                  return `${APPROVAL_LABELS[kind].label}: ${approval ? approval.approvedBy : "waiting"}`;
                })
                .join("; ")}
            </Fact>
            {belowMinimum(test) && test.overrideReason && (
              <Fact label="Override reason">{test.overrideReason}</Fact>
            )}
          </dl>

          <Separator />

          {test.status === "Planned" ? (
            <p className="text-sm text-muted-foreground">This test has not started. Its sign-offs and launch are on the design tab.</p>
          ) : visibleResult(test) ? (
            <ResultPanel test={test} env={env} />
          ) : (
            <MonitorPanel test={test} env={env} />
          )}

          <DecisionPanel test={test} env={env} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
