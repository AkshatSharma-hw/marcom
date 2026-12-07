/**
 * One stop record in full, with the program and the decision it belongs to.
 *
 * Read-only: the pencil in the grid is still the only way to change a record.
 * The budget released goes through the same access rule as the grid column, so
 * a reader who sees the mask there sees the mask here.
 */

import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Program, StopRecord } from "@/data/enterprise/loop";
import { fmtCurrency, fmtDate } from "@/lib/format";
import { canReachPath } from "@/lib/rbac";
import { Masked } from "./shared";
import type { Learning } from "./useLearning";

/* `Active` is the crisis word in the shared tone map, so a running program
   borrows a status of the right colour and keeps its own word. */
const PROGRAM_TONE: Record<Program["status"], string> = { Draft: "Draft", Active: "On track", Closed: "Archived" };

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function StopRecordSheet(props: {
  l: Learning;
  record: StopRecord;
  /** The program, when it is one the reader may see. */
  program: Program | undefined;
  onClose: () => void;
}) {
  const { l, record, program, onClose } = props;
  const decision = l.decisions.find((d) => d.id === record.decisionId);
  const evidenceIsLink = record.evidence.startsWith("/") && canReachPath(l.role, record.evidence);
  const canOpenPrograms = canReachPath(l.role, "/programs");

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="stop-record-detail">
        <SheetHeader>
          <SheetTitle>{program?.name ?? record.programId}: why it stopped</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{record.id}</span> · recorded {fmtDate(record.recordedOn)}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4 text-sm">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Fact label="Decision owner">{l.personName(record.decisionOwnerStakeholderId)}</Fact>
            <Fact label="Budget released">
              {l.access.budgetVisible ? <span className="tabular-nums">{fmtCurrency(record.budgetReleased)}</span> : <Masked />}
            </Fact>
          </dl>

          <section className="space-y-1">
            <h3 className="font-medium">Reason</h3>
            <p className="text-muted-foreground">{record.reason}</p>
          </section>

          <section className="space-y-1">
            <h3 className="font-medium">Evidence</h3>
            {evidenceIsLink ? (
              <Link to={record.evidence} className="text-info hover:underline">Open evidence</Link>
            ) : (
              <p className="text-muted-foreground">{record.evidence}</p>
            )}
          </section>

          <section className="space-y-2 rounded-md border p-3">
            <h3 className="font-medium">Linked records</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Fact label="Program">
                {program ? (
                  <span className="flex flex-wrap items-center gap-2">
                    {program.name}
                    <StatusBadge status={PROGRAM_TONE[program.status]}>{program.status}</StatusBadge>
                  </span>
                ) : (
                  record.programId
                )}
                <span className="block font-mono text-xs text-muted-foreground">{record.programId}</span>
              </Fact>
              <Fact label="Stop decision">
                {decision ? `Decided ${fmtDate(decision.decidedOn)} by ${l.personName(decision.ownerStakeholderId)}` : "Not found"}
                <span className="block font-mono text-xs text-muted-foreground">{record.decisionId}</span>
              </Fact>
            </dl>
            {decision && <p className="text-xs text-muted-foreground">Reason given at the decision: {decision.reason}</p>}
            {canOpenPrograms && (
              <Link to="/programs?tab=history" className="inline-block text-xs text-info hover:underline">
                Open the decision history
              </Link>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
