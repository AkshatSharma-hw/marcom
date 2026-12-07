/**
 * XC-017. Page-access requests waiting on the Platform Admin, in their Approvals queue.
 * The same rule and writes as Roles & access > Requests (`useAccessEnv`), so a request
 * decided here reads decided there, and the requester is told either way.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { KeyRound } from "lucide-react";

import { WaitingChip } from "@/components/approvals/WaitingChip";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isPageRequest, requestRefusal, type AccessRequest } from "@/data/enterprise/accessReview";
import { pageLabel, useAccessEnv } from "./useAccessEnv";

export function PageRequestsWaiting() {
  const env = useAccessEnv();
  const [rejecting, setRejecting] = useState<AccessRequest | null>(null);
  const waiting = env.requests.filter(
    (r) => isPageRequest(r) && r.status === "Awaiting Platform Admin" && requestRefusal(r, env.userId, env.role) === null,
  );
  if (waiting.length === 0) return null;
  return (
    <Card data-testid="page-requests-waiting">
      <CardContent className="space-y-2 p-4">
        <p className="flex items-center gap-2 text-sm font-medium">
          <KeyRound className="h-4 w-4 text-info" aria-hidden="true" />
          Page-access requests waiting on you
          <span className="ml-auto"><WaitingChip count={waiting.length} /></span>
        </p>
        <ul className="space-y-1.5">
          {waiting.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{env.personName(r.forUserId)}</span> asks to open{" "}
                <span className="font-medium">{pageLabel(r.pageKey)}</span>{" "}
                <span className="font-mono text-xs text-muted-foreground">{r.id}</span>
                <span className="block text-xs text-muted-foreground">Reason: {r.reason}</span>
              </span>
              <span className="flex flex-wrap items-center gap-1">
                <Button size="sm" variant="outline" onClick={() => env.approve(r)}>Approve {r.id}</Button>
                <Button size="sm" variant="outline" onClick={() => setRejecting(r)}>Reject {r.id}</Button>
                <Link to="/access?tab=requests" className="ml-1 text-xs text-info hover:underline">Open in Roles & access</Link>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
      {rejecting && (
        <DecisionConfirm
          open
          verb="Reject"
          object={rejecting.id}
          reasonLabel="Reason for rejecting (required)"
          consequence={`${env.personName(rejecting.forUserId)} does not get ${pageLabel(rejecting.pageKey)}. They see your reason.`}
          onConfirm={(reason) => {
            env.reject(rejecting, reason);
            setRejecting(null);
          }}
          onCancel={() => setRejecting(null)}
        />
      )}
    </Card>
  );
}
