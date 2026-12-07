/** FR-X7.05. One change: what it does, who may decide it, and why you may not. */

import { useState } from "react";

import { ErrorSummary, Field } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  canReviewSecurity, canWithdraw, decisionBlockers, mappingDiff,
  type ChangePayload, type ChangeRequest, type DraftErrors,
} from "@/data/enterprise/integrations";
import { fmtStamp } from "@/lib/format";
import { ChangeRoute } from "./ChangeRoute";
import { ChangeStatusBadge } from "./shared";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

function Proposal({ before, proposed }: { before: ChangePayload; proposed: ChangePayload }) {
  if (before.kind === "Schedule" && proposed.kind === "Schedule") {
    return <p className="text-sm">Schedule: {before.schedule} becomes {proposed.schedule}</p>;
  }
  if (before.kind === "Mapping" && proposed.kind === "Mapping") {
    return (
      <ul className="space-y-1 text-sm">
        {mappingDiff(before.rows, proposed.rows).map((d) => (
          <li key={d.id}><Badge variant="outline" className="mr-1 font-normal">{d.change}</Badge>{d.text}</li>
        ))}
      </ul>
    );
  }
  return null;
}

export function ChangeDialog(props: { env: IntegrationsEnv; change: ChangeRequest; onClose: () => void }) {
  const { env, change, onClose } = props;
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<DraftErrors>({});
  const connector = env.connectorOf(change.connectorId);
  const blockers = decisionBlockers(change, connector, env.actorId, env.personName, env.role);
  const open = change.status === "Pending approval";
  const decidable = blockers.length === 0;

  const reject = () => {
    const found = env.write.reject(change, note);
    setErrors(found);
    if (Object.values(found).every((e) => !e)) onClose();
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{change.id}: {change.kind.toLowerCase()} change to {connector.name}</DialogTitle>
          <DialogDescription>
            Raised by {env.personName(change.raisedBy)} on {fmtStamp(change.raisedAt)} UTC.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <div className="flex flex-wrap items-center gap-2">
            <ChangeStatusBadge status={change.status} />
            {open && <span className="text-xs text-muted-foreground">Not deployed. The live configuration is unchanged.</span>}
            {change.securityReviewedBy && <span className="text-xs text-muted-foreground">Security reviewed by {env.personName(change.securityReviewedBy)}.</span>}
          </div>
          <ChangeRoute env={env} change={change} />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">Connector</dt>
              <dd className="text-sm">{connector.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Kind</dt>
              <dd className="text-sm">{change.kind}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">System owner</dt>
              <dd className="text-sm">
                {connector.ownerStakeholderId === ""
                  ? <span className="text-destructive">No owner</span>
                  : env.personName(connector.ownerStakeholderId)}
              </dd>
            </div>
            {change.decidedBy && (
              <div>
                <dt className="text-xs text-muted-foreground">Decided by</dt>
                <dd className="text-sm">{env.personName(change.decidedBy)}</dd>
              </div>
            )}
            {change.decidedAt && (
              <div>
                <dt className="text-xs text-muted-foreground">Decided</dt>
                <dd className="text-sm">{fmtStamp(change.decidedAt)} UTC</dd>
              </div>
            )}
          </dl>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Reason</p>
            <p className="mt-1 text-sm">{change.reason}</p>
          </div>
          <Proposal before={change.before} proposed={change.proposed} />
          {open && blockers[0] && <p data-testid="decision-blocker" className="text-sm text-destructive">{blockers[0]}</p>}
          {open && decidable && (
            <Field id="decision-note" label="Decision note" error={errors.note} hint="Needed to reject. Optional to approve.">
              <Textarea id="decision-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          )}
          <div>
            <p className="text-xs font-medium text-muted-foreground">History</p>
            <ul className="mt-1 space-y-0.5 text-xs">
              {change.history.map((event, index) => (
                <li key={index}>
                  {fmtStamp(event.at)} UTC, {event.action} by {env.personName(event.actorStakeholderId)}
                  {event.note ? `: ${event.note}` : ""}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <DialogFooter className="flex-wrap gap-2">
          {canReviewSecurity(env.role, change) && (
            <Button variant="outline" onClick={() => env.write.reviewSecurity(change)}>Record security review</Button>
          )}
          {canWithdraw(change, env.actorId) && (
            <Button variant="outline" onClick={() => { if (env.write.withdraw(change)) onClose(); }}>Withdraw</Button>
          )}
          {open && (
            <>
              <Button variant="outline" disabled={!decidable} onClick={reject}>Reject</Button>
              <Button disabled={!decidable} onClick={() => { if (env.write.approve(change, note)) onClose(); }}>Approve and deploy</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
