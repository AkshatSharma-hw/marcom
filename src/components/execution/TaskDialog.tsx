/** A task's fields, its dependencies, and what has happened to it. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  canReassignTask, canUpdateTask, draftFromTask, emptyTaskDraft, isClosedStatus, validateTaskDraft,
  type ExecutionTask, type TaskDraft,
} from "@/data/enterprise/execution";
import type { DraftErrors } from "@/data/enterprise/programs";
import type { Campaign } from "@/data/types";
import { ApprovalBadge, TaskStatusBadge } from "./shared";
import type { ExecutionEnv } from "./useExecutionEnv";

const NONE = "none";

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <Field label={label}>
      <p className="text-sm" data-testid={`task-readonly-${label.toLowerCase()}`}>{value}</p>
    </Field>
  );
}

export function TaskDialog(props: { env: ExecutionEnv; campaign: Campaign; task: ExecutionTask | null; onClose: () => void }) {
  const { env, campaign, task, onClose } = props;
  /* EXEC-004: a new task is owned by whoever creates it, when they are on the campaign team. */
  const [draft, setDraft] = useState<TaskDraft>(() => {
    if (task) return draftFromTask(task);
    const blank = emptyTaskDraft(campaign);
    const onTeam = env.teamFor(campaign).some((s) => s.id === env.actor.stakeholderId);
    return onTeam ? { ...blank, ownerStakeholderId: env.actor.stakeholderId } : blank;
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<TaskDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const editable = !isClosedStatus(campaign.status) && (task ? canUpdateTask(task, env.actor) : env.canEdit);
  const siblings = env.tasks.records.filter((t) => t.campaignId === campaign.id && t.id !== task?.id);
  const history = env.taskLog.records.filter((e) => e.taskId === task?.id).slice().reverse();
  const approvals = env.approvals.records.filter((a) => a.taskId === task?.id);
  const assets = env.db.assets.filter((a) => a.brandId === campaign.brandId && env.canSeeAsset(a.id));
  /* EXEC-004: owners come from the campaign team; a current owner outside it stays readable. */
  /* EXEC-004: a lead who is not an editor hands its reports' tasks only among itself and its reports. */
  const leadOnly = !env.canEdit && (env.actor.reportIds ?? []).length > 0;
  const own = new Set([env.actor.stakeholderId, ...(env.actor.reportIds ?? [])]);
  const team = env.teamFor(campaign).filter((s) => !leadOnly || own.has(s.id));
  const staff = team.some((s) => s.id === draft.ownerStakeholderId)
    ? team
    : [...team, ...env.db.stakeholders.filter((s) => s.id === draft.ownerStakeholderId)];
  /* EXEC-003: Owner, Persona and Asset are plain text to anyone who cannot edit the task. */
  const ownerEditable = editable && (env.canEdit || (task !== null && canReassignTask(task, env.actor)));
  const personaLabel = draft.personaId ? env.personaName(draft.personaId) : "No one persona";
  const assetLabel = draft.assetId ? (env.canSeeAsset(draft.assetId) ? env.assetOf(draft.assetId)?.filename ?? draft.assetId : "Restricted") : "No asset";
  const pickOwner = (ownerStakeholderId: string) => {
    change({ ownerStakeholderId });
    if (task) env.reassign(task, ownerStakeholderId);
  };

  const save = () => {
    const found = validateTaskDraft(draft, task?.id ?? null, task?.status ?? "To do", env.tasks.records);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    /* XC-005 and U-24: a save says what happened and who the task now sits with. */
    if (task) {
      env.updateTask(task.id, draft);
      const owner = draft.ownerStakeholderId ? env.personName(draft.ownerStakeholderId) : "";
      toast.success(owner ? `Task saved and assigned to ${owner}` : "Task saved", { description: `${draft.title} · ${campaign.name}` });
    } else {
      env.createTask(campaign.id, draft);
      const owner = !draft.ownerStakeholderId || draft.ownerStakeholderId === env.actor.stakeholderId ? "" : `, ${env.personName(draft.ownerStakeholderId)} is told`;
      toast.success(`Task ${draft.title.trim()} added to ${campaign.name}${owner}`);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{task ? task.title : "New task"}</DialogTitle>
          <DialogDescription>{campaign.name}</DialogDescription>
        </DialogHeader>
        {task && <TaskStatusBadge status={task.status} />}
        {task?.returned && (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
            Returned by {env.personName(task.returned.byStakeholderId)}: {task.returned.comment}
          </p>
        )}
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="exec-task-title" label="Task" error={errors.title}>
              <Input id="exec-task-title" value={draft.title} disabled={!editable} onChange={(e) => change({ title: e.target.value })} />
            </Field>
          </div>
          {ownerEditable ? (
            <PickList
              id="exec-task-owner"
              label="Owner"
              value={draft.ownerStakeholderId}
              error={errors.ownerStakeholderId}
              onChange={pickOwner}
              options={staff.map((s) => ({ value: s.id, label: s.name }))}
            />
          ) : (
            <ReadOnlyField label="Owner" value={env.personName(draft.ownerStakeholderId)} />
          )}
          {editable ? (
            <PickList
              id="exec-task-persona"
              label="Persona"
              value={draft.personaId || NONE}
              onChange={(value) => change({ personaId: value === NONE ? "" : value })}
              options={[{ value: NONE, label: "No one persona" }, ...env.personasFor(campaign.brandId).map((p) => ({ value: p.id, label: p.label }))]}
            />
          ) : (
            <ReadOnlyField label="Persona" value={personaLabel} />
          )}
          <Field id="exec-task-start" label="Start date" error={errors.startDate}>
            <Input id="exec-task-start" type="date" value={draft.startDate} disabled={!editable} onChange={(e) => change({ startDate: e.target.value })} />
          </Field>
          <Field id="exec-task-due" label="Due date" error={errors.dueDate}>
            <Input id="exec-task-due" type="date" value={draft.dueDate} disabled={!editable} onChange={(e) => change({ dueDate: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            {editable ? (
              <PickList
                id="exec-task-asset"
                label="Asset"
                hint="A task with an asset cannot be done until the asset is approved."
                value={draft.assetId || NONE}
                onChange={(value) => change({ assetId: value === NONE ? "" : value })}
                options={[{ value: NONE, label: "No asset" }, ...assets.map((a) => ({ value: a.id, label: a.filename }))]}
              />
            ) : (
              <ReadOnlyField label="Asset" value={assetLabel} />
            )}
          </div>
        </div>
        <Field label="Depends on" error={errors.dependsOn} hint="This task cannot be marked done until these are.">
          {siblings.length === 0 && <p className="text-xs text-muted-foreground">No other tasks on this campaign.</p>}
          <div className="max-h-40 space-y-1 overflow-y-auto">
            {siblings.map((other) => (
              <label key={other.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={draft.dependsOn.includes(other.id)}
                  disabled={!editable}
                  aria-label={`Depends on ${other.title}`}
                  onCheckedChange={(on) => change({ dependsOn: on === true ? [...draft.dependsOn, other.id] : draft.dependsOn.filter((id) => id !== other.id) })}
                />
                <span className="min-w-0 flex-1 truncate">{other.title}</span>
                <TaskStatusBadge status={other.status} />
              </label>
            ))}
          </div>
        </Field>
        {approvals.length > 0 && (
          <div className="space-y-1 border-t pt-2">
            <h3 className="text-sm font-medium">Approvals</h3>
            {approvals.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2 text-xs">
                <ApprovalBadge approval={a} />
                <span>{env.personName(a.approverStakeholderId)}</span>
                {a.comment && <span className="text-muted-foreground">{a.comment}</span>}
              </div>
            ))}
          </div>
        )}
        {history.length > 0 && (
          <div className="space-y-1 border-t pt-2">
            <h3 className="text-sm font-medium">Change log</h3>
            <ul className="space-y-0.5 text-xs text-muted-foreground" data-testid="task-history">
              {history.map((e) => <li key={e.id}>{e.from} to {e.to}, by {env.personName(e.actorStakeholderId)} ({e.via.toLowerCase()}){e.note ? `. ${e.note}` : ""}</li>)}
            </ul>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{editable ? "Cancel" : "Close"}</Button>
          {editable && <Button onClick={save}>Save task</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
