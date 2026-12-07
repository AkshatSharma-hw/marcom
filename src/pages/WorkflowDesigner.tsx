import { useMemo, useState } from "react";
import {
  ArrowRight, Bot, ChevronRight, GitBranch, History, Pencil, Route, Save, Workflow as WorkflowIcon, X,
} from "lucide-react";
import { toast } from "sonner";
import { getSeedDB } from "@/data/seed";
import type { AppRole, Workflow, WorkflowStage } from "@/data/types";
import { fmtDate, plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import {
  WORKFLOW_APPROVERS_LABEL, WORKFLOW_CHANGE_COLLECTION, awaitingLabel, lineageIdOf, proposeWorkflowChange,
  stageSlaProblem, versionLabel, waitingChangeOf, type WorkflowChange,
} from "@/data/enterprise/workflowChange";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";

/** The one role vocabulary — all 11 AppRoles, selectable as stage assignees. */
const APP_ROLES: AppRole[] = [
  "CMO",
  "Campaign Manager",
  "Corporate Comms Manager",
  "Content Manager",
  "Brand Manager",
  "PR Manager",
  "Internal Comms Manager",
  "Legal/Compliance Reviewer",
  "Executive",
  "Agency User",
  "Platform Admin",
];

type Automation = WorkflowStage["automation"];

const AUTOMATION_LABEL: Record<string, string> = {
  "brand-ai": "Brand AI",
  "compliance-ai": "Compliance AI",
};

/** Editable slice of a stage — structure (add/remove/reorder) is read-only this increment. */
interface StageDraft {
  slaHours: number;
  assigneeRole: AppRole;
  automation: Automation;
}

/**
 * A workflow's overall SLA is the sum of its stage SLAs, never a separate
 * ceiling. The chain is sequential, so the definition can be no faster than the
 * stages it is made of — the seed packs state the same rule in words
 * (`packs/lifesciences.ts` MLR_WORKFLOW: "slaHours is the sum of the four stage
 * SLAs … not a separate ceiling"). The default pack's stored `Workflow.slaHours`
 * predates that rule and understates it (WF-001 says 24h over 2+24+24=50h), so
 * the header derives the figure rather than printing the stored one, and
 * publishing writes the derived figure onto the new version.
 */
function slaTotalOf(hours: number[]): number {
  return hours.reduce((sum, h) => sum + h, 0);
}

/** Hours as a compact label — whole numbers stay whole, halves keep one place. */
function fmtHours(hours: number): string {
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
}

const NO_CHANGES: WorkflowChange[] = [];

function WorkflowDesignerCore({ embedded = false }: { embedded?: boolean }) {
  const workflows = useHeldCollection<Workflow>("workflows", getSeedDB().workflows);
  const stages = useHeldCollection<WorkflowStage>("workflowStages", getSeedDB().workflowStages);
  /* ADMIN-003: Publish stores a proposal here. The workflow moves when the CMO or a VP
     approves it on the approvals page. */
  const changes = useCollection<WorkflowChange>(WORKFLOW_CHANGE_COLLECTION, NO_CHANGES);
  const { role } = useRole();
  const db = useLiveDB();
  const raisedBy = db.stakeholders.find((s) => s.role === role)?.id ?? "";

  // Published workflows are immutable — a lineage is every version sharing a name.
  const lineages = useMemo(() => {
    const byName = new Map<string, Workflow[]>();
    for (const wf of workflows.records) {
      const list = byName.get(wf.name) ?? [];
      list.push(wf);
      byName.set(wf.name, list);
    }
    for (const list of byName.values()) list.sort((a, b) => b.version - a.version);
    return byName;
  }, [workflows.records]);

  const lineageNames = useMemo(() => [...lineages.keys()], [lineages]);

  const [selectedName, setSelectedName] = useState<string | null>(
    lineageNames[0] ?? null,
  );
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, StageDraft>>({});
  /* Which version the route preview draws. View state only: null follows the
     current version, so a fresh publish is what the preview shows next. */
  const [previewId, setPreviewId] = useState<string | null>(null);

  const versions = selectedName ? lineages.get(selectedName) ?? [] : [];
  const current = versions[0]; // latest published version of the lineage
  const previewed = versions.find((v) => v.id === previewId) ?? current;
  /* One id across versions: "WF-001 v2", whatever row the store keeps v2 under. */
  const lineageId = lineageIdOf(versions);
  const pending = waitingChangeOf(changes.records, lineageId);

  const stagesOf = useMemo(() => {
    const byId = new Map(stages.records.map((s) => [s.id, s]));
    return (wf: Workflow | undefined): WorkflowStage[] =>
      (wf?.stageIds ?? [])
        .map((id) => byId.get(id))
        .filter((s): s is WorkflowStage => s !== undefined)
        .sort((a, b) => a.order - b.order);
  }, [stages.records]);

  const currentStages = useMemo(() => stagesOf(current), [current, stagesOf]);
  const previewStages = useMemo(() => stagesOf(previewed), [previewed, stagesOf]);

  /* A version's SLA is summed from its own stages for the same reason the
     header's is: the stored figure on older rows understates the chain. */
  const publishedSla = (wf: Workflow): number => slaTotalOf(stagesOf(wf).map((s) => s.slaHours));

  /* Derived, so editing a stage SLA moves the headline immediately instead of
     leaving a number on screen that no stage could deliver. */
  const slaTotal = useMemo(
    () =>
      slaTotalOf(
        currentStages.map((s) => (editing ? drafts[s.id]?.slaHours ?? s.slaHours : s.slaHours)),
      ),
    [currentStages, drafts, editing],
  );

  /* Publishing an identical version is noise in an append-only history, so the
     button waits for an actual change to one of the three editable fields. */
  const dirty = useMemo(
    () =>
      editing &&
      currentStages.some((s) => {
        const d = drafts[s.id];
        if (!d) return false;
        return (
          d.slaHours !== s.slaHours ||
          d.assigneeRole !== s.assigneeRole ||
          d.automation !== (s.automation ?? null)
        );
      }),
    [editing, currentStages, drafts],
  );

  /* The same check the proposal runs, so the line on screen and the refusal agree. */
  const slaProblem = editing ? stageSlaProblem(currentStages, drafts) : null;

  /* The preview follows an open edit of the current version, so the route on
     screen is the one Publish would write. A definition has no position of its
     own, so every step is drawn as not yet reached. */
  const followsDraft = editing && previewed !== undefined && previewed.id === current?.id;
  const routeSteps: WorkflowStep[] = previewStages.map((stage) => {
    const draft = followsDraft ? drafts[stage.id] : undefined;
    return {
      id: stage.id,
      label: stage.name,
      state: "upcoming",
      owner: draft?.assigneeRole ?? stage.assigneeRole,
      meta: `SLA ${fmtHours(draft?.slaHours ?? stage.slaHours)}h`,
      note: stage.mode === "parallel-group" ? "Parallel group" : undefined,
    };
  });
  const routeSla = followsDraft ? slaTotal : previewed ? publishedSla(previewed) : 0;

  const selectLineage = (name: string): void => {
    setSelectedName(name);
    setEditing(false);
    setDrafts({});
    setPreviewId(null);
  };

  const startEdit = (): void => {
    const next: Record<string, StageDraft> = {};
    for (const s of currentStages) {
      next[s.id] = {
        slaHours: s.slaHours,
        assigneeRole: s.assigneeRole,
        automation: s.automation ?? null,
      };
    }
    setDrafts(next);
    setEditing(true);
  };

  const cancelEdit = (): void => {
    setEditing(false);
    setDrafts({});
  };

  const patchDraft = (stageId: string, patch: Partial<StageDraft>): void =>
    setDrafts((d) => ({ ...d, [stageId]: { ...d[stageId], ...patch } }));

  /**
   * Publishing never mutates the prior record, and never happens on one person's say
   * (ADMIN-003): it stores the edit as a proposal. When the CMO or a VP approves it on
   * the approvals page, `buildWorkflowVersion` writes new WorkflowStage rows and a new
   * Workflow row with version + 1. In-flight Approvals stay pinned to the stage ids of
   * the version they started on (BLUEPRINT Part 9: versioned definitions, append-only
   * history).
   */
  const publishNewVersion = (): void => {
    const outcome = proposeWorkflowChange({
      versions, stages: currentStages, drafts, changes: changes.records, raisedBy, at: DEMO_NOW_ISO,
    });
    if (outcome.ok === false) return void toast.error(outcome.error);
    changes.createIn(outcome.change, "WFC-");
    setEditing(false);
    setDrafts({});
    setPreviewId(null);
    toast.info(`v${outcome.change.toVersion} sent for approval. Nothing changes until the ${WORKFLOW_APPROVERS_LABEL} approves it.`, {
      description: outcome.change.summary,
    });
  };

  const headerActions = current && (
    editing ? (
      <>
        <Button size="sm" variant="outline" onClick={cancelEdit}>
          <X className="mr-1 h-3.5 w-3.5" />
          Cancel
        </Button>
        <Button
          size="sm"
          onClick={publishNewVersion}
          disabled={!dirty || slaProblem !== null}
          aria-describedby={slaProblem ? "workflow-sla-problem" : undefined}
        >
          <Save className="mr-1 h-3.5 w-3.5" />
          Publish v{current.version + 1}
        </Button>
      </>
    ) : (
      <Button
        size="sm"
        variant="outline"
        onClick={startEdit}
        disabled={pending !== undefined}
        aria-describedby={pending ? "workflow-pending" : undefined}
      >
        <Pencil className="mr-1 h-3.5 w-3.5" />
        Edit
      </Button>
    )
  );

  return (
    <div className={embedded ? "space-y-4" : "space-y-4 p-6"}>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Versioned lifecycle definitions — published workflows are immutable; edits
            publish a new version
          </p>
          {headerActions && (
            <div className="flex shrink-0 items-center gap-2">{headerActions}</div>
          )}
        </div>
      ) : (
        <PageHeader
          title="Workflow designer"
          description="Versioned lifecycle definitions — published workflows are immutable; edits publish a new version"
          actions={headerActions}
        />
      )}

      <div className="grid gap-3 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* ------------------------------------------------ Workflow list */}
        <Card className="h-fit">
          <CardHeading
            title="Workflows"
            description="One entry per lifecycle, at its latest version."
            right={
              <>
                <CountChip className="shrink-0">{plural(lineageNames.length, "definition")}</CountChip>
              </>
            }
            className="pb-2"
          />
          <CardContent className="space-y-1 p-2 pt-0">
            {lineageNames.map((name) => {
              const latest = lineages.get(name)?.[0];
              if (!latest) return null;
              const active = name === selectedName;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => selectLineage(name)}
                  aria-pressed={active}
                  className={cn(
                    "w-full rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary/40 bg-primary/5"
                      : "border-transparent hover:bg-muted/60",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <WorkflowIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate text-sm font-medium">{name}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal">
                      {latest.appliesTo}
                    </Badge>
                    <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal">
                      v{latest.version}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      {latest.stageIds.length} stages
                    </span>
                  </div>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {/* ------------------------------------------------ Stage stepper */}
        <div className="min-w-0 space-y-4">
          {!current ? (
            <EmptyState
              icon={WorkflowIcon}
              title="No workflow selected"
              hint="Pick a lifecycle definition on the left to inspect its stages."
            />
          ) : (
            <>
              <Card>
                <CardHeading
                  title={<>{current.name}</>}
                  beside={
                    <>
                      <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal">
                        applies to {current.appliesTo}
                      </Badge>
                      <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal">
                        v{current.version} · current
                      </Badge>
                      {editing && (
                        <Badge className="h-5 px-1.5 text-[10px] font-normal">
                          editing → will publish v{current.version + 1}
                        </Badge>
                      )}
                      {pending && (
                        <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal">
                          v{pending.toVersion} · {awaitingLabel()}
                        </Badge>
                      )}
                    </>
                  }
                  description={
                    <>
                      Stage structure is locked for published definitions — SLA, assignee role and
                      automation are editable. Overall SLA {fmtHours(slaTotal)}h — the sum of
                      the {currentStages.length} stage SLAs below.
                    </>
                  }
                />
                <CardContent>
                  {pending && (
                    <p id="workflow-pending" className="mb-3 rounded-md border p-2 text-xs text-muted-foreground" data-testid="workflow-pending">
                      {awaitingLabel()}: {pending.summary}. v{current.version} stays current until then.
                    </p>
                  )}
                  {slaProblem && (
                    <p id="workflow-sla-problem" role="alert" className="mb-3 text-xs text-destructive" data-testid="workflow-sla-problem">
                      {slaProblem}
                    </p>
                  )}
                  <div className="flex items-stretch gap-2 overflow-x-auto pb-2">
                    {currentStages.map((stage, i) => {
                      const draft = drafts[stage.id];
                      const automation = editing
                        ? draft?.automation ?? null
                        : stage.automation ?? null;
                      return (
                        <div key={stage.id} className="flex items-center gap-2">
                          <div
                            className={cn(
                              "w-56 shrink-0 rounded-lg border bg-card p-3",
                              stage.mode === "parallel-group" && "border-dashed",
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-xs font-medium leading-snug">
                                <span className="mr-1.5 text-muted-foreground">{stage.order}.</span>
                                {stage.name}
                              </div>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-1">
                              {automation && (
                                <Badge variant="secondary" className="h-5 gap-1 px-1.5 text-[10px] font-normal">
                                  <Bot className="h-3 w-3" />
                                  {AUTOMATION_LABEL[automation]}
                                </Badge>
                              )}
                              {stage.mode === "parallel-group" && (
                                <Badge variant="outline" className="h-5 gap-1 px-1.5 text-[10px] font-normal">
                                  <GitBranch className="h-3 w-3" />
                                  Parallel group
                                </Badge>
                              )}
                            </div>

                            {editing && draft ? (
                              <div className="mt-3 space-y-2">
                                <div>
                                  <Label
                                    htmlFor={`stage-${stage.id}-assignee`}
                                    className="text-[10px] text-muted-foreground"
                                  >
                                    Assignee role
                                  </Label>
                                  <Select
                                    value={draft.assigneeRole}
                                    onValueChange={(v) =>
                                      patchDraft(stage.id, { assigneeRole: v as AppRole })
                                    }
                                  >
                                    <SelectTrigger
                                      id={`stage-${stage.id}-assignee`}
                                      className="h-7 text-xs"
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {APP_ROLES.map((r) => (
                                        <SelectItem key={r} value={r} className="text-xs">
                                          {r}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div>
                                  <Label
                                    htmlFor={`stage-${stage.id}-sla`}
                                    className="text-[10px] text-muted-foreground"
                                  >
                                    SLA hours
                                  </Label>
                                  <Input
                                    id={`stage-${stage.id}-sla`}
                                    type="number"
                                    min={1}
                                    className="h-7 text-xs"
                                    value={draft.slaHours}
                                    aria-invalid={
                                      draft.slaHours !== stage.slaHours && !(draft.slaHours >= 1)
                                        ? true
                                        : undefined
                                    }
                                    /* What is typed is kept, so a zero is refused on
                                       screen instead of quietly becoming an hour. */
                                    onChange={(e) =>
                                      patchDraft(stage.id, {
                                        slaHours: parseInt(e.target.value, 10) || 0,
                                      })
                                    }
                                  />
                                </div>
                                <div>
                                  <Label
                                    htmlFor={`stage-${stage.id}-automation`}
                                    className="text-[10px] text-muted-foreground"
                                  >
                                    Automation
                                  </Label>
                                  <Select
                                    value={draft.automation ?? "none"}
                                    onValueChange={(v) =>
                                      patchDraft(stage.id, {
                                        automation:
                                          v === "none" ? null : (v as Automation),
                                      })
                                    }
                                  >
                                    <SelectTrigger
                                      id={`stage-${stage.id}-automation`}
                                      className="h-7 text-xs"
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="none" className="text-xs">
                                        None (manual stage)
                                      </SelectItem>
                                      <SelectItem value="brand-ai" className="text-xs">
                                        Brand AI
                                      </SelectItem>
                                      <SelectItem value="compliance-ai" className="text-xs">
                                        Compliance AI
                                      </SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            ) : (
                              <div className="mt-3 space-y-1 text-[11px] text-muted-foreground">
                                <div>
                                  Assignee: <span className="text-foreground">{stage.assigneeRole}</span>
                                </div>
                                <div>
                                  SLA: <span className="tabular-nums text-foreground">{stage.slaHours}h</span>
                                </div>
                              </div>
                            )}
                          </div>
                          {i < currentStages.length - 1 && (
                            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {/* ------------------------------------------ Route preview */}
              {previewed && (
                <Card data-testid="workflow-route">
                  <CardHeading
                    title="Route preview"
                    icon={<Route />}
                    beside={
                      <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal">
                        v{previewed.version}
                      </Badge>
                    }
                    description={
                      followsDraft
                        ? `The route v${previewed.version + 1} would publish: each stage in order, with its assignee role and SLA as edited above.`
                        : "Each stage in order, with its assignee role and SLA. Read-only: pick a version in the history below to see the route it defined."
                    }
                    right={
                      <CountChip className="shrink-0">
                        {plural(previewStages.length, "stage")} · {fmtHours(routeSla)}h SLA
                      </CountChip>
                    }
                  />
                  <CardContent className="pt-0">
                    {routeSteps.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        No stages are on record for this version.
                      </p>
                    ) : (
                      <WorkflowPreview
                        steps={routeSteps}
                        label={`Route of ${previewed.name}, version ${previewed.version}`}
                      />
                    )}
                  </CardContent>
                </Card>
              )}

              {/* ------------------------------------------ Version history */}
              <Card>
                <CardHeading
                  title="Version history"
                  icon={<History />}
                  description="Every published version of this workflow, newest first. Preview one to draw its route above."
                  right={<CountChip className="shrink-0">{plural(versions.length, "version")}</CountChip>}
                  className="pb-2"
                />
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="h-9 text-xs">Version</TableHead>
                        <TableHead className="h-9 text-xs">Workflow</TableHead>
                        <TableHead className="h-9 text-right text-xs">Stages</TableHead>
                        <TableHead className="h-9 whitespace-nowrap text-right text-xs">Overall SLA</TableHead>
                        <TableHead className="h-9 text-xs">Published</TableHead>
                        <TableHead className="h-9 text-xs">Status</TableHead>
                        <TableHead className="h-9 text-xs">Use</TableHead>
                        <TableHead className="h-9 w-28">
                          <span className="sr-only">Route</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {versions.map((v, i) => {
                        const shown = v.id === previewed?.id;
                        return (
                          <TableRow key={v.id} data-state={shown ? "selected" : undefined}>
                            <TableCell className="py-2">
                              <Badge
                                variant={i === 0 ? "default" : "secondary"}
                                className="h-5 px-1.5 text-[10px] font-normal"
                              >
                                v{v.version}
                              </Badge>
                            </TableCell>
                            <TableCell className="py-2 font-mono text-xs text-muted-foreground">{versionLabel(lineageId, v.version)}</TableCell>
                            {/* The unit and the verb stay in the cell for a screen
                                reader, which meets it without the column header. */}
                            <TableCell className="py-2 text-right tabular-nums">
                              {v.stageIds.length}
                              <span className="sr-only"> stages</span>
                            </TableCell>
                            <TableCell className="py-2 text-right tabular-nums">{fmtHours(publishedSla(v))}h</TableCell>
                            <TableCell className="whitespace-nowrap py-2 text-xs">
                              <span className="sr-only">published </span>
                              {fmtDate(v.createdAt)}
                            </TableCell>
                            <TableCell className="py-2">
                              {/* The shared tone map has no word for a version, so it
                                  borrows the live and archived tones and keeps its own label. */}
                              <StatusBadge status={i === 0 ? "Live" : "Archived"}>
                                {i === 0 ? "Current" : "Pinned"}
                              </StatusBadge>
                            </TableCell>
                            {/* Narrow enough to wrap: at 14rem this column pushed the Preview
                                button off the right edge of the card at 1440px. */}
                            <TableCell className="min-w-[9rem] py-2 text-[11px] text-muted-foreground">
                              {i === 0
                                ? "Current — the latest published version"
                                : "Pinned to in-flight items that started on it"}
                            </TableCell>
                            <TableCell className="py-2 text-right">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                aria-pressed={shown}
                                aria-label={`Preview the route of v${v.version}`}
                                onClick={() => setPreviewId(v.id)}
                              >
                                {shown ? "Shown" : "Preview"}
                                <ChevronRight className="ml-0.5 h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Embedded variant for the Administration page — same designer, no PageHeader
 * or outer page padding (the host page owns those).
 */
export function WorkflowDesignerPanel() {
  return <WorkflowDesignerCore embedded />;
}

/** Standalone page — full PageHeader + page padding. */
export default function WorkflowDesigner() {
  return <WorkflowDesignerCore />;
}
