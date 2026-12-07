/** FR-X4.06. The Workday feed. Nothing connects to Workday, so the feed and the job are simulated. */

import { useState } from "react";
import { ChevronRight, CircleCheck, Inbox, RefreshCw, Workflow } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { ACCESS_JOBS_REFUSAL, SYNC_WINDOW_MINUTES, syncDueBy, type RoleChange } from "@/data/enterprise/accessReview";
import { fmtStamp, plural } from "@/lib/format";
import { RoleChangeSheet } from "./RoleChangeSheet";
import type { AccessEnv } from "./useAccessEnv";

type StatusFilter = "all" | RoleChange["status"];

const STATUS_TONE: Record<RoleChange["status"], string> = { Pending: "Pending", Synced: "Queued", Applied: "On track" };
const STATUS_TEXT: Record<RoleChange["status"], string> = {
  Pending: "In the feed",
  Synced: "Synced, waits for next login",
  Applied: "Applied at login",
};

export function RoleChangesTab({ env }: { env: AccessEnv }) {
  /* View state only: which status card is chosen, and which change's detail is open. */
  const [status, setStatus] = useState<StatusFilter>("all");
  const [detailId, setDetailId] = useState<string | null>(null);
  const countOf = (s: RoleChange["status"]) => env.changes.filter((c) => c.status === s).length;
  const rows = status === "all" ? env.changes : env.changes.filter((c) => c.status === status);
  const detail = env.changes.find((c) => c.id === detailId);
  const columns: Column<RoleChange>[] = [
    { key: "person", label: "Person", cell: (c) => <span className="font-medium">{env.personName(c.userId)}</span>, sort: (c) => env.personName(c.userId), csv: (c) => env.personName(c.userId) },
    { key: "summary", label: "Change", cell: (c) => c.summary, csv: (c) => c.summary },
    { key: "received", label: "Received", cell: (c) => fmtStamp(c.receivedAt), sort: (c) => c.receivedAt, csv: (c) => c.receivedAt },
    { key: "due", label: "Lands in app by", cell: (c) => fmtStamp(syncDueBy(c)), csv: (c) => syncDueBy(c) },
    { key: "status", label: "Status", cell: (c) => <StatusBadge status={STATUS_TONE[c.status]}>{STATUS_TEXT[c.status]}</StatusBadge>, sort: (c) => c.status, csv: (c) => STATUS_TEXT[c.status] },
    {
      key: "open",
      label: "Open",
      cell: (c) => (
        <button
          type="button"
          aria-label={`Open ${c.id}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setDetailId(c.id)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm">
        <SimulatedChip>Simulated Workday feed</SimulatedChip>
        <ExternalDataLabel feed="x4-role-changes" />
        <span className="min-w-0 flex-1 text-muted-foreground">
          The hourly job lands a change in app within {SYNC_WINDOW_MINUTES} minutes. It then takes effect at that person's next login: the next time this identity is switched in, or the app reloads with it signed in. A session in progress keeps what it had until then.
        </span>
        {/* ACCESS-012: the sync moves people's access, so only the Platform Admin runs it. */}
        {env.runsJobs ? (
          <span className="text-xs text-muted-foreground">You run the sync from Administration, Demo controls.</span>
        ) : (
          <span className="text-xs text-muted-foreground">{ACCESS_JOBS_REFUSAL}</span>
        )}
      </div>
      {env.changes.length > 0 && (
        <div className="space-y-2">
          {/* The cards carry the short form of each status; the pill in the row keeps the full one. */}
          <StatusFilterCards<StatusFilter>
            label="Filter role changes by status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "All changes", count: env.changes.length, icon: <Workflow /> },
              { value: "Pending", label: "In the feed", count: countOf("Pending"), icon: <Inbox /> },
              { value: "Synced", label: "Synced", count: countOf("Synced"), tone: "info", icon: <RefreshCw /> },
              { value: "Applied", label: "Applied", count: countOf("Applied"), tone: "success", icon: <CircleCheck /> },
            ]}
          />
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {rows.length} of {plural(env.changes.length, "role change")}. Open one to see its route and the scopes it moves.
          </p>
        </div>
      )}
      {env.changes.length > 0 && rows.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No role change has this status.{" "}
          <button type="button" className="text-info hover:underline" onClick={() => setStatus("all")}>
            Show all changes
          </button>
        </p>
      ) : (
        <DataList
          id="access-role-changes"
          rows={rows}
          outside={{ total: env.changes.length, active: status !== "all", onClear: () => setStatus("all"), keepStatusFilter: true }}
          columns={columns}
          text={(c) => `${env.personName(c.userId)} ${c.summary}`}
          statusOf={(c) => STATUS_TEXT[c.status]}
          empty={<EmptyState icon={Workflow} title="No role changes" hint="Role changes from the simulated Workday feed appear here." />}
        />
      )}
      {detail && (
        <RoleChangeSheet
          env={env}
          change={detail}
          statusTone={STATUS_TONE[detail.status]}
          statusText={STATUS_TEXT[detail.status]}
          onClose={() => setDetailId(null)}
        />
      )}
    </div>
  );
}
