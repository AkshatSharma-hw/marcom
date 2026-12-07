/** FR-7.3.03. The side panel. A figure above its program guardrail is blocked and nothing saves. */

import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { fmtMoney } from "@/data/enterprise/accounts";
import {
  BID_STRATEGIES, draftFromLine, fmtBid, validateControls,
  type BidStrategy, type ControlsDraft, type MediaLine,
} from "@/data/enterprise/adtech";
import { hasErrors, type DraftErrors } from "@/data/enterprise/channels";
import { BlockedLine } from "./shared";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

function Rail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm tabular-nums">{children}</dd>
    </div>
  );
}

export function BidPanel({ env, line, onClose }: { env: AdtechEnv; line: MediaLine; onClose: () => void }) {
  const [draft, setDraft] = useState<ControlsDraft>(() => draftFromLine(line));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<ControlsDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const resolved = env.ruleFor(line);
  const currency = env.currencyFor(line.brandId);
  const canEdit = env.canControl(line);
  const options = resolved?.rule.strategies ?? BID_STRATEGIES;

  const save = () => {
    const found = validateControls(draft, line, resolved, currency);
    setErrors(found);
    if (hasErrors(found)) return;
    adtechActions(env).saveControls(line, draft);
    toast.success("Bid and frequency controls saved");
    onClose();
  };

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Bid and frequency controls</SheetTitle>
          <SheetDescription>{line.name}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          {resolved ? (
            <div className="rounded-md border p-3">
              <p className="text-sm font-medium">Guardrails from {resolved.program.name}</p>
              <dl className="mt-2 grid grid-cols-2 gap-2">
                <Rail label="Maximum bid">{fmtBid(resolved.rule.maxBid, currency)}</Rail>
                <Rail label="Maximum daily cap">{fmtMoney(resolved.rule.maxDailyCap, currency)}</Rail>
                <Rail label="Maximum frequency">{resolved.rule.maxFrequency} a week</Rail>
                <Rail label="Strategies">{resolved.rule.strategies.length} allowed</Rail>
              </dl>
            </div>
          ) : (
            <BlockedLine>No open program covers this campaign, so no guardrail applies and bid changes are blocked.</BlockedLine>
          )}

          <ErrorSummary errors={errors} />

          <PickList
            label="Bidding strategy"
            value={draft.strategy}
            onChange={(strategy) => change({ strategy: strategy as BidStrategy })}
            options={options.map((s) => ({ value: s, label: s }))}
            error={errors.strategy}
          />
          <Field id="bid-amount" label="Bid ceiling (CPM)" error={errors.bid}>
            <Input id="bid-amount" inputMode="decimal" disabled={!canEdit} value={draft.bid} onChange={(e) => change({ bid: e.target.value })} />
          </Field>
          <Field id="bid-daily" label="Daily cap" error={errors.dailyCap}>
            <Input id="bid-daily" inputMode="decimal" disabled={!canEdit} value={draft.dailyCap} onChange={(e) => change({ dailyCap: e.target.value })} />
          </Field>
          <Field id="bid-frequency" label="Frequency cap, impressions per person a week" error={errors.frequencyCap}>
            <Input id="bid-frequency" inputMode="numeric" disabled={!canEdit} value={draft.frequencyCap} onChange={(e) => change({ frequencyCap: e.target.value })} />
          </Field>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Close</Button>
            {canEdit && <Button disabled={!resolved} onClick={save}>Save controls</Button>}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
