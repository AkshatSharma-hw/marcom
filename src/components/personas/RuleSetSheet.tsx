/** FR-3.3.05. One rule set: its rules, the preview, the approval records and publishing. */

import { useState } from "react";
import { Pencil, Send } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field } from "@/components/programs/shared";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { getAccountsSeed } from "@/data/enterprise/accounts";
import {
  ROLE_NOTE, approvalBlockers, approvalFor, approvalRecord, fmtCount, isRuleSetEditable, previewCounts,
  previewRuleSet, publishBlockers, publishPatch, replacedBy, submitBlockers,
  type PreviewMove, type PreviewRow, type ScoringApproval, type ScoringRuleSet,
} from "@/data/enterprise/personas";
import { fmtDate } from "@/lib/format";
import { PreviewCountsPanel } from "./PreviewCountsPanel";
import { RuleSetBadge } from "./shared";
import type { PersonasEnv } from "./usePersonasEnv";

/** The order a rule set moves through. Superseded follows Published and is added when reached. */
const ROUTE = ["Draft", "Awaiting approval", "Approved", "Published"] as const;

const MOVE_TONE: Record<PreviewMove, string> = {
  Crosses: "Completed",
  "Stays above": "Archived",
  "Falls below": "At risk",
  "Stays below": "Archived",
};

function PreviewList({ env, set }: { env: PersonasEnv; set: ScoringRuleSet }) {
  const accountName = (id: string) => getAccountsSeed().accounts.find((a) => a.id === id)?.name ?? id;
  const columns: Column<PreviewRow>[] = [
    { key: "lead", label: "Lead", cell: (r) => r.id, sort: (r) => r.id, csv: (r) => r.id },
    { key: "account", label: "Account", cell: (r) => accountName(r.lead.accountId), sort: (r) => accountName(r.lead.accountId), csv: (r) => accountName(r.lead.accountId) },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.lead.brandId), sort: (r) => env.brandName(r.lead.brandId), csv: (r) => env.brandName(r.lead.brandId) },
    { key: "today", label: "Today", right: true, cell: (r) => r.current, sort: (r) => r.current, csv: (r) => r.current },
    { key: "next", label: "With these rules", right: true, cell: (r) => (r.capped ? `${r.next} (capped)` : r.next), sort: (r) => r.next, csv: (r) => r.next },
    { key: "move", label: "Move", cell: (r) => <StatusBadge status={MOVE_TONE[r.move]}>{r.move}</StatusBadge>, sort: (r) => r.move, csv: (r) => r.move },
  ];
  return (
    <DataList
      id="personas-preview"
      rows={previewRuleSet(set, env.scoring).rows}
      columns={columns}
      text={(r) => `${r.id} ${accountName(r.lead.accountId)}`}
      statusOf={(r) => r.move}
      statusLabel="moves"
      empty={<EmptyState icon={Send} title="The preview lists each lead these rules cover. None is in this scope." />}
    />
  );
}

export function RuleSetSheet(props: {
  env: PersonasEnv;
  set: ScoringRuleSet;
  onClose: () => void;
  onEdit: (set: ScoringRuleSet) => void;
  onRevise: (set: ScoringRuleSet) => void;
}) {
  const { env, set, onClose, onEdit, onRevise } = props;
  const plan = env.seed.trackingPlan;
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const [confirming, setConfirming] = useState(false);

  const approvals = env.approvals.records.filter((a) => a.ruleSetId === set.id);
  const approval = approvalFor(set, env.approvals.records);
  const editable = isRuleSetEditable(set);
  const toSubmit = submitBlockers(set, env.role, plan);
  const toDecide = approvalBlockers(set, env.role);
  const toPublish = publishBlockers(set, env.approvals.records, env.role, plan);
  const replaced = replacedBy(set, env.ruleSets.records);
  const preview = previewRuleSet(set, env.scoring);

  /* The route a rule set takes, read from its status, its approval record for
     this revision and its publish stamp. It shows position only; the buttons
     below still carry every rule. */
  const reached = ROUTE.indexOf(set.status === "Superseded" ? "Published" : set.status);
  const routeSteps: WorkflowStep[] = [
    ...ROUTE.map<WorkflowStep>((step, index) => ({
      id: step,
      label: step,
      /* Published is the end of the route, so reaching it is done rather than current. */
      state: index < reached || (step === "Published" && index === reached) ? "done" : index === reached ? "current" : "upcoming",
      owner:
        step === "Draft" ? env.personName(set.authorStakeholderId)
        : step === "Approved" && approval ? env.personName(approval.approverStakeholderId)
        : step === "Published" && set.publishedAt ? env.personName(set.publishedByStakeholderId)
        : undefined,
      meta:
        step === "Approved" && approval ? fmtDate(approval.at)
        : step === "Published" && set.publishedAt ? fmtDate(set.publishedAt)
        : undefined,
    })),
    ...(set.status === "Superseded" ? [{ id: "superseded", label: "Superseded", state: "done" as const, note: "A later rule set replaced this one" }] : []),
  ];

  const submit = () => {
    if (submitBlockers(set, env.role, plan).length > 0) return;
    env.ruleSets.updateIn(set.id, { status: "Awaiting approval" });
    toast.success("Sent to the CRM admin for approval");
  };

  const decide = (decision: ScoringApproval["decision"]) => {
    if (approvalBlockers(set, env.role).length > 0) return;
    if (decision === "Rejected" && !note.trim()) {
      setNoteError("Say why, so the analyst knows what to change.");
      return;
    }
    env.approvals.createIn(approvalRecord(set, decision, env.actorId, env.role, note, previewCounts(preview)), "RSA-");
    env.ruleSets.updateIn(set.id, { status: decision === "Approved" ? "Approved" : "Draft" });
    setNote("");
    setNoteError("");
    toast.success(decision === "Approved" ? "Approval recorded" : "Rejection recorded");
  };

  const publish = () => {
    setConfirming(false);
    if (publishBlockers(set, env.approvals.records, env.role, plan).length > 0) return;
    replaced.forEach((r) => env.ruleSets.updateIn(r.id, { status: "Superseded" }));
    env.ruleSets.updateIn(set.id, publishPatch(env.actorId));
    toast.success(`${set.name} published`, { description: "A later wave applies it. Lead scores in lifecycle automation have not changed." });
  };

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full space-y-4 overflow-y-auto sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle className="flex flex-wrap items-center gap-2">{set.name} <RuleSetBadge status={set.status} /></SheetTitle>
          <SheetDescription>
            Revision {set.revision}, {env.brandName(set.brandId)}, by {env.personName(set.authorStakeholderId)}.
            {set.publishedAt && ` Published ${fmtDate(set.publishedAt)} by ${env.personName(set.publishedByStakeholderId)}.`}
          </SheetDescription>
        </SheetHeader>

        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <section aria-label="Behaviour points" className="space-y-1">
            <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Behaviour points</h4>
            {set.behaviourRules.map((r) => (
              <div key={r.eventName} className="flex justify-between gap-2"><span>{env.metricLabel(r.eventName)}</span><span className="tabular-nums">{r.points}</span></div>
            ))}
          </section>
          <section aria-label="Profile points" className="space-y-1">
            <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Profile points</h4>
            {set.profileRules.map((r) => (
              <div key={`${r.attribute}-${r.value}`} className="flex justify-between gap-2"><span>{r.attribute}: {r.value}</span><span className="tabular-nums">{r.points}</span></div>
            ))}
          </section>
        </div>
        <p className="text-sm">Score cap {set.scoreCap}. Behaviour points halve every {fmtCount(set.halfLifeDays)} days. Profile points do not decay.</p>

        <PreviewCountsPanel env={env} rules={set} />

        <section className="space-y-2 rounded-md border p-3" data-testid="approval-section">
          <h4 className="text-sm font-medium">Approval</h4>
          <p className="text-xs text-muted-foreground">{ROLE_NOTE}</p>
          <WorkflowPreview label={`Route of ${set.name}, revision ${set.revision}`} steps={routeSteps} />
          <p className="text-sm" data-testid="approval-record">
            {approval
              ? `Approved for revision ${approval.revision} by ${env.personName(approval.approverStakeholderId)} on ${fmtDate(approval.at)}.`
              : `No approval record for revision ${set.revision}.`}
          </p>
          {approvals.filter((a) => a !== approval).map((a) => (
            <p key={a.id} className="text-xs text-muted-foreground">
              {a.decision} for revision {a.revision} by {env.personName(a.approverStakeholderId)} on {fmtDate(a.at)}{a.note ? `: ${a.note}` : "."}
            </p>
          ))}

          {editable && (
            <div className="flex flex-wrap gap-2">
              {env.canEditScoring && (
                <>
                  <Button size="sm" variant="outline" onClick={() => onEdit(set)}><Pencil className="mr-1 h-3 w-3" aria-hidden="true" /> Edit</Button>
                  <Button size="sm" variant="outline" disabled={toSubmit.length > 0} onClick={submit}>Send for approval</Button>
                </>
              )}
            </div>
          )}

          {env.canApproveScoring && set.status === "Awaiting approval" && (
            <div className="space-y-2">
              <Field id="approval-note" label="Note for the record" error={noteError}>
                <Textarea id="approval-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <div className="flex gap-2">
                <Button size="sm" disabled={toDecide.length > 0} onClick={() => decide("Approved")}>Approve</Button>
                <Button size="sm" variant="outline" disabled={toDecide.length > 0} onClick={() => decide("Rejected")}>Reject</Button>
              </div>
            </div>
          )}

          {editable && (
            <div className="space-y-1.5 border-t pt-2">
              <Button size="sm" disabled={toPublish.length > 0} onClick={() => setConfirming(true)}>Publish</Button>
              {toPublish.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4 text-xs text-destructive" data-testid="publish-blockers">
                  {toPublish.map((b) => <li key={b}>{b}</li>)}
                </ul>
              )}
            </div>
          )}

          {set.status === "Published" && env.canEditScoring && (
            <Button size="sm" variant="outline" onClick={() => onRevise(set)}>New draft from this</Button>
          )}
        </section>

        <section className="space-y-2">
          <h4 className="text-sm font-medium">Leads in this preview</h4>
          <PreviewList env={env} set={set} />
        </section>

        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Publish {set.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                {fmtCount(preview.crossing)} of {fmtCount(preview.leads)} leads in scope would cross the MQL threshold.{" "}
                {replaced.length > 0 ? `It replaces ${replaced.map((r) => r.name).join(", ")} for ${env.brandName(set.brandId)}.` : `It becomes the published rule set for ${env.brandName(set.brandId)}.`}{" "}
                A later wave applies it. Lead scores in lifecycle automation do not change today.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={publish}>Publish rule set</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}
