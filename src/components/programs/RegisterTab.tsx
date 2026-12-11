/** FR-9.2.01. The program register, with activation and close blocked by rule. */

import { HELD_CURRENCY } from "@/lib/money";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, FileText, Gavel, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Program } from "@/data/enterprise/loop";
import type { ReviewVerdict } from "@/data/enterprise/orgApproval";
import {
  activationBlockers, activationDecisionBlock, closeBlockers, decideActivation, requestActivation, fmtKpiValue, latestDecision, missingStopRecord, packConfidence,
  personaOf, programBudgetPosition, programKindOf, programsDueForReview, stopRecordPath,
} from "@/data/enterprise/programs";
import { fmtCurrency, fmtDateShort, plural } from "@/lib/format";
import { DataList, type Column } from "./DataList";
import { DecisionFeed, FeedCount } from "./DecisionFeed";
import { ProgramDialog } from "./ProgramDialog";
import { ProgramTimeline } from "./ProgramTimeline";
import { DecisionBadge, ProgramStatusBadge } from "./shared";
import type { ProgramsActions, ProgramsEnv } from "./useProgramsEnv";

type Layout = "grid" | "timeline";
const LAYOUTS: readonly { value: Layout; label: string }[] = [
  { value: "grid", label: "Grid" },
  { value: "timeline", label: "Timeline" },
];

function StopRecordLink({ programId }: { programId: string }) {
  return (
    <Link to={stopRecordPath(programId)} className="text-info underline">
      Create the stop record
    </Link>
  );
}

function ProgramSheet(props: {
  env: ProgramsEnv;
  actions: ProgramsActions;
  program: Program;
  onClose: () => void;
  onEdit: () => void;
}) {
  const { env, actions, program, onClose, onEdit } = props;
  const [confirming, setConfirming] = useState(false);
  const decisions = env.decisions.records;
  const stopRecords = env.stopRecords.records;
  const position = programBudgetPosition(program, env.pool.records);
  const latest = latestDecision(program.id, decisions);
  const editable = env.canEdit(program.brandId);
  const toActivate = activationBlockers(program);
  const toClose = closeBlockers(program, decisions, stopRecords);
  const blockers = program.status === "Draft" ? toActivate : program.status === "Active" ? toClose : [];
  const stopMissing = program.status === "Active" && missingStopRecord(program, decisions, stopRecords);

  /* Report R34: the CMO activates a program someone else owns; its owner asks the CMO. */
  const actor = { id: env.actorId, role: env.role };
  const mayActivate = activationDecisionBlock(program, actor) === null;
  const waiting = program.activation?.state === "Waiting";
  const [deciding, setDeciding] = useState<ReviewVerdict | null>(null);
  const decide = (verdict: ReviewVerdict, note: string) => {
    setDeciding(null);
    const result = decideActivation(program, verdict, actor, note);
    if (result.ok === false) return void toast.error(result.error);
    env.programs.updateIn(program.id, result.patch);
    toast.success(verdict === "Approved" ? `${program.name} is active` : verdict === "Rejected" ? `Activation of ${program.name} rejected` : `${program.name} sent back for changes`);
  };
  const askActivation = () => {
    const result = requestActivation(program, env.actorId);
    if (result.ok === false) return void toast.error(result.error);
    env.programs.updateIn(program.id, result.patch);
    toast.success(`Activation of ${program.name} sent to the CMO`);
  };

  const close = () => {
    setConfirming(false);
    if (closeBlockers(program, decisions, stopRecords).length > 0) return;
    env.programs.updateIn(program.id, { status: "Closed" });
    toast.success(`${program.name} is closed`);
  };

  /* The program's own status, and nothing it has not reached: a draft with
     blockers says how many stand between it and Active. */
  const ownDecisions = decisions.filter((d) => d.programId === program.id);
  const stage: WorkflowStep[] = [
    {
      id: "draft",
      label: "Draft",
      state: program.status === "Draft" ? "current" : "done",
      note: program.status === "Draft" && toActivate.length > 0 ? `${plural(toActivate.length, "item")} to settle before it can go live` : undefined,
    },
    {
      id: "active",
      label: "Active",
      state: program.status === "Active" ? "current" : program.status === "Closed" ? "done" : "upcoming",
      owner: env.personName(program.ownerStakeholderId),
      meta: latest ? `Latest decision: ${latest.decision.toLowerCase()}` : undefined,
    },
    {
      id: "closed",
      label: "Closed",
      state: program.status === "Closed" ? "done" : "upcoming",
      note: program.status === "Active" && toClose.length > 0 ? `${plural(toClose.length, "item")} to settle before it can close` : undefined,
    },
  ];

  const facts: [string, string][] = [
    ["Type", programKindOf(program, env.db.campaigns, env.edb)],
    ["Brand", env.brandName(program.brandId)],
    ["Owner", env.personName(program.ownerStakeholderId)],
    ["Review date", program.reviewDate ? fmtDateShort(program.reviewDate) : "Not set"],
    ["Approved budget", fmtCurrency(position.approved)],
    ["Current budget", fmtCurrency(position.current)],
  ];

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{program.name}</SheetTitle>
          <SheetDescription>{program.id}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-4 text-sm">
          <div className="flex items-center gap-2">
            <ProgramStatusBadge status={program.status} />
            {latest && <DecisionBadge decision={latest.decision} />}
          </div>
          <WorkflowPreview label="Program stage" steps={stage} className="rounded-md border p-3" />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          <div>
            <h3 className="mb-1 font-medium">Success criteria</h3>
            {program.criteria.length === 0 ? (
              <p className="text-xs text-muted-foreground">No criteria yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Measure</TableHead>
                      <TableHead className="text-right">Target</TableHead>
                      <TableHead className="text-right">Actual</TableHead>
                      <TableHead>Confidence</TableHead>
                      <TableHead>Source date</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {program.criteria.map((c) => {
                      const kpi = env.edb.kpiDefinitions.find((k) => k.id === c.kpiId);
                      const persona = personaOf(c, env.seed);
                      return (
                        <TableRow key={c.id}>
                          <TableCell>
                            {kpi?.name ?? c.kpiId}
                            {persona && <div className="text-xs text-muted-foreground">{env.personaName(persona)}</div>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{fmtKpiValue(c.target, kpi)}</TableCell>
                          <TableCell className="text-right tabular-nums">{c.actual === null ? "No result yet" : fmtKpiValue(c.actual, kpi)}</TableCell>
                          <TableCell>{packConfidence(c, program.brandId, env.tests.records)}</TableCell>
                          <TableCell className="whitespace-nowrap">{c.sourceDate ? fmtDateShort(c.sourceDate) : "None"}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="font-medium">Decision history</h3>
              <FeedCount total={ownDecisions.length} />
            </div>
            <DecisionFeed
              env={env}
              decisions={ownDecisions}
              showProgram={false}
              emptyText="No decision has been recorded for this program yet."
            />
          </div>

          {blockers.length > 0 && (
            <div role="alert" data-testid="program-blockers" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
              <p className="font-medium">{program.status === "Draft" ? "Cannot activate yet" : "Cannot close yet"}</p>
              <ul className="mt-1 list-disc pl-4">
                {blockers.map((b) => <li key={b}>{b}</li>)}
              </ul>
              {stopMissing && <p className="mt-1"><StopRecordLink programId={program.id} /></p>}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {editable && program.status !== "Closed" && (
              <Button variant="outline" size="sm" onClick={onEdit}>
                <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Edit
              </Button>
            )}
            {program.status === "Draft" && mayActivate && (
              <>
                <Button size="sm" disabled={toActivate.length > 0} onClick={() => setDeciding("Approved")}>Activate</Button>
                {waiting && <Button size="sm" variant="outline" onClick={() => setDeciding("Changes requested")}>Request changes</Button>}
                {waiting && <Button size="sm" variant="outline" onClick={() => setDeciding("Rejected")}>Reject</Button>}
              </>
            )}
            {editable && program.status === "Draft" && !mayActivate && !waiting && (
              <Button size="sm" disabled={toActivate.length > 0} onClick={askActivation}>Request activation</Button>
            )}
            {editable && program.status === "Active" && (
              <Button variant="outline" size="sm" disabled={toClose.length > 0} onClick={() => setConfirming(true)}>Close program</Button>
            )}
            {env.canDecide && program.status === "Active" && (
              <Button variant="outline" size="sm" onClick={() => { onClose(); actions.recordDecision(program.id); }}>
                <Gavel className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Record decision
              </Button>
            )}
            {program.criteria.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => { onClose(); actions.openPack(program.id); }}>
                <FileText className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Open review pack
              </Button>
            )}
          </div>
          {program.status === "Draft" && program.activation && (
            <p className="text-xs text-muted-foreground" data-testid="program-activation">
              {program.activation.state === "Waiting"
                ? `Activation waiting on the CMO, asked by ${env.personName(program.activation.requestedByStakeholderId)}.`
                : `Activation ${program.activation.state.toLowerCase()} by ${env.personName(program.activation.decidedByStakeholderId ?? "")}${program.activation.note ? `: ${program.activation.note}` : "."}`}
            </p>
          )}
          {!editable && (
            <p className="text-xs text-muted-foreground">
              You can view this program. Changes sit with the CMO, and with Campaign Managers and Brand Managers who hold this brand.
            </p>
          )}
        </div>

        <DecisionConfirm
          open={deciding !== null}
          verb={deciding === "Approved" ? "Activate" : deciding === "Rejected" ? "Reject" : "Request changes"}
          object={program.name}
          consequence={deciding === "Approved"
            ? `It goes live with a budget of ${fmtCurrency(program.budget)}, approved by you as CMO.`
            : "It stays a draft, and its owner reads your reason."}
          onCancel={() => setDeciding(null)}
          onConfirm={(note) => deciding && decide(deciding, note)}
        />
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Close {program.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                A closed program takes no more decisions or pool money, and this cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it open</AlertDialogCancel>
              <AlertDialogAction onClick={close}>Confirm close</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}

export function RegisterTab({ env, actions }: { env: ProgramsEnv; actions: ProgramsActions }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ program?: Program } | null>(null);
  const [layout, setLayout] = useState<Layout>("grid");
  const decisions = env.decisions.records;
  const stopRecords = env.stopRecords.records;
  const open = env.programs.records.find((p) => p.id === openId);
  const canAdd = env.db.brands.some((b) => env.canEdit(b.id));
  const currentBudget = (p: Program) => programBudgetPosition(p, env.pool.records).current;
  const latestKind = (p: Program) => latestDecision(p.id, decisions)?.decision ?? "";

  const columns: Column<Program>[] = [
    {
      key: "name",
      label: "Program",
      sort: (p) => p.name,
      csv: (p) => p.name,
      cell: (p) => (
        <div className="min-w-48">
          <button type="button" className="text-left font-medium text-info hover:underline" onClick={() => setOpenId(p.id)}>
            {p.name}
          </button>
          <div className="text-xs text-muted-foreground">{p.id}</div>
          {p.status === "Draft" && activationBlockers(p).length > 0 && (
            <p className="mt-1 text-xs text-destructive">Cannot activate: {activationBlockers(p).join(" ")}</p>
          )}
          {p.status === "Active" && missingStopRecord(p, decisions, stopRecords) && (
            <p className="mt-1 text-xs text-destructive">
              Cannot close: no stop record. <StopRecordLink programId={p.id} />
            </p>
          )}
        </div>
      ),
    },
    { key: "kind", label: "Type", sort: (p) => programKindOf(p, env.db.campaigns, env.edb), csv: (p) => programKindOf(p, env.db.campaigns, env.edb), cell: (p) => <Badge variant="outline" className="whitespace-nowrap font-normal">{programKindOf(p, env.db.campaigns, env.edb)}</Badge> },
    { key: "brand", label: "Brand", sort: (p) => env.brandName(p.brandId), csv: (p) => env.brandName(p.brandId), cell: (p) => env.brandName(p.brandId) },
    { key: "owner", label: "Owner", sort: (p) => env.personName(p.ownerStakeholderId), csv: (p) => env.personName(p.ownerStakeholderId), cell: (p) => env.personName(p.ownerStakeholderId) },
    { key: "criteria", label: "Criteria", right: true, sort: (p) => p.criteria.length, csv: (p) => p.criteria.length, cell: (p) => p.criteria.length },
    {
      key: "budget",
      label: "Budget",
      right: true,
      money: HELD_CURRENCY,
      sort: currentBudget,
      csv: currentBudget,
      cell: (p) => (
        <>
          {fmtCurrency(currentBudget(p))}
          {currentBudget(p) !== p.budget && (
            <span className="block whitespace-nowrap text-xs text-muted-foreground">Approved {fmtCurrency(p.budget)}</span>
          )}
        </>
      ),
    },
    { key: "review", label: "Review date", sort: (p) => p.reviewDate, csv: (p) => p.reviewDate, cell: (p) => <span className="whitespace-nowrap">{p.reviewDate ? fmtDateShort(p.reviewDate) : "Not set"}</span> },
    { key: "decision", label: "Latest decision", sort: latestKind, csv: latestKind, cell: (p) => { const kind = latestKind(p); return kind ? <DecisionBadge decision={kind} /> : <StatusBadge status="No data yet">None</StatusBadge>; } },
    { key: "status", label: "Status", sort: (p) => p.status, csv: (p) => p.status, cell: (p) => <ProgramStatusBadge status={p.status} /> },
    { key: "approved", label: "Approved budget", right: true, money: HELD_CURRENCY, sort: (p) => p.budget, csv: (p) => p.budget, cell: (p) => fmtCurrency(p.budget) },
  ];

  const add = (
    <Button size="sm" onClick={() => setDialog({})}>
      <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New program
    </Button>
  );

  const active = env.scopedPrograms.filter((p) => p.status === "Active").length;
  const due = programsDueForReview(env.scopedPrograms).length;

  return (
    <>
      {env.scopedPrograms.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <SectionHeading
            className="min-w-0 flex-1"
            icon={<ClipboardList />}
            title="Programs in scope"
            summary={`${plural(env.scopedPrograms.length, "program")} · ${active} active · ${due} due for review`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedToggle<Layout> label="Register layout" options={LAYOUTS} value={layout} onChange={setLayout} />
            {/* The grid carries this button in its own toolbar, which the timeline hides. */}
            {layout === "timeline" && canAdd && add}
          </div>
        </div>
      )}
      {layout === "timeline" && env.scopedPrograms.length > 0 && <ProgramTimeline env={env} />}
      <div hidden={layout === "timeline" && env.scopedPrograms.length > 0}>
      <DataList
        id="register"
        rows={env.scopedPrograms}
        columns={columns}
        text={(p) => `${p.id} ${p.name} ${env.brandName(p.brandId)} ${env.personName(p.ownerStakeholderId)}`}
        statusOf={(p) => p.status}
        statusLabel="statuses"
        defaultHidden={["approved"]}
        actions={canAdd ? add : undefined}
        empty={
          <EmptyState
            icon={ClipboardList}
            title="No programs in this scope"
            hint="The register holds each program's criteria, review date, owner, budget and status."
            actionSlot={canAdd ? add : undefined}
          />
        }
      />
      </div>
      {open && (
        <ProgramSheet
          env={env}
          actions={actions}
          program={open}
          onClose={() => setOpenId(null)}
          onEdit={() => { setOpenId(null); setDialog({ program: open }); }}
        />
      )}
      {dialog && <ProgramDialog env={env} program={dialog.program} onClose={() => setDialog(null)} />}
    </>
  );
}
