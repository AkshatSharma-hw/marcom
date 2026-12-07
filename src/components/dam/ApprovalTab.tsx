/** FR-4.2.03 in the DAM: every submission, its route, and the legal reviewer's decision. */

import { useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { toast } from "sonner";

import { BlockNote } from "@/components/guardrails/shared";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  FULL_REVIEWER_ROLE, conflictApprovalObject, reviewApprovalBlock, sendBackError, signedLine, type AssetReview,
} from "@/data/enterprise/dam";
import { fmtDate, fmtDateShort } from "@/lib/format";
import { MediaThumb, ReviewBadge, RouteBadge } from "./shared";
import type { DamEnv } from "./useDamEnv";

/** DAM-002. What the reviewer approves: the asset, its claims, rights, markets and expiry. */
function ReviewSubject({ env, review }: { env: DamEnv; review: AssetReview }) {
  const asset = env.viewOf(review.assetId);
  if (!asset) return null;
  const claimText = (id: string) => {
    const claim = env.claims.records.find((c) => c.id === id);
    return claim ? `${id}: ${claim.wording}` : id;
  };
  const signed = signedLine(review, env.personName);
  return (
    <div className="flex gap-3 rounded-md border p-3" data-testid="dam-review-subject">
      <MediaThumb mediaType={asset.mediaType} kind={asset.kind} seed={asset.id} className="h-16 w-16 shrink-0" />
      <dl className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Claims</dt>
        <dd>{asset.claimIds.length > 0 ? asset.claimIds.map(claimText).join("; ") : "None"}</dd>
        <dt className="text-muted-foreground">Usage rights</dt>
        <dd>{asset.usageRights || "Not recorded"}</dd>
        <dt className="text-muted-foreground">Markets</dt>
        <dd>{asset.markets.length > 0 ? asset.markets.map(env.marketName).join(", ") : "None"}</dd>
        <dt className="text-muted-foreground">Expiry</dt>
        <dd className="tabular-nums">{asset.expiryDate ? fmtDate(asset.expiryDate) : "Not recorded"}</dd>
        {signed && (
          <>
            <dt className="text-muted-foreground">Signatures</dt>
            <dd data-testid="dam-review-signed">{signed}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

function DecideDialog({ env, review, onClose }: { env: DamEnv; review: AssetReview; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string>();
  const [confirmingConflict, setConfirmingConflict] = useState(false);
  const asset = env.viewOf(review.assetId);
  const blocked = asset ? reviewApprovalBlock(asset, env.claims.records) : "This asset no longer exists.";

  const approve = (reason: string) => {
    if (blocked) return;
    setConfirmingConflict(false);
    const outcome = env.decide(review, "Approved", reason);
    if (outcome.ok === false) {
      toast.error(outcome.error);
      return;
    }
    if (outcome.released) toast.success(`${review.assetId} approved`);
    else toast.info(`Signed. ${review.assetId} still needs the ${outcome.waitingOn.join(" and the ")}.`);
    onClose();
  };
  /* DAM-002: approving over an open conflict asks why, in the shared confirm. */
  const startApprove = () => {
    if (blocked) return;
    if (review.conflicts.length > 0) setConfirmingConflict(true);
    else approve(note);
  };
  const sendBack = () => {
    const error = sendBackError(note);
    setNoteError(error);
    if (error) return;
    const outcome = env.decide(review, "Sent back", note);
    if (outcome.ok === false) {
      toast.error(outcome.error);
      return;
    }
    toast.info(`${review.assetId} sent back`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Decide {review.assetId}</DialogTitle>
          <DialogDescription>{asset?.name}, version {review.version}. {review.reason}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={{ note: noteError }} />
          <ReviewSubject env={env} review={review} />
          <ul className="list-disc space-y-0.5 pl-4 text-sm" data-testid="dam-review-conflicts">
            {review.conflicts.map((c) => <li key={`${c.kind}-${c.message}`}><span className="font-medium">{c.kind}:</span> {c.message}</li>)}
          </ul>
          {blocked && <BlockNote title="This asset cannot be approved" testId="dam-approve-block">{blocked}</BlockNote>}
          <Field id="dam-review-note" label="Note" error={noteError} hint="Required to send an asset back.">
            <Textarea id="dam-review-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="outline" onClick={sendBack}>Send back</Button>
          <Button disabled={Boolean(blocked)} onClick={startApprove}>Approve</Button>
        </DialogFooter>
        <DecisionConfirm
          open={confirmingConflict}
          verb="Approve"
          object={conflictApprovalObject(review.conflicts.length)}
          consequence={`State why. ${review.conflicts.map((c) => `${c.kind}: ${c.message}`).join(" ")}`}
          reasonRequired
          onConfirm={approve}
          onCancel={() => setConfirmingConflict(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

export function ApprovalTab({ env, onOpen }: { env: DamEnv; onOpen: (id: string) => void }) {
  const [deciding, setDeciding] = useState<AssetReview | null>(null);
  const nameOf = (r: AssetReview) => env.viewOf(r.assetId)?.name ?? r.assetId;
  /* Only a review of the current version is still open: a later change left it behind. */
  const open = (r: AssetReview) => r.state === "In review" && env.viewOf(r.assetId)?.version === r.version;
  const superseded = (r: AssetReview) => r.state === "In review" && !open(r);
  const stateText = (r: AssetReview) => (superseded(r) ? "Superseded" : r.state);
  const conflictText = (r: AssetReview) => r.conflicts.map((c) => c.message).join(" ");
  /* DAM-002: a review half signed names who signed and who it still waits on. */
  const decidedText = (r: AssetReview) =>
    r.decidedByStakeholderId
      ? env.personName(r.decidedByStakeholderId)
      : r.decidedOn
        ? "No person: fast track"
        : signedLine(r, env.personName) ?? "Waiting";

  const columns: Column<AssetReview>[] = [
    {
      key: "asset",
      label: "Asset",
      cell: (r) => <><span className="block max-w-xs truncate">{nameOf(r)}</span><span className="font-mono text-xs text-muted-foreground">{r.assetId} v{r.version}</span></>,
      sort: nameOf,
      csv: (r) => `${r.assetId} v${r.version} ${nameOf(r)}`,
    },
    { key: "route", label: "Route", cell: (r) => <RouteBadge route={r.route} />, sort: (r) => r.route, csv: (r) => r.route },
    { key: "state", label: "State", cell: (r) => (superseded(r) ? <StatusBadge status="Archived">Superseded</StatusBadge> : <ReviewBadge state={r.state} />), sort: stateText, csv: stateText },
    { key: "conflicts", label: "Conflicts", cell: (r) => r.conflicts.length, sort: (r) => r.conflicts.length, csv: conflictText, right: true },
    { key: "submitted", label: "Submitted", cell: (r) => fmtDateShort(r.submittedOn), sort: (r) => r.submittedOn, csv: (r) => r.submittedOn },
    { key: "decided", label: "Decided by", cell: decidedText, csv: (r) => (r.decidedByStakeholderId ? env.personName(r.decidedByStakeholderId) : signedLine(r, env.personName) ?? "") },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => (
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" aria-label={`Open ${r.assetId}`} onClick={() => onOpen(r.assetId)}>Open</Button>
          {env.canDecideOn(r) && open(r) && <Button size="sm" aria-label={`Decide ${r.assetId}`} onClick={() => setDeciding(r)}>Decide</Button>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Submitting runs the rule check. A clean asset with no claim takes the fast track to its brand's Brand Manager alone. A conflict sends it to the {FULL_REVIEWER_ROLE} or a Creative Lead, and a claim needs a Creative Lead and the VP of Brand together.
      </p>
      <DataList
        id="dam-reviews"
        rows={env.scopedReviews}
        columns={columns}
        text={(r) => `${r.assetId} ${nameOf(r)} ${conflictText(r)}`}
        statusOf={stateText}
        statusLabel="states"
        empty={<EmptyState icon={ClipboardCheck} title="Assets submitted for approval appear here with their route." />}
      />
      {deciding && <DecideDialog env={env} review={deciding} onClose={() => setDeciding(null)} />}
    </div>
  );
}
