/**
 * Report R27. The reconciliation tolerance, wherever finance sets it (Planning's Budget tab
 * and Finance's Spend tracking). Setting it proposes a change with a reason; a second finance
 * person approves or rejects it, and an approved change is in force from the open month on,
 * so a month already closed keeps the tolerance it closed on. The rule is in
 * src/data/enterprise/planning.ts (`proposeToleranceChange`, `decideToleranceChange`,
 * `toleranceFor`); this only asks it and writes what it returns.
 */

import { useState } from "react";
import { toast } from "sonner";

import { Field } from "@/components/programs/shared";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  decideToleranceChange, pendingToleranceChange, proposeToleranceChange, validateTolerance, type PlanningSettings,
} from "@/data/enterprise/planning";

export function ToleranceControl({
  id, label, hint, settings, canManage, actorId, personName, onPatch,
}: {
  id: string;
  label: string;
  hint?: string;
  settings: PlanningSettings;
  canManage: boolean;
  actorId: string;
  personName: (id: string) => string;
  onPatch: (patch: Partial<PlanningSettings>) => void;
}) {
  const [value, setValue] = useState(String(settings.tolerancePct));
  const [error, setError] = useState<string | undefined>();
  const [asking, setAsking] = useState(false);
  const [deciding, setDeciding] = useState<"Approved" | "Rejected" | null>(null);
  const pending = pendingToleranceChange(settings);
  const typed = Number(value);

  const ask = () => {
    const invalid = validateTolerance(typed);
    if (invalid) return setError(invalid);
    if (typed === settings.tolerancePct) return setError(`The tolerance is ${typed.toFixed(1)}% already.`);
    if (pending) return setError("A tolerance change is already waiting for approval.");
    setError(undefined);
    setAsking(true);
  };

  const propose = (reason: string) => {
    setAsking(false);
    const result = proposeToleranceChange(settings, typed, reason, actorId);
    if (result.ok === false) return setError(result.error);
    onPatch(result.patch);
    toast.success(result.toast);
  };

  const decide = (note: string) => {
    const decision = deciding;
    setDeciding(null);
    if (!decision) return;
    const result = decideToleranceChange(settings, decision, actorId, note);
    if (result.ok === false) return void toast.error(result.error);
    onPatch(result.patch);
    toast.success(result.toast);
  };

  return (
    <>
      <div className="w-44">
        <Field id={id} label={label} error={error} hint={hint}>
          <div className="flex gap-1">
            <Input id={id} type="number" min={0} step={0.1} disabled={!canManage} value={value} onChange={(e) => setValue(e.target.value)} />
            {canManage && <Button size="sm" variant="outline" onClick={ask}>Set</Button>}
          </div>
        </Field>
      </div>
      {pending && (
        <div role="status" data-testid="tolerance-pending" className="flex basis-full flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning/10 p-2 text-xs">
          <span className="min-w-0 flex-1">
            {`Tolerance ${pending.pct.toFixed(1)}% proposed by ${personName(pending.requestedBy)}: ${pending.reason} ${settings.tolerancePct.toFixed(1)}% stands until a second finance approver decides, and a closed month keeps the tolerance it closed on.`}
          </span>
          {canManage && pending.requestedBy !== actorId && (
            <>
              <Button size="sm" variant="outline" className="h-7" onClick={() => setDeciding("Approved")}>Approve tolerance</Button>
              <Button size="sm" variant="ghost" className="h-7" onClick={() => setDeciding("Rejected")}>Reject tolerance</Button>
            </>
          )}
        </div>
      )}
      <DecisionConfirm
        open={asking}
        verb="Send for approval"
        object={`a ${Number.isFinite(typed) ? typed.toFixed(1) : value}% tolerance`}
        consequence={`${settings.tolerancePct.toFixed(1)}% stays in force until a second finance approver decides. Once approved it applies from this month on; closed months keep the tolerance they closed on.`}
        reasonRequired
        onConfirm={propose}
        onCancel={() => setAsking(false)}
      />
      <DecisionConfirm
        open={deciding !== null}
        verb={deciding === "Rejected" ? "Reject" : "Approve"}
        object={pending ? `the ${pending.pct.toFixed(1)}% tolerance` : "the tolerance"}
        consequence={
          deciding === "Rejected"
            ? `${settings.tolerancePct.toFixed(1)}% stands, and ${pending ? personName(pending.requestedBy) : "the proposer"} reads your reason.`
            : `${pending?.pct.toFixed(1)}% applies from this month on. Closed months keep ${settings.tolerancePct.toFixed(1)}%.`
        }
        reasonRequired={deciding === "Rejected"}
        destructive={deciding === "Rejected"}
        onConfirm={decide}
        onCancel={() => setDeciding(null)}
      />
    </>
  );
}
