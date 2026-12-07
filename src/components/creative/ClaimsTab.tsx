/** Legal's part of M6.1: each brief's mandatory claims, cleared or sent back. */

import { useState } from "react";
import { Scale } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { CLAIMS_REVIEWER_ROLE, clearBlockers, clearIncident, clearIncidentText, sendBackNoteError, type CreativeBrief } from "@/data/enterprise/creative";
import { claimStatusOf } from "@/data/enterprise/guardrails";
import { BlockedNote, ClaimReviewBadge } from "./shared";
import type { CreativeEnv } from "./useCreativeEnv";

export function ClaimsTab({ env, onBriefs }: { env: CreativeEnv; onBriefs: () => void }) {
  const [sending, setSending] = useState<CreativeBrief | null>(null);
  const [blocked, setBlocked] = useState<{ title: string; items: string[] } | null>(null);
  const rows = env.scopedBriefs.filter((b) => env.needsClaimReview(b));

  /* CRE-012: a brand with an active incident is cleared only with a note that says why. */
  const [warning, setWarning] = useState<CreativeBrief | null>(null);
  const incidentOf = (brief: CreativeBrief) => clearIncident(brief, env.db.crisisIncidents);
  const askClear = (brief: CreativeBrief) => {
    if (incidentOf(brief)) return setWarning(brief);
    clear(brief, "");
  };

  const clear = (brief: CreativeBrief, note: string) => {
    const lapsed = env.reviewClaims(brief, "Cleared", note);
    setBlocked(lapsed.length > 0 ? { title: `Cannot clear ${brief.id}`, items: lapsed } : null);
    if (lapsed.length > 0) return;
    toast.success(`Claims on ${brief.id} cleared.`);
  };

  const claimsText = (b: CreativeBrief) => b.claimIds.join(", ");
  const columns: Column<CreativeBrief>[] = [
    { key: "id", label: "Brief", sort: (b) => b.id, csv: (b) => b.id, cell: (b) => <span className="font-mono text-xs">{b.id}</span> },
    { key: "title", label: "Title", sort: (b) => b.title, csv: (b) => b.title, cell: (b) => b.title },
    { key: "brand", label: "Brand", sort: (b) => env.brandName(b.brandId), csv: (b) => env.brandName(b.brandId), cell: (b) => env.brandName(b.brandId) },
    {
      key: "claims",
      label: "Mandatory claims",
      sort: claimsText,
      csv: claimsText,
      cell: (b) => (
        <ul className="space-y-1 text-xs">
          {b.claimIds.map((id) => {
            const claim = env.claimOf(id);
            return (
              <li key={id} className="flex flex-wrap items-center gap-1">
                <span className="font-medium">{id}</span>
                {claim && <StatusBadge status={claimStatusOf(claim)} />}
                <span className="text-muted-foreground">{claim?.wording}</span>
              </li>
            );
          })}
        </ul>
      ),
    },
    { key: "state", label: "Review", sort: (b) => b.claimReview.state, csv: (b) => b.claimReview.state, cell: (b) => <ClaimReviewBadge state={b.claimReview.state} /> },
    { key: "note", label: "Note", csv: (b) => b.claimReview.note ?? "", cell: (b) => b.claimReview.note ?? "" },
    {
      key: "reviewer",
      label: "Reviewer",
      sort: (b) => b.claimReview.reviewerStakeholderId ?? "",
      csv: (b) => (b.claimReview.reviewerStakeholderId ? env.personName(b.claimReview.reviewerStakeholderId) : ""),
      cell: (b) => (b.claimReview.reviewerStakeholderId ? env.personName(b.claimReview.reviewerStakeholderId) : ""),
    },
    {
      key: "action",
      label: "Action",
      cell: (b) =>
        env.canReview(b.brandId) && b.stage !== "Closed" && b.claimReview.state !== "Cleared" ? (
          <div className="flex flex-wrap gap-1">
            {/* GRD-007: no Clear while a mandatory claim is withdrawn; the owner picks another first. */}
            {clearBlockers(b, env.claims.records).length === 0 && (
              <Button size="sm" variant="outline" className="h-7" aria-label={`Clear claims on ${b.id}`} onClick={() => askClear(b)}>Clear</Button>
            )}
            <Button size="sm" variant="ghost" className="h-7" aria-label={`Send back ${b.id}`} onClick={() => setSending(b)}>Send back</Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {CLAIMS_REVIEWER_ROLE} reviews the claims a brief makes mandatory. A brief with claims closes only once they are cleared, and changing them restarts the review.
      </p>
      {blocked && <BlockedNote title={blocked.title} items={blocked.items} />}
      <DataList
        id="creative-claims"
        rows={rows}
        columns={columns}
        text={(b) => `${b.id} ${b.title} ${claimsText(b)}`}
        statusOf={(b) => b.claimReview.state}
        statusLabel="reviews"
        defaultHidden={["reviewer"]}
        empty={<EmptyState icon={Scale} title="No claims to review in this scope" hint="Claims a brief makes mandatory wait here for legal." action={{ label: "Open briefs", onClick: onBriefs }} />}
      />
      {sending && <SendBackDialog env={env} brief={sending} onClose={() => setSending(null)} />}
      {warning && (() => {
        const incident = incidentOf(warning);
        return (
          <DecisionConfirm
            open
            verb="Clear"
            object={`claims on ${warning.id}`}
            consequence={incident ? clearIncidentText(incident) : ""}
            reasonRequired
            reasonLabel="Why clear while the incident is open *"
            onConfirm={(note) => { clear(warning, note); setWarning(null); }}
            onCancel={() => setWarning(null)}
          />
        );
      })()}
    </div>
  );
}

function SendBackDialog({ env, brief, onClose }: { env: CreativeEnv; brief: CreativeBrief; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();

  const send = () => {
    const found = sendBackNoteError(note);
    setError(found);
    if (found) return;
    env.reviewClaims(brief, "Sent back", note);
    toast.success(`Claims on ${brief.id} sent back.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send back {brief.id}</DialogTitle>
          <DialogDescription>{brief.title}</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={{ note: error }} />
        <Field id="claims-note" label="What must change *" error={error}>
          <Textarea id="claims-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={send}>Send back</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
