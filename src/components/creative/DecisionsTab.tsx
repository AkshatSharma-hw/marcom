/**
 * FR-6.1.05. The decision record: saved to the brief and, as a reference, to a named
 * asset in M6.3. A brief cannot close without one.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Gavel } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  conceptsOf, decisionBlock, decisionEvidence, latestResult, validateDecisionDraft, winnerOf,
  type CreativeBrief, type DecisionDraft,
} from "@/data/enterprise/creative";
import type { DraftErrors } from "@/data/enterprise/programs";
import { hasErrors } from "@/data/enterprise/stp";
import { fmtDateShort } from "@/lib/format";
import { canReachPath } from "@/lib/rbac";
import { BlockedNote, ProgressBadge } from "./shared";
import type { CreativeEnv } from "./useCreativeEnv";

interface TabProps {
  env: CreativeEnv;
  onConcepts: () => void;
}

export function DecisionsTab({ env, onConcepts }: TabProps) {
  const [deciding, setDeciding] = useState<CreativeBrief | null>(null);
  const [blocked, setBlocked] = useState<{ title: string; items: string[] } | null>(null);
  const rows = env.scopedBriefs.filter((b) => b.stage !== "Draft");

  const close = (brief: CreativeBrief) => {
    const blockers = env.closeBrief(brief);
    setBlocked(blockers.length > 0 ? { title: `Cannot close ${brief.id}`, items: blockers } : null);
    if (blockers.length === 0) toast.success(`${brief.id} closed.`);
  };

  /* Reads the live asset, so this says what the record holds, not what was intended. */
  const referenced = (brief: CreativeBrief) =>
    env.assets.records.find((a) => a.id === brief.decision?.assetId)?.creativeDecisions?.some((d) => d.briefId === brief.id) ?? false;

  const columns: Column<CreativeBrief>[] = [
    { key: "id", label: "Brief", sort: (b) => b.id, csv: (b) => b.id, cell: (b) => <span className="font-mono text-xs">{b.id}</span> },
    { key: "title", label: "Title", sort: (b) => b.title, csv: (b) => b.title, cell: (b) => b.title },
    { key: "progress", label: "Progress", sort: (b) => env.progressOf(b), csv: (b) => env.progressOf(b), cell: (b) => <ProgressBadge progress={env.progressOf(b)} /> },
    { key: "concept", label: "Chosen concept", sort: (b) => b.decision?.conceptHeadline ?? "", csv: (b) => b.decision?.conceptHeadline ?? "", cell: (b) => b.decision?.conceptHeadline ?? "None yet" },
    { key: "reason", label: "Reason", csv: (b) => b.decision?.reason ?? "", cell: (b) => b.decision?.reason ?? "" },
    {
      key: "approver",
      label: "Approver",
      sort: (b) => (b.decision ? env.personName(b.decision.approverStakeholderId) : ""),
      csv: (b) => (b.decision ? env.personName(b.decision.approverStakeholderId) : ""),
      cell: (b) => (b.decision ? env.personName(b.decision.approverStakeholderId) : ""),
    },
    {
      key: "asset",
      label: "Asset record",
      sort: (b) => b.decision?.assetName ?? "",
      csv: (b) => b.decision?.assetName ?? "",
      cell: (b) => {
        if (!b.decision) return "";
        const name = canReachPath(env.role, "/dam")
          ? <Link className="text-info underline-offset-2 hover:underline" to={`/dam?asset=${b.decision.assetId}`}>{b.decision.assetName}</Link>
          : b.decision.assetName;
        return <span data-testid="asset-reference">{name} ({referenced(b) ? "reference saved" : "reference missing"})</span>;
      },
    },
    { key: "decided", label: "Decided", sort: (b) => b.decision?.decidedOn ?? "", csv: (b) => b.decision?.decidedOn ?? "", cell: (b) => (b.decision ? fmtDateShort(b.decision.decidedOn) : "") },
    {
      key: "action",
      label: "Action",
      cell: (b) => {
        const block = decisionBlock(b, env.concepts.records, env.tests.records);
        const open = block === null;
        const waiting = block?.startsWith("Wait for") ? block : null;
        return (
          <div className="flex flex-wrap gap-1">
            {open && env.canDecide(b.brandId) && (
              <Button size="sm" variant="outline" className="h-7" aria-label={`Record a decision on ${b.id}`} onClick={() => setDeciding(b)}>Record decision</Button>
            )}
            {open && !env.canDecide(b.brandId) && <span className="text-xs text-muted-foreground">Waiting on the creative director</span>}
            {/* CRE-009: the decision follows the results. */}
            {waiting && env.canDecide(b.brandId) && (
              <Button size="sm" variant="outline" className="h-7" disabled title={waiting} aria-label={`Record a decision on ${b.id}`}>Record decision</Button>
            )}
            {waiting && <span className="text-xs text-muted-foreground" data-testid="decision-wait">{waiting}</span>}
            {b.stage === "Concept" && env.isOwner(b) && (
              <Button size="sm" variant="ghost" className="h-7" aria-label={`Close ${b.id}`} onClick={() => close(b)}>Close brief</Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {/* CRE-010: the Creative Lead is the creative director; the Content Lead reads. */}
        The Creative Lead approves each decision. The record is saved to the brief and to the named asset, and a brief cannot close without one.
      </p>
      {blocked && <BlockedNote title={blocked.title} items={blocked.items} />}
      <DataList
        id="creative-decisions"
        rows={rows}
        columns={columns}
        text={(b) => `${b.id} ${b.title} ${b.decision?.conceptHeadline ?? ""}`}
        statusOf={(b) => env.progressOf(b)}
        statusLabel="progress"
        defaultHidden={["decided"]}
        empty={<EmptyState icon={Gavel} title="No briefs ready for a decision" hint="A brief reaches this list at concept stage." action={{ label: "Open the concept board", onClick: onConcepts }} />}
      />
      {deciding && <DecisionDialog key={deciding.id} env={env} brief={deciding} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function DecisionDialog({ env, brief, onClose }: { env: CreativeEnv; brief: CreativeBrief; onClose: () => void }) {
  const concepts = conceptsOf(brief.id, env.concepts.records);
  const assets = env.assetOptionsFor(brief.brandId);
  const test = latestResult(brief.id, env.tests.records);
  const start = (test && winnerOf(test)) ?? "";
  const assetFor = (conceptId: string) => {
    const linked = concepts.find((c) => c.id === conceptId)?.assetId ?? "";
    return assets.some((a) => a.id === linked) ? linked : "";
  };
  const [draft, setDraft] = useState<DecisionDraft>({ conceptId: start, reason: "", assetId: assetFor(start) });
  const [errors, setErrors] = useState<DraftErrors>({});

  const save = () => {
    const found = validateDecisionDraft(draft, concepts.map((c) => c.id), assets.map((a) => a.id));
    setErrors(found);
    if (hasErrors(found)) return;
    env.recordDecision(brief, draft);
    toast.success(`Decision saved to ${brief.id} and the asset record.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="decision-dialog">
        <DialogHeader>
          <DialogTitle>Record the decision on {brief.id}</DialogTitle>
          <DialogDescription>{brief.title}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            label="Chosen concept *"
            value={draft.conceptId}
            onChange={(conceptId) => setDraft((d) => ({ ...d, conceptId, assetId: assetFor(conceptId) || d.assetId }))}
            options={concepts.map((c) => ({ value: c.id, label: `${c.id}: ${c.headline}` }))}
            error={errors.conceptId}
            hint={draft.conceptId ? decisionEvidence(draft.conceptId, test) : undefined}
          />
          <Field id="decision-reason" label="Reason *" error={errors.reason}>
            <Textarea id="decision-reason" rows={3} value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} />
          </Field>
          <PickList
            label="Asset record *"
            value={draft.assetId}
            onChange={(assetId) => setDraft((d) => ({ ...d, assetId }))}
            options={assets.map((a) => ({ value: a.id, label: a.name }))}
            error={errors.assetId}
            hint="The decision is saved to this asset in M6.3. Expired and retired assets are not offered."
          />
          <Field label="Approver"><p className="text-sm">{env.personName(env.actorId)}{env.role === "Creative Lead" ? "" : " (creative director)"}</p></Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Approve and save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
