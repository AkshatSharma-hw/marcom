/** FR-X4.03 and SC-16. Who holds what, at which scope, and the way back from a removal. */

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { grantSourceLine } from "@/data/enterprise/accessReview";
import type { Stakeholder } from "@/data/types";
import { useState } from "react";
import { ShieldCheck, ShieldOff, Users } from "lucide-react";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { plural } from "@/lib/format";
import { pageLabel, type AccessEnv } from "./useAccessEnv";

type StatusFilter = "all" | "active" | "removed";

export function PeopleTab({ env }: { env: AccessEnv }) {
  /* Which status card is chosen. View state only: it narrows the rows handed to the list. */
  const [status, setStatus] = useState<StatusFilter>("all");
  const removed = env.people.filter((p) => env.isRemoved(p.id));
  const rows =
    status === "all" ? env.people : status === "removed" ? removed : env.people.filter((p) => !env.isRemoved(p.id));
  /* ACCESS-008: a grant from a request says so: "Brand: Sparkle Dish, from access request ARQ-002, Oct 31, 2026". */
  const grantText = (id: string) =>
    env.activeGrantsOf(id).map((g) => {
      const scope = g.level === "Enterprise" ? "Enterprise" : `${g.level}: ${env.scopeName(g.level, g.scopeId)}`;
      return grantSourceLine(g, scope) ?? scope;
    }).concat(env.activePageGrantsOf(id).map((g) => grantSourceLine(g, `Page: ${pageLabel(g.pageKey)}`) ?? `Page: ${pageLabel(g.pageKey)}`));

  const columns: Column<Stakeholder>[] = [
    { key: "name", label: "Person", cell: (p) => <span className="font-medium">{p.name}</span>, sort: (p) => p.name, csv: (p) => p.name },
    { key: "role", label: "Role", cell: (p) => p.role, sort: (p) => p.role, csv: (p) => p.role },
    {
      key: "scope",
      label: "Scope held",
      cell: (p) => (
        <div className="flex flex-wrap gap-1">
          {grantText(p.id).map((text) => <Badge key={text} variant="secondary" className="font-normal">{text}</Badge>)}
        </div>
      ),
      csv: (p) => grantText(p.id).join("; "),
    },
    {
      key: "status",
      label: "Status",
      cell: (p) => (env.isRemoved(p.id) ? <StatusBadge status="Blocked">Access removed</StatusBadge> : <StatusBadge status="On track">Active</StatusBadge>),
      sort: (p) => (env.isRemoved(p.id) ? 0 : 1),
      csv: (p) => (env.isRemoved(p.id) ? "Access removed" : "Active"),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (p) =>
        env.isRemoved(p.id) && env.canRegrant ? (
          <Button size="sm" variant="outline" onClick={() => env.regrant(p.id)}>Re-grant {p.name}</Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-3">
      {env.people.length > 0 && (
        <div className="space-y-2">
          <StatusFilterCards<StatusFilter>
            label="Filter people by access status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "All people", count: env.people.length, icon: <Users /> },
              { value: "active", label: "Active", count: env.people.length - removed.length, tone: "success", icon: <ShieldCheck /> },
              { value: "removed", label: "Access removed", count: removed.length, tone: "destructive", icon: <ShieldOff /> },
            ]}
          />
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {rows.length} of {plural(env.people.length, "person", "people")}, each with the scope their active grants give.
          </p>
        </div>
      )}
      {env.people.length > 0 && rows.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          Nobody has this status.{" "}
          <button type="button" className="text-info hover:underline" onClick={() => setStatus("all")}>
            Show all people
          </button>
        </p>
      ) : (
        <DataList
          id="access-people"
          rows={rows}
          outside={{ total: env.people.length, active: status !== "all", onClear: () => setStatus("all") }}
          columns={columns}
          text={(p) => `${p.name} ${p.role} ${grantText(p.id).join(" ")}`}
          statusOf={(p) => (env.isRemoved(p.id) ? "Access removed" : "Active")}
          empty={<EmptyState icon={Users} title="No people to list" hint="This list shows each person, their role and the scope they hold." />}
        />
      )}
    </div>
  );
}
