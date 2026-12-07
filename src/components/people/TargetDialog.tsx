/**
 * A functional head sets what a stage needs from a skill on their brand. PEOPLE-003: a
 * Brand Manager off the roster suggests one instead, with a reason, to the brand's head.
 */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  LEVELS, canSetNeeds, canSuggestTarget, levelLabel, suggestTargetNotice, targetChangedNotices, targetHeadOf, targetPatch,
  validateTargetDraft, type CapabilityView, type TargetDraft,
} from "@/data/enterprise/people";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { reasonProblem } from "@/lib/decisionConfirm";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";
import type { DraftErrors } from "@/data/enterprise/programs";
import type { PeopleEnv } from "./usePeopleEnv";

const NONE = "none";
const OPTIONS = [
  { value: NONE, label: "No target" },
  ...LEVELS.map((level) => ({ value: String(level), label: levelLabel(level) })),
];

export function TargetDialog({
  env, view, onClose, suggest = false,
}: { env: PeopleEnv; view: CapabilityView; onClose: () => void; suggest?: boolean }) {
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const { currentUser } = useRole();
  const [reason, setReason] = useState("");
  const head = targetHeadOf(env.seed.people, view.brandId);
  const [draft, setDraft] = useState<TargetDraft>({
    targetLevel: view.targetLevel === null ? "" : String(view.targetLevel),
    stageNeed: view.stageNeed,
  });
  const [errors, setErrors] = useState<DraftErrors>({});

  const save = () => {
    const found = validateTargetDraft(draft);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const newLevel = draft.targetLevel === "" ? null : Number(draft.targetLevel);
    if (suggest) {
      const problem = reasonProblem(reason, true);
      if (problem) return void setErrors({ reason: problem });
      if (!canSuggestTarget(env.actor, view.brandId)) return void setErrors({ targetLevel: "Only a Brand Manager on this brand can suggest a target." });
      const notice = suggestTargetNotice({
        row: view, skillName: view.skill.name, brandName: env.brandName(view.brandId), actorName: currentUser.name, newLevel, reason, people: env.seed.people,
      });
      if (notice) notifications.createIn(notice);
      toast.success(`Suggestion sent to ${head?.name ?? "the functional head"}`);
      onClose();
      return;
    }
    if (!env.actor.personId || !canSetNeeds(env.actor, view.brandId)) {
      setErrors({ targetLevel: "Only a functional head on this brand can set its needs." });
      return;
    }
    env.capability.updateIn(view.id, targetPatch(draft, env.actor.personId));
    /* PEOPLE-003: the other functional head is told when their target changes. */
    for (const notice of targetChangedNotices({
      before: view, actorId: env.actor.personId, skillName: view.skill.name, brandName: env.brandName(view.brandId), newLevel, people: env.seed.people,
    })) notifications.createIn(notice);
    toast.success(`Target saved for ${view.skill.name}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{suggest ? "Suggest a target for" : "Set target for"} {view.skill.name}</DialogTitle>
          <DialogDescription>
            {env.brandName(view.brandId)}, for {view.skill.stage.toLowerCase()}.
            {suggest && ` ${head?.name ?? "The functional head"} sets targets; your suggestion goes to them with your reason.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <PickList
            id="people-target-level"
            label="Target level"
            value={draft.targetLevel || NONE}
            onChange={(value) => setDraft((d) => ({ ...d, targetLevel: value === NONE ? "" : value }))}
            options={OPTIONS}
            error={errors.targetLevel}
            hint="With no target level, this skill stays out of the gap totals."
          />
          <Field id="people-stage-need" label="What the stage needs" error={errors.stageNeed}>
            <Textarea
              id="people-stage-need"
              value={draft.stageNeed}
              onChange={(e) => setDraft((d) => ({ ...d, stageNeed: e.target.value }))}
            />
          </Field>
          {suggest && (
            <Field id="people-target-reason" label="Reason (required)" error={errors.reason}>
              <Textarea id="people-target-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{suggest ? "Send suggestion" : "Save target"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
