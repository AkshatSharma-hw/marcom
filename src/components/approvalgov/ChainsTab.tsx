/**
 * Scenario coverage: approval chains are per brand, B2B for proposals, B2C for claims, pricing and promotions.
 * AGOV-004: the CMO and the Head of Brand propose a change; the row reads who it waits on
 * until each approver signs, and only then does the chain change.
 */

import { useState } from "react";
import { GitBranch } from "lucide-react";
import { toast } from "sonner";

import { Section } from "@/components/execution/shared";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  REVIEW_MODES, canEditChain, draftFromChain, holdsBrand, reviewerOptions, rowInScope, type ApprovalChain, type ChainDraft, type ReviewMode,
} from "@/data/enterprise/approvalGov";
import type { ChainChange } from "@/data/enterprise/chainChange";
import type { DraftErrors } from "@/data/enterprise/programs";
import type { ApprovalGovEnv } from "./useApprovalGovEnv";

function ChainDialog({ env, chain, onClose }: { env: ApprovalGovEnv; chain: ApprovalChain; onClose: () => void }) {
  const { gov } = env;
  const [draft, setDraft] = useState<ChainDraft>(draftFromChain(chain));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<ChainDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const people = reviewerOptions(chain.brandId, gov.db.stakeholders).map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }));

  /* AGOV-004: saving proposes the change; the chain moves only once it is approved. */
  const save = () => {
    const result = env.saveChain(chain, draft);
    if (result.ok === false) return void setErrors(result.errors);
    setErrors({});
    toast.success(`${chain.category} chain change sent for approval for ${gov.brandName(chain.brandId)}`, {
      description: `${result.awaiting}. The chain is unchanged until then.`,
    });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{chain.category}: {gov.brandName(chain.brandId)}</DialogTitle>
          <DialogDescription>Saving sends the change for approval: legal stages to the legal approver, brand stages to the VP of Brand, anything else to the CMO. Once approved it applies to items raised from then on; an item already in review keeps its reviewers.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <PickList label="Review" value={draft.mode} onChange={(mode) => change({ mode: mode as ReviewMode })} options={REVIEW_MODES.map((m) => ({ value: m, label: m }))} />
        {chain.reviewers.map((reviewer, index) => (
          <PickList
            key={reviewer.label}
            label={reviewer.label}
            value={draft.reviewerIds[index] ?? ""}
            onChange={(id) => change({ reviewerIds: draft.reviewerIds.map((old, i) => (i === index ? id : old)) })}
            options={people}
          />
        ))}
        {errors.reviewers && <p className="text-xs text-destructive">{errors.reviewers}</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id="chain-deadline" label="Deadline in hours" error={errors.deadlineHours}>
            <Input id="chain-deadline" inputMode="numeric" value={draft.deadlineHours} onChange={(e) => change({ deadlineHours: e.target.value })} />
          </Field>
          <Field id="chain-reminder" label="Reminder, hours before" error={errors.reminderHours}>
            <Input id="chain-reminder" inputMode="numeric" value={draft.reminderHours} onChange={(e) => change({ reminderHours: e.target.value })} />
          </Field>
          <Field id="chain-sample" label="Sample window in hours" error={errors.sampleHours}>
            <Input id="chain-sample" inputMode="numeric" value={draft.sampleHours} onChange={(e) => change({ sampleHours: e.target.value })} />
          </Field>
        </div>
        <PickList label="Sample reviewer" value={draft.samplerStakeholderId} onChange={(id) => change({ samplerStakeholderId: id })} options={people} error={errors.sampler} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save chain</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** AGOV-004. What a row says while its change waits, and the approver's two buttons. */
function PendingChange({ env, change, onDecide }: { env: ApprovalGovEnv; change: ChainChange; onDecide: (decision: "Approved" | "Rejected") => void }) {
  const label = `${change.category} chain change for ${env.gov.brandName(change.brandId)}`;
  return (
    <div className="space-y-1 text-xs" data-testid="chain-change-pending">
      <p className="font-medium text-info">{env.chainAwaiting(change)}</p>
      <p className="text-muted-foreground">{change.summary}</p>
      {env.canDecideChain(change) && (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" aria-label={`Reject ${label}`} onClick={() => onDecide("Rejected")}>Reject</Button>
          <Button size="sm" className="h-7 px-2 text-xs" aria-label={`Approve ${label}`} onClick={() => onDecide("Approved")}>Approve</Button>
        </div>
      )}
    </div>
  );
}

export function ChainsTab({ env, onOpenQueue }: { env: ApprovalGovEnv; onOpenQueue: () => void }) {
  const { gov } = env;
  const [editing, setEditing] = useState<ApprovalChain | null>(null);
  const [deciding, setDeciding] = useState<{ change: ChainChange; decision: "Approved" | "Rejected" } | null>(null);

  const confirmDecision = (note: string) => {
    if (!deciding) return;
    const { change, decision } = deciding;
    setDeciding(null);
    const refused = env.decideChain(change, decision, note);
    if (refused) return void toast.error(refused);
    const label = `${change.category} chain for ${gov.brandName(change.brandId)}`;
    toast.success(decision === "Rejected" ? `Change to the ${label} rejected. The chain stays as it was.` : `Change to the ${label} approved`);
  };
  const rows = gov.chains.records.filter(
    (c) => rowInScope({ brandId: c.brandId, campaignId: "" }, env.scope, { campaigns: gov.db.campaigns, assets: [] }) && holdsBrand(env.actor, c.brandId),
  );
  const reviewerText = (c: ApprovalChain) => c.reviewers.map((r) => `${r.label}: ${gov.personName(r.stakeholderId)}`).join("; ");

  const columns: Column<ApprovalChain>[] = [
    { key: "brand", label: "Brand", sort: (c) => gov.brandName(c.brandId), csv: (c) => gov.brandName(c.brandId), cell: (c) => <span className="font-medium">{gov.brandName(c.brandId)}</span> },
    { key: "side", label: "Side", sort: (c) => c.side, csv: (c) => c.side, cell: (c) => c.side },
    { key: "category", label: "Chain", sort: (c) => c.category, csv: (c) => c.category, cell: (c) => c.category },
    { key: "mode", label: "Review", sort: (c) => c.mode, csv: (c) => c.mode, cell: (c) => c.mode },
    {
      key: "reviewers", label: "Named reviewers", csv: reviewerText,
      cell: (c) => <ul className="text-xs">{c.reviewers.map((r) => <li key={r.label}>{r.label}: {gov.personName(r.stakeholderId)}</li>)}</ul>,
    },
    { key: "sampler", label: "Sample reviewer", sort: (c) => gov.personName(c.samplerStakeholderId), csv: (c) => gov.personName(c.samplerStakeholderId), cell: (c) => <span className="text-xs">{gov.personName(c.samplerStakeholderId)}</span> },
    { key: "deadline", label: "Deadline", right: true, sort: (c) => c.deadlineHours, csv: (c) => c.deadlineHours, cell: (c) => `${c.deadlineHours} h` },
    { key: "reminder", label: "Reminder", right: true, sort: (c) => c.reminderHours, csv: (c) => c.reminderHours, cell: (c) => `${c.reminderHours} h before` },
    { key: "sample", label: "Sample window", right: true, sort: (c) => c.sampleHours, csv: (c) => c.sampleHours, cell: (c) => `${c.sampleHours} h` },
    {
      key: "edit", label: "Action",
      cell: (c) => {
        const pending = env.chainChangeOf(c.id);
        if (pending) return <PendingChange env={env} change={pending} onDecide={(decision) => setDeciding({ change: pending, decision })} />;
        return canEditChain(env.actor, c.brandId)
          ? <Button size="sm" variant="outline" className="h-7 px-2 text-xs" aria-label={`Edit ${c.category} chain for ${gov.brandName(c.brandId)}`} onClick={() => setEditing(c)}>Edit</Button>
          : null;
      },
    },
  ];

  return (
    <Section title="Approval chains" hint="Each brand has its own. B2B runs legal and procurement review of proposals; B2C runs claims, pricing and promotion approvals. A mixed brand has both. A brand with no Brand Manager names the CMO, and nobody can be named on a brand they do not hold.">
      <DataList
        id="approvalgov-chains"
        rows={rows}
        columns={columns}
        text={(c) => `${gov.brandName(c.brandId)} ${c.category} ${reviewerText(c)}`}
        statusOf={(c) => c.side}
        statusLabel="sides"
        defaultHidden={["sampler"]}
        empty={<EmptyState icon={GitBranch} title="No chains in this scope" hint="This list shows the approval chains of the brands you hold." action={{ label: "Open the queue", onClick: onOpenQueue }} />}
      />
      {editing && <ChainDialog key={editing.id} env={env} chain={editing} onClose={() => setEditing(null)} />}
      <DecisionConfirm
        open={deciding !== null}
        verb={deciding?.decision === "Rejected" ? "Reject" : "Approve"}
        object={deciding ? `the change to the ${deciding.change.category} chain for ${gov.brandName(deciding.change.brandId)}` : ""}
        consequence={
          deciding?.decision === "Rejected"
            ? `The chain stays as it is, and ${gov.personName(deciding.change.raisedBy)} sees your reason.`
            : `The chain changes once every approver has signed: ${deciding?.change.summary ?? ""}. Each reviewer added or removed is told.`
        }
        onConfirm={confirmDecision}
        onCancel={() => setDeciding(null)}
      />
    </Section>
  );
}
