/**
 * FR-X1.04. One request: its identity check, and the close. An erasure is the one
 * write this module makes to the individuals collection, so it asks for the
 * request id to be typed, the convention for a record with downstream links.
 */

import { useState } from "react";
import { toast } from "sonner";

import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  DPO_ROLE, canCloseRequest, canLogRequest, completionBlockers, completionPatch, erasureLinks, erasureWrites,
  personName, refusalPatch, requestTimer, type DataSubjectRequest,
} from "@/data/enterprise/privacy";
import { fmtDate } from "@/lib/format";
import { RequestRoute } from "./RequestRoute";
import { TimerBadge } from "./shared";
import type { PrivacyEnv } from "./usePrivacyEnv";

interface Props {
  env: PrivacyEnv;
  request: DataSubjectRequest;
  onClose: () => void;
}

export function RequestDetailDialog({ env, request, onClose }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const { names, input, preferenceChanges, clock, role } = env;

  const person = input.individuals.find((p) => p.id === request.individualId);
  const timer = requestTimer(request, clock.nowMs);
  const blockers = completionBlockers(request);
  const isOpen = request.status === "Open";
  const canClose = canCloseRequest(role);
  const canCheck = canLogRequest(role) && isOpen;
  const loggedBy = env.db.stakeholders.find((s) => s.id === request.loggedByStakeholderId)?.name ?? "Not recorded";

  const complete = () => {
    if (request.type === "Erasure") {
      const writes = erasureWrites(request, input, preferenceChanges.records, clock.today);
      env.individuals.updateIn(writes.individualId, writes.individualPatch);
      env.applyWrites(writes.consent);
      writes.cancelChangeIds.forEach((id) => preferenceChanges.updateIn(id, { status: "Cancelled" }));
    }
    env.requests.updateIn(request.id, completionPatch(request, clock.today));
    toast.success(`Request ${request.id} completed`);
    onClose();
  };

  const refuse = () => {
    env.requests.updateIn(request.id, refusalPatch(clock.today));
    toast.success(`Request ${request.id} refused`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>{request.type} request {request.id}</DialogTitle></DialogHeader>

        {confirming ? (
          <div className="space-y-3 text-sm" data-testid="erasure-confirm">
            <p>This blanks the name, email, phone and device on {personName(person)} and cannot be undone. It reaches:</p>
            <ul className="list-disc space-y-0.5 pl-4 text-xs">
              {erasureLinks(request, input, preferenceChanges.records, names.accountName).map((link) => <li key={link}>{link}</li>)}
            </ul>
            <Field id="erasure-typed" label={`Type ${request.id} to confirm`}>
              <Input id="erasure-typed" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </Field>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <RequestRoute request={request} timer={timer} loggedBy={loggedBy} className="rounded-md border p-3" />
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-muted-foreground">Person</dt><dd>{personName(person)}</dd>
              <dt className="text-muted-foreground">Brand</dt><dd>{names.brandName(request.brandId)}</dd>
              <dt className="text-muted-foreground">Market</dt><dd>{names.marketName(request.market)}</dd>
              <dt className="text-muted-foreground">Received</dt><dd>{fmtDate(request.receivedOn)}</dd>
              <dt className="text-muted-foreground">Deadline</dt><dd>{fmtDate(request.dueOn)}</dd>
              <dt className="text-muted-foreground">Timer</dt>
              <dd className="flex flex-wrap items-center gap-2"><TimerBadge timer={timer} status={request.status} /> {timer.text}</dd>
              <dt className="text-muted-foreground">Identity check</dt><dd>{request.identityCheck}, by {request.identityMethod.toLowerCase()}</dd>
              {request.details && <><dt className="text-muted-foreground">Details</dt><dd>{request.details}</dd></>}
              {request.outcome && <><dt className="text-muted-foreground">Outcome</dt><dd>{request.outcome}</dd></>}
            </dl>

            {canCheck && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={request.identityCheck === "Passed"} onClick={() => env.requests.updateIn(request.id, { identityCheck: "Passed" })}>
                  Mark identity passed
                </Button>
                <Button size="sm" variant="outline" disabled={request.identityCheck === "Failed"} onClick={() => env.requests.updateIn(request.id, { identityCheck: "Failed" })}>
                  Mark identity failed
                </Button>
              </div>
            )}

            {isOpen && blockers.length > 0 && (
              <ul className="list-disc pl-4 text-xs text-destructive" data-testid="request-blockers">
                {blockers.map((b) => <li key={b}>{b}</li>)}
              </ul>
            )}
            {isOpen && !canClose && (
              <p className="text-xs text-muted-foreground">Closing a request is for the data protection officer ({DPO_ROLE}).</p>
            )}
          </div>
        )}

        <DialogFooter>
          {confirming ? (
            <>
              <Button variant="outline" onClick={() => setConfirming(false)}>Back</Button>
              <Button variant="destructive" disabled={typed.trim() !== request.id} onClick={complete}>Erase and complete</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>Close</Button>
              {isOpen && canClose && request.identityCheck === "Failed" && (
                <Button variant="outline" onClick={refuse}>Refuse request</Button>
              )}
              {isOpen && canClose && (
                <Button
                  disabled={blockers.length > 0}
                  onClick={() => (request.type === "Erasure" ? setConfirming(true) : complete())}
                >
                  Complete request
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
