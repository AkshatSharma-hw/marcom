/** FR-5.3.02. Issuing a code or link, and recording a simulated use. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hasErrors, type DraftErrors } from "@/data/enterprise/channels";
import {
  CODE_KINDS, REDIRECT_BASE, codeAddress, emptyCodeDraft, suggestCode, validateCodeDraft, validateUseDraft,
  type CodeDraft, type CodeKind, type TrackingCode,
} from "@/data/enterprise/connectors";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort } from "@/lib/format";
import type { ConnectorsEnv } from "./useConnectorsEnv";

const ALL = "all";

export function CodeDialog({ env, onClose }: { env: ConnectorsEnv; onClose: () => void }) {
  const [draft, setDraft] = useState<CodeDraft>(emptyCodeDraft(env.brandId));
  const [errors, setErrors] = useState<DraftErrors>({});
  const promo = draft.kind === "Promo code";
  const patch = (next: Partial<CodeDraft>) => {
    setDraft((d) => ({ ...d, ...next }));
    setErrors({});
  };

  const save = () => {
    const found = validateCodeDraft(draft, env.codes.records);
    setErrors(found);
    if (hasErrors(found)) return;
    env.issueCode(draft);
    toast.success(promo ? "Promo code issued" : "Redirect link issued");
    onClose();
  };

  const suggest = () =>
    patch({
      value: suggestCode(
        draft.kind,
        { brandName: env.brandName(draft.brandId), channelName: env.channelName(draft.channelId), campaignId: draft.campaignId },
        env.codes.records,
      ),
    });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New code or link</DialogTitle>
          <DialogDescription>Each code and link is unique, and belongs to one channel and one campaign. Nothing resolves yet: links are simulated.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList id="code-kind" label="Kind" value={draft.kind} onChange={(kind) => patch({ kind: kind as CodeKind, value: "" })} options={CODE_KINDS.map((k) => ({ value: k, label: k }))} />
            <PickList
              id="code-brand"
              label="Brand"
              value={draft.brandId}
              onChange={(brandId) => patch({ brandId, channelId: "", campaignId: "", productId: "", personaId: "" })}
              options={env.brandOptions.map((id) => ({ value: id, label: env.brandName(id) }))}
              error={errors.brandId}
            />
            <PickList
              id="code-channel"
              label="Channel"
              value={draft.channelId}
              onChange={(channelId) => patch({ channelId })}
              options={env.editableChannels(draft.brandId).map((c) => ({ value: c.id, label: c.name }))}
              error={errors.channelId}
            />
            <PickList
              id="code-campaign"
              label="Campaign"
              value={draft.campaignId}
              onChange={(campaignId) => patch({ campaignId })}
              options={env.openCampaignsOf(draft.brandId).map((c) => ({ value: c.id, label: c.name }))}
              error={errors.campaignId}
            />
            <PickList
              id="code-product"
              label="Product"
              value={draft.productId || ALL}
              onChange={(value) => patch({ productId: value === ALL ? "" : value })}
              options={[{ value: ALL, label: "All products" }, ...env.productsOf(draft.brandId).map((p) => ({ value: p.id, label: p.name }))]}
            />
            <PickList
              id="code-persona"
              label="Persona"
              value={draft.personaId || ALL}
              onChange={(value) => patch({ personaId: value === ALL ? "" : value })}
              options={[{ value: ALL, label: "All personas" }, ...env.personasOf(draft.brandId).map((p) => ({ value: p.id, label: env.personaName(p.id) }))]}
              hint="Optional. Set it when the code is for one persona."
            />
          </div>
          <Field id="code-value" label={promo ? "Promo code" : "Link path"} error={errors.value} hint={promo ? undefined : `Lands under ${REDIRECT_BASE}`}>
            <div className="flex gap-2">
              <Input id="code-value" value={draft.value} aria-invalid={Boolean(errors.value)} onChange={(e) => patch({ value: e.target.value })} />
              <Button type="button" variant="outline" disabled={!draft.channelId || !draft.campaignId} onClick={suggest}>Suggest</Button>
            </div>
          </Field>
          {!promo && (
            <Field id="code-destination" label="Destination" error={errors.destination}>
              <Input id="code-destination" value={draft.destination} placeholder="https://" onChange={(e) => patch({ destination: e.target.value })} />
            </Field>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Issue {promo ? "code" : "link"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The clock never moves, so a use is recorded by hand with the date it happened. */
export function RecordUseDialog({ env, code, onClose }: { env: ConnectorsEnv; code: TrackingCode; onClose: () => void }) {
  const [on, setOn] = useState(TODAY);
  const [count, setCount] = useState("1");
  const [errors, setErrors] = useState<DraftErrors>({});
  const campaign = env.campaignOf(code.campaignId);

  const save = () => {
    const found = validateUseDraft(on, count);
    setErrors(found);
    if (hasErrors(found)) return;
    env.recordUse(code, on, Number(count));
    toast.success("Use recorded");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record a use of {codeAddress(code)}</DialogTitle>
          <DialogDescription>
            {campaign ? `Campaign window ${fmtDateShort(campaign.startDate)} to ${fmtDateShort(campaign.endDate)}. ` : ""}
            A use outside the window flags the code.
          </DialogDescription>
        </DialogHeader>
        <SimulatedChip>Simulated redemption</SimulatedChip>
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="use-date" label="Used on" error={errors.on}>
            <Input id="use-date" type="date" value={on} onChange={(e) => setOn(e.target.value)} />
          </Field>
          <Field id="use-count" label="Uses" error={errors.count}>
            <Input id="use-count" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Record use</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
