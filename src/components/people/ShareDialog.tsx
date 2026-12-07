/**
 * FR-X6.04: anyone can be picked, because the refusal is the rule working. Nothing is
 * sent: a share writes a local record, and that record grants no access.
 */

import { useState } from "react";
import { toast } from "sonner";

import { PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { sharePlanBlock, type DevelopmentPlan } from "@/data/enterprise/people";
import type { PeopleEnv } from "./usePeopleEnv";

export function ShareDialog({ env, plan, onClose }: { env: PeopleEnv; plan: DevelopmentPlan; onClose: () => void }) {
  const [recipientId, setRecipientId] = useState("");
  const [error, setError] = useState<string | undefined>();
  const people = env.reachable.filter((p) => p.id !== env.actor.personId);

  const share = () => {
    const recipient = people.find((p) => p.id === recipientId);
    const found = sharePlanBlock(env.actor, plan, recipient, env.lineManagers) ?? undefined;
    setError(found);
    if (found || !recipient) return;
    env.plans.updateIn(plan.id, { sharedWithIds: [...new Set([...plan.sharedWithIds, recipient.id])] });
    toast.success(`Plan shared with ${recipient.name} (simulated)`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share plan for {env.personName(plan.personId)}</DialogTitle>
          <DialogDescription>A plan can go to HR and the person's line manager, and nobody else.</DialogDescription>
        </DialogHeader>
        <PickList
          id="people-share-recipient"
          label="Share with"
          value={recipientId}
          onChange={(value) => { setRecipientId(value); setError(undefined); }}
          options={people.map((p) => ({ value: p.id, label: `${p.name}, ${p.title}` }))}
          error={error}
        />
        <SimulatedChip>Simulated: writes a local record, nothing is sent</SimulatedChip>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={share}>Share plan</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
