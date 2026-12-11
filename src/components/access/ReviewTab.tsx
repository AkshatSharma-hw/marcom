/**
 * FR-X4.05. The quarterly review: each manager confirms or removes their team's access,
 * and the deadline bites. A manager sees their team, and those who run access see all.
 */

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { useState } from "react";
import { CircleCheck, ClipboardCheck, Hourglass, ShieldOff } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { DefinedTile } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  ACCESS_JOBS_REFUSAL, REVIEW_DEADLINE, REVIEW_QUARTER, canDecideLine, canRemoveOffCycle, type ReviewLine,
} from "@/data/enterprise/accessReview";
import { fmtDateShort } from "@/lib/format";
import { useRole } from "@/lib/rbac";
import { viewOnlyLine } from "@/lib/viewAs";
import type { AccessEnv } from "./useAccessEnv";

const DECISION_TONE: Record<ReviewLine["decision"], string> = { Pending: "Pending", Confirmed: "On track", Removed: "Blocked" };

type DecisionFilter = "all" | ReviewLine["decision"];

export function ReviewTab({ env }: { env: AccessEnv }) {
  const [confirming, setConfirming] = useState<ReviewLine | null>(null);
  const [removingConfirmed, setRemovingConfirmed] = useState<ReviewLine | null>(null);
  /* Which decision card is chosen. View state only: it narrows the rows handed to the list. */
  const [decision, setDecision] = useState<DecisionFilter>("all");
  const rows = decision === "all" ? env.reviewLines : env.reviewLines.filter((l) => l.decision === decision);
  const pending = env.reviewLines.filter((l) => l.decision === "Pending");
  const removed = env.reviewLines.filter((l) => l.decision === "Removed");
  /* ACCESS-001: a view as someone else offers no Confirm or Remove. */
  const { viewingAs } = useRole();

  const columns: Column<ReviewLine>[] = [
    { key: "name", label: "Person", cell: (l) => <span className="font-medium">{env.personName(l.userId)}</span>, sort: (l) => env.personName(l.userId), csv: (l) => env.personName(l.userId) },
    { key: "role", label: "Role", cell: (l) => l.role, sort: (l) => l.role, csv: (l) => l.role },
    { key: "login", label: "Last login", cell: (l) => fmtDateShort(l.lastLogin), sort: (l) => l.lastLogin, csv: (l) => l.lastLogin },
    { key: "owner", label: "Owner", cell: (l) => env.personName(l.ownerId), sort: (l) => env.personName(l.ownerId), csv: (l) => env.personName(l.ownerId) },
    {
      key: "decision",
      label: "Decision",
      cell: (l) => (
        <div className="space-y-0.5">
          <StatusBadge status={DECISION_TONE[l.decision]}>{l.byDeadline ? "Removed at deadline" : l.decision}</StatusBadge>
          {/* ACCESS-002: the reason the owner gave stays on the line. */}
          {l.decisionReason && <p className="text-xs text-muted-foreground">Reason: {l.decisionReason}</p>}
        </div>
      ),
      sort: (l) => l.decision,
      csv: (l) => `${l.byDeadline ? "Removed at deadline" : l.decision}${l.decisionReason ? `: ${l.decisionReason}` : ""}`,
    },
    {
      key: "actions",
      label: "Actions",
      cell: (l) =>
        canDecideLine(l, env.userId, env.role) && viewingAs ? (
          <span className="text-xs text-muted-foreground">{viewOnlyLine(viewingAs.name)}</span>
        ) : canDecideLine(l, env.userId, env.role) ? (
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => env.confirmLine(l)}>Confirm {env.personName(l.userId)}</Button>
            <Button size="sm" variant="outline" onClick={() => setConfirming(l)}>Remove {env.personName(l.userId)}</Button>
          </div>
        ) : l.decision === "Removed" && env.canRegrant && !viewingAs && env.isRemoved(l.userId) ? (
          /* U-69: the removal says "A Platform Admin can re-grant", so the line offers it. */
          <Button size="sm" variant="outline" onClick={() => env.regrant(l.userId)}>Re-grant {env.personName(l.userId)}</Button>
        ) : canRemoveOffCycle(l, env.userId, env.role) && !viewingAs ? (
          /* Report R18: confirmed access can still be removed before the next review. */
          <Button size="sm" variant="outline" onClick={() => setRemovingConfirmed(l)}>Remove {env.personName(l.userId)} off-cycle</Button>
        ) : null,
    },
  ];

  const target = confirming;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <DefinedTile label="Awaiting an owner" value={pending.length} definition="People whose access no owner has confirmed or removed this quarter." source="Access review" />
        <DefinedTile label="Removed" value={removed.length} definition="Lines an owner removed, or the deadline lapsed." source="Access review" />
        <DefinedTile label="Deadline" value={fmtDateShort(REVIEW_DEADLINE)} definition={`The ${REVIEW_QUARTER} review closes on this date. Anything unconfirmed then is removed.`} source="Access review" />
      </div>
      {/* ACCESS-012: the deadline removes other people's access, so only the Platform Admin runs it. */}
      {/* ADMIN-002: the deadline itself is run from Administration > Demo controls. */}
      {env.runsJobs ? (
        <p className="text-xs text-muted-foreground">
          Every line in the {REVIEW_QUARTER} review. You run the deadline from Administration, Demo controls; each person removed, and their line owner, is told.
        </p>
      ) : env.runsAccess ? (
        <p className="text-xs text-muted-foreground">
          Every line in the {REVIEW_QUARTER} review, read-only. {ACCESS_JOBS_REFUSAL} Each person removed at the deadline, and their line owner, is told.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          These are the people who report to you. Confirm or remove each one before the deadline. Anything left unconfirmed is removed.
        </p>
      )}
      {/* ACCESS-003: what the reader's own reports removed in their reviews. */}
      {env.removedByReports.length > 0 && (
        <div className="rounded-md border p-3 text-sm" data-testid="removed-by-reports">
          <p className="font-medium">Removed by your reports: {env.removedByReports.length}</p>
          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            {env.removedByReports.map((l) => (
              <li key={l.id}>
                {env.personName(l.userId)}, removed by {env.personName(l.decidedBy ?? "")}
                {l.decidedOn ? ` on ${fmtDateShort(l.decidedOn)}` : ""}
                {l.decisionReason ? `: ${l.decisionReason}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      {env.reviewLines.length > 0 && (
        <div className="space-y-2">
          <StatusFilterCards<DecisionFilter>
            label="Filter review lines by decision"
            value={decision}
            onChange={setDecision}
            options={[
              { value: "all", label: "All lines", count: env.reviewLines.length, icon: <ClipboardCheck /> },
              { value: "Pending", label: "Pending", count: pending.length, tone: "warning", icon: <Hourglass /> },
              { value: "Confirmed", label: "Confirmed", count: env.reviewLines.length - pending.length - removed.length, tone: "success", icon: <CircleCheck /> },
              { value: "Removed", label: "Removed", count: removed.length, tone: "destructive", icon: <ShieldOff /> },
            ]}
          />
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {rows.length} of {env.reviewLines.length} lines in the {REVIEW_QUARTER} review.
          </p>
        </div>
      )}
      {env.reviewLines.length > 0 && rows.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No line has this decision.{" "}
          <button type="button" className="text-info hover:underline" onClick={() => setDecision("all")}>
            Show all lines
          </button>
        </p>
      ) : (
        <DataList
          id="access-review"
          rows={rows}
          outside={{ total: env.reviewLines.length, active: decision !== "all", onClear: () => setDecision("all") }}
          columns={columns}
          text={(l) => `${env.personName(l.userId)} ${l.role}`}
          statusOf={(l) => l.decision}
          statusLabel="decisions"
          empty={<EmptyState icon={ClipboardCheck} title="No review open" hint="The quarterly review lists each person, their role and their last login." />}
        />
      )}

      {/* XC-004: removing someone's access is confirmed with a reason, kept on the review line. */}
      {target && (
        <DecisionConfirm
          open={confirming !== null}
          verb="Remove"
          object={`${env.personName(target.userId)}'s access`}
          title={`Remove access for ${env.personName(target.userId)}?`}
          reasonLabel="Reason for removing (required)"
          consequence="All their grants go now, and they see an access-removed state rather than data. A Platform Admin can re-grant."
          onConfirm={(reason) => {
            env.removeLine(target, reason);
            setConfirming(null);
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
      {removingConfirmed && (
        <DecisionConfirm
          open
          verb="Remove"
          object={`${env.personName(removingConfirmed.userId)}'s access`}
          title={`Remove confirmed access for ${env.personName(removingConfirmed.userId)}?`}
          reasonLabel="Reason for removing before the next review (required)"
          consequence="Their access was confirmed this quarter. All their grants go now, the line reads Removed with your reason, and they are told."
          onConfirm={(reason) => {
            if (env.removeConfirmedLine(removingConfirmed, reason)) setRemovingConfirmed(null);
          }}
          onCancel={() => setRemovingConfirmed(null)}
        />
      )}
    </div>
  );
}
