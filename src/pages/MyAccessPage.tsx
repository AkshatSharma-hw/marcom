/**
 * ACCESS-007. "My access": open to every role, whatever Roles & access shows them. The
 * signed-in person's own grants (with where each came from), the access requests about
 * them, and their line in the quarterly review, each with its status.
 */

import { KeyRound } from "lucide-react";

import { Link } from "react-router-dom";

import { pageLabel, requestSubject, useAccessEnv } from "@/components/access/useAccessEnv";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { REVIEW_QUARTER, closedLine, grantSourceLine, waitingLine } from "@/data/enterprise/accessReview";
import { fmtDateShort } from "@/lib/format";

const REQUEST_TONE: Record<string, string> = { "Awaiting HR": "Pending", "Awaiting security": "Pending", "Awaiting Platform Admin": "Pending", Approved: "On track", Rejected: "Archived" };
const LINE_TONE: Record<string, string> = { Pending: "Pending", Confirmed: "On track", Removed: "Blocked" };

function MyAccessContent() {
  const env = useAccessEnv();
  const me = env.userId;
  const grants = env.activeGrantsOf(me);
  /* XC-017: pages opened to this person by an approved page request. */
  const pages = env.activePageGrantsOf(me);
  const requests = env.requests.filter((r) => r.forUserId === me);
  const line = env.lines.find((l) => l.userId === me);

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="My access" description={`What ${env.personName(me)} holds, and every request and review about it.`} />

      <section aria-label="My grants" className="space-y-2 rounded-lg border p-4">
        <h2 className="text-sm font-medium">Grants</h2>
        {grants.length === 0 && pages.length === 0 ? (
          <p className="text-sm text-muted-foreground">You hold no active grant.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {grants.map((g) => {
              const scope = g.level === "Enterprise" ? "Enterprise" : `${g.level}: ${env.scopeName(g.level, g.scopeId)}`;
              return <li key={g.id}>{grantSourceLine(g, scope) ?? `${scope}, from ${g.source}`}</li>;
            })}
            {pages.map((g) => {
              const label = pageLabel(g.pageKey);
              const path = env.requests.find((r) => r.id === g.requestId)?.pagePath;
              return (
                <li key={g.id}>
                  {grantSourceLine(g, `Page: ${label}`)}
                  {path && <> · <Link to={path} className="text-info hover:underline">Open {label}</Link></>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="My access requests" className="space-y-2 rounded-lg border p-4">
        <h2 className="text-sm font-medium">Requests about you</h2>
        {requests.length === 0 ? (
          <EmptyState icon={KeyRound} title="No access requests about you" hint="A request someone raises for your access appears here with its status." />
        ) : (
          <ul className="space-y-2 text-sm">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{r.id}</span>
                <span>{requestSubject(r, env.scopeName)}</span>
                <StatusBadge status={REQUEST_TONE[r.status]}>{r.status}</StatusBadge>
                <span className="text-xs text-muted-foreground">
                  Raised by {env.personName(r.raisedBy)}. {waitingLine(r) ?? closedLine(r)}
                  {r.rejectionReason ? `: ${r.rejectionReason}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="My access review" className="space-y-2 rounded-lg border p-4">
        <h2 className="text-sm font-medium">{REVIEW_QUARTER} access review</h2>
        {line ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <StatusBadge status={LINE_TONE[line.decision]}>{line.byDeadline ? "Removed at deadline" : line.decision}</StatusBadge>
            <span className="text-muted-foreground">
              Reviewed by {env.personName(line.ownerId)} · last login {fmtDateShort(line.lastLogin)}
              {line.decisionReason ? ` · Reason: ${line.decisionReason}` : ""}
            </span>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">You have no line in this review.</p>
        )}
      </section>
    </div>
  );
}

export default function MyAccessPage() {
  return (
    <ErrorBoundary>
      <MyAccessContent />
    </ErrorBoundary>
  );
}
