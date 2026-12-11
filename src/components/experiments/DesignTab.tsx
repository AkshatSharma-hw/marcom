/**
 * FR-8.2.01. Planned tests, their sign-offs and the launch gate. The gate is
 * `launchBlockers`; the dialog shows what it returns and writes nothing while
 * anything is left.
 */

import { useState } from "react";
import { ClipboardList, FlaskConical } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { CardHeading } from "@/components/platform/CardHeading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  APPROVAL_LABELS, ROLE_NOTE, belowMinimum, calculatedMinimum, daysBetween, latestReturnOf, designLabel, fmtCount,
  isCrossBrand, launchBlockers, launchState, requiredApprovals, type ApprovalKind, type LaunchBlocker,
} from "@/data/enterprise/experiments";
import type { LoopTest } from "@/data/enterprise/loop";
import type { ReviewVerdict } from "@/data/enterprise/orgApproval";
import { fmtCurrency, fmtDate, fmtDateShort } from "@/lib/format";
import { ErrorSummary, Field, LaunchStateBadge } from "./parts";
import { TestWorkflow } from "./TestWorkflow";
import type { ExperimentsEnv } from "./useExperiments";

function LaunchDialog(props: { test: LoopTest; env: ExperimentsEnv; onClose: () => void }) {
  const { test, env, onClose } = props;
  const [reason, setReason] = useState(test.overrideReason ?? "");
  const [blockers, setBlockers] = useState<LaunchBlocker[]>([]);
  const minimum = calculatedMinimum(test);
  const below = belowMinimum(test);
  const sampleError = blockers.find((b) => b.code === "sample")?.message;

  const submit = (): void => {
    const found = env.launch(test, reason);
    setBlockers(found);
    if (found.length > 0) return;
    toast.success(`${test.id} is running. Exposure comes from the simulated feed.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Launch {test.name}</DialogTitle>
          <DialogDescription>
            The test starts today and keeps its {daysBetween(test.startDate, test.endDate)} day length. The design is
            locked once it runs.
          </DialogDescription>
        </DialogHeader>
        <ErrorSummary messages={blockers.map((b) => b.message)} />
        <p className="text-sm" data-testid="launch-sample">
          Planned {fmtCount(test.sampleSizePerArm)} per arm against a calculated minimum of {fmtCount(minimum)}.
        </p>
        {below && (
          <Field
            id="override-reason"
            label="Override reason"
            error={sampleError}
            hint="Required: the sample is below the calculated minimum, so a small effect may go undetected."
          >
            <Textarea id="override-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Launch test</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PlannedCard(props: {
  test: LoopTest;
  env: ExperimentsEnv;
  onOpen: (id: string) => void;
  onEdit: (test: LoopTest) => void;
}) {
  const { test, env, onOpen, onEdit } = props;
  const [launching, setLaunching] = useState(false);
  const [deciding, setDeciding] = useState<{ kind: ApprovalKind; verdict: ReviewVerdict } | null>(null);
  const governance = env.governanceOf(test.id);
  const decide = (note: string) => {
    if (!deciding) return;
    const { kind, verdict } = deciding;
    setDeciding(null);
    const refused = env.decideApproval(test, kind, verdict, note);
    if (refused) return void toast.error(refused);
    toast.success(verdict === "Approved" ? `${APPROVAL_LABELS[kind].label} recorded for ${test.id}.` : `${APPROVAL_LABELS[kind].label} ${verdict === "Rejected" ? "rejected" : "sent back for changes"} on ${test.id}.`);
  };
  const blockers = launchBlockers(test, governance, env.modelsOf(test));
  const rules = blockers.filter((b) => !(b.code in APPROVAL_LABELS));
  const canAct = env.canRun(test);

  return (
    <Card data-testid={`planned-${test.id}`}>
      <CardHeading
        icon={<FlaskConical />}
        title={
          <button type="button" className="text-left hover:underline" onClick={() => onOpen(test.id)}>
            {test.name}
          </button>
        }
        beside={
          <>
            <LaunchStateBadge state={launchState(blockers)} />
            {isCrossBrand(governance) && <Badge variant="outline" className="font-normal">Cross-brand</Badge>}
          </>
        }
        description={
          <>
            {test.id} · {env.brandIdsOf(test).map(env.context.brandName).join(", ")} · {designLabel(test)} ·{" "}
            {env.kpiName(test.primaryKpiId)} · {fmtDateShort(test.startDate)} to {fmtDateShort(test.endDate)}
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-3">
        <p className="text-sm">{test.hypothesis}</p>
        <TestWorkflow
          className="rounded-md border p-3"
          test={test}
          governance={governance}
          decisions={env.decisions}
          ownerName={env.context.personName(test.ownerStakeholderId)}
        />
        <p className="text-sm">
          <span className="text-muted-foreground">Sample: </span>
          {fmtCount(test.sampleSizePerArm)} per arm, calculated minimum {fmtCount(calculatedMinimum(test))}
          <span className="text-muted-foreground"> · Reserve: </span>
          {fmtCurrency(test.reserveAmount)}
        </p>

        {rules.map((blocker) => (
          <p key={blocker.code} className="text-sm text-destructive" data-testid="launch-rule">
            {blocker.message}
          </p>
        ))}

        <ul className="space-y-1.5">
          {requiredApprovals(test, governance).map((kind) => {
            const approval = governance.approvals.find((a) => a.kind === kind);
            return (
              <li key={kind} className="flex flex-wrap items-center gap-2 text-sm" data-testid={`approval-${kind}`}>
                <span className="font-medium">{APPROVAL_LABELS[kind].label}</span>
                {approval ? (
                  <span className="text-muted-foreground">
                    {approval.approvedBy}, {fmtDate(approval.approvedOn)}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Waiting on {env.waitingOn(test, kind)}</span>
                )}
                {!approval && latestReturnOf(governance, kind) && (
                  <span className="text-xs text-muted-foreground" data-testid={`approval-return-${kind}`}>
                    {latestReturnOf(governance, kind)?.verdict} by {env.context.personName(latestReturnOf(governance, kind)?.byStakeholderId ?? "")}: {latestReturnOf(governance, kind)?.note}
                  </span>
                )}
                {/* Report R38, R39: never the test's own designer; Approve, Request changes or Reject. */}
                {!approval && env.approvalBlockOf(test, kind) === null && (
                  <span className="ml-auto flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => setDeciding({ kind, verdict: "Approved" })}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={() => setDeciding({ kind, verdict: "Changes requested" })}>Request changes</Button>
                    <Button size="sm" variant="outline" onClick={() => setDeciding({ kind, verdict: "Rejected" })}>Reject</Button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        {canAct && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setLaunching(true)}>
              Launch
            </Button>
            <Button size="sm" variant="outline" onClick={() => onEdit(test)}>
              Edit design
            </Button>
          </div>
        )}
        {launching && <LaunchDialog test={test} env={env} onClose={() => setLaunching(false)} />}
        <DecisionConfirm
          open={deciding !== null}
          verb={deciding?.verdict === "Approved" ? "Approve" : deciding?.verdict === "Rejected" ? "Reject" : "Request changes"}
          object={deciding ? `${APPROVAL_LABELS[deciding.kind].label.toLowerCase()} for ${test.id}` : ""}
          consequence={deciding?.verdict === "Approved" ? "Your sign-off is recorded against this design." : "The test cannot launch on this sign-off, and its owner reads your reason."}
          onCancel={() => setDeciding(null)}
          onConfirm={decide}
        />
      </CardContent>
    </Card>
  );
}

export function DesignTab(props: {
  env: ExperimentsEnv;
  onNew: () => void;
  onEdit: (test: LoopTest) => void;
  onOpen: (id: string) => void;
}) {
  const { env, onNew, onEdit, onOpen } = props;
  const planned = env.scoped.filter((t) => t.status === "Planned");

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground" data-testid="role-note">{ROLE_NOTE}</p>
      {planned.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No planned tests in this scope"
          hint="This list holds designs waiting for sign-off and launch."
          action={env.canDesign ? { label: "New test", onClick: onNew } : undefined}
        />
      ) : (
        planned.map((test) => <PlannedCard key={test.id} test={test} env={env} onOpen={onOpen} onEdit={onEdit} />)
      )}
    </div>
  );
}
