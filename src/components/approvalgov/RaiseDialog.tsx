/**
 * Raises an approval on any content item or asset, which is how new content enters
 * the queue. The tier sets the route; the brand's chain names who reviews.
 */

import { useState } from "react";
import { toast } from "sonner";

import { RiskChip } from "@/components/execution/shared";
import { ErrorSummary, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { raiseBlockReason } from "@/data/enterprise/approvalGov";
import type { DraftErrors } from "@/data/enterprise/programs";
import type { ApprovalGovEnv } from "./useApprovalGovEnv";

export function RaiseDialog({ env, initialId, onClose }: { env: ApprovalGovEnv; initialId?: string | null; onClose: () => void }) {
  const { gov } = env;
  const [subjectId, setSubjectId] = useState(env.raiseOptions.some((o) => o.id === initialId) ? (initialId ?? "") : "");
  const [pickedChain, setPickedChain] = useState("");
  const [errors, setErrors] = useState<DraftErrors>({});

  const subject = env.raiseOptions.find((o) => o.id === subjectId);
  /* A link to an item that cannot be raised says why, rather than opening on nothing. */
  const linked = initialId && !subject ? env.classified.find((c) => c.id === initialId) : undefined;
  const linkedBlock = linked ? raiseBlockReason({ entity: linked.entity, id: linked.id, brandId: linked.brandId }, linked.version, env.actor, gov.queue) : null;

  const chains = subject ? gov.chains.records.filter((c) => c.brandId === subject.brandId) : [];
  const chainId = chains.some((c) => c.id === pickedChain) ? pickedChain : (subject?.defaultChainId ?? "");
  const chain = chains.find((c) => c.id === chainId);

  const raise = () => {
    if (!subject) {
      setErrors({ subject: "Choose the item to raise." });
      return;
    }
    const result = env.raise(subject, chainId);
    if (result.ok === false) {
      setErrors({ chain: result.reason });
      return;
    }
    toast.success(`Raised ${result.item.id} on ${subject.title}`, { description: `${result.item.route}, ${result.item.tier} risk` });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Raise an approval</DialogTitle>
          <DialogDescription>The rule check runs now and decides the route. Content moves to In Review.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        {linked && linkedBlock && <p role="alert" className="text-xs text-muted-foreground">{linked.title}: {linkedBlock}</p>}
        <PickList
          id="raise-subject"
          label="Content or asset"
          value={subjectId}
          onChange={(id) => { setSubjectId(id); setErrors({}); }}
          options={env.raiseOptions.map((o) => ({ value: o.id, label: `${o.title} (${o.entity}, ${gov.brandName(o.brandId)})` }))}
          error={errors.subject}
          hint="Items with an approval already open are not listed."
        />
        {subject && (
          <section className="space-y-1 rounded-md border p-2 text-sm" data-testid="raise-assessment">
            <div className="flex flex-wrap items-center gap-2">
              <RiskChip tier={subject.assessment.tier} />
              <span className="text-xs font-medium">{subject.assessment.route}</span>
              <span className="text-xs text-muted-foreground">{subject.version?.label}</span>
            </div>
            <p className="text-xs text-muted-foreground">{subject.assessment.reasons.join(" ")} {subject.assessment.routeReason}</p>
          </section>
        )}
        {subject && (
          <PickList
            id="raise-chain"
            label="Approval chain"
            value={chainId}
            onChange={(id) => { setPickedChain(id); setErrors({}); }}
            options={chains.map((c) => ({ value: c.id, label: `${c.category} (${c.side})` }))}
            error={errors.chain}
            hint={
              subject.assessment.route === "Fast track"
                ? `The owner approves, then ${gov.personName(chain?.samplerStakeholderId ?? "")} samples it within ${chain?.sampleHours ?? 0} hours.`
                : chain ? `${chain.mode}: ${chain.reviewers.map((r) => gov.personName(r.stakeholderId)).join(", ")}, ${chain.deadlineHours} hours each.` : undefined
            }
          />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={raise}>Raise approval</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
