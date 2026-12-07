/** The line manager writes the plan. An edit returns it to draft for HR to approve again. */

import { useState } from "react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  SKILLS, draftFromPlan, editReturnsToDraft, savePlan, validatePlanDraft, type DevelopmentPlan, type PlanDraft,
} from "@/data/enterprise/people";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import type { DraftErrors } from "@/data/enterprise/programs";
import type { PeopleEnv } from "./usePeopleEnv";

export function PlanDialog({ env, plan, onClose }: { env: PeopleEnv; plan: DevelopmentPlan; onClose: () => void }) {
  const [draft, setDraft] = useState<PlanDraft>(() => draftFromPlan(plan));
  const [errors, setErrors] = useState<DraftErrors>({});
  /* PEOPLE-002. Taking a plan out of HR approval asks first, with a reason. */
  const [confirming, setConfirming] = useState(false);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const name = env.personName(plan.personId);

  const toggle = (skillId: string, on: boolean) =>
    setDraft((d) => ({
      ...d,
      skillsToBuild: on ? [...d.skillsToBuild, skillId] : d.skillsToBuild.filter((id) => id !== skillId),
    }));

  const commit = (reason?: string) => {
    const result = savePlan({ plan, draft, viewer: env.actor, lineManagers: env.lineManagers, people: env.seed.people, reason });
    if (result.ok === false) {
      toast.error(result.reason);
      return;
    }
    env.plans.updateIn(plan.id, result.patch);
    for (const notice of result.notifications) notifications.createIn(notice);
    toast.success(`Plan for ${name} saved as a draft`);
    onClose();
  };

  const save = () => {
    const found = validatePlanDraft(draft);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    if (editReturnsToDraft(plan)) setConfirming(true);
    else commit();
  };

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Development plan for {name}</DialogTitle>
            <DialogDescription>Saving returns the plan to draft, so HR approves the new words.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <ErrorSummary errors={errors} />
            <Field id="people-plan-goals" label="Goals" hint="One goal per line." error={errors.goals}>
              <Textarea id="people-plan-goals" rows={4} value={draft.goals} onChange={(e) => setDraft((d) => ({ ...d, goals: e.target.value }))} />
            </Field>
            <Field label="Skills to build" error={errors.skillsToBuild}>
              <div className="grid gap-2 sm:grid-cols-2">
                {SKILLS.map((skill) => (
                  <Label key={skill.id} className="flex items-center gap-2 font-normal">
                    <Checkbox checked={draft.skillsToBuild.includes(skill.id)} onCheckedChange={(on) => toggle(skill.id, on === true)} />
                    {skill.name}
                  </Label>
                ))}
              </div>
            </Field>
            <Field id="people-plan-review" label="Review date" error={errors.reviewDate}>
              <Input id="people-plan-review" type="date" value={draft.reviewDate} onChange={(e) => setDraft((d) => ({ ...d, reviewDate: e.target.value }))} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={save}>Save plan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DecisionConfirm
        open={confirming}
        verb="Return"
        object={`${name}'s plan to draft`}
        consequence="HR must approve it again."
        reasonRequired
        onCancel={() => setConfirming(false)}
        onConfirm={(reason) => {
          setConfirming(false);
          commit(reason);
        }}
      />
    </>
  );
}
