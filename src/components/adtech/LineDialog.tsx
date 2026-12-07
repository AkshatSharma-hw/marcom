/** FR-7.3.01. Set up a media line. The budget is checked against the approved channel line. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { fmtMoney } from "@/data/enterprise/accounts";
import {
  budgetVerdict, emptyLineDraft, fundingOptions, validateLineDraft,
  type BuyType, type LineDraft,
} from "@/data/enterprise/adtech";
import { hasErrors, type DraftErrors } from "@/data/enterprise/channels";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

const OPEN_CAMPAIGNS = ["Draft", "Planned", "In Approval", "Approved", "Live", "Paused"];

export function LineDialog({ env, onClose }: { env: AdtechEnv; onClose: () => void }) {
  const [draft, setDraft] = useState<LineDraft>(() => emptyLineDraft(env.setUpBrandIds.length === 1 ? env.setUpBrandIds[0] : ""));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<LineDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const currency = draft.brandId ? env.currencyFor(draft.brandId) : "USD";
  const model = env.modelOf(draft.brandId);
  const funding = draft.brandId ? fundingOptions(env.channelLines.records, env.channels.records, draft.brandId) : [];
  const campaigns = env.db.campaigns.filter((c) => c.brandId === draft.brandId && OPEN_CAMPAIGNS.includes(c.status));
  const products = env.edb.products.filter((p) => p.brandId === draft.brandId && env.liveFeeds.includes(p.id));
  const audiences = env.audiences.records.filter((a) => a.brandId === draft.brandId);
  const room =
    draft.channelId && draft.brandId
      ? budgetVerdict(0, env.budgetCtx, { brandId: draft.brandId, channelId: draft.channelId, currency })
      : null;

  const pickBrand = (brandId: string) => change({ brandId, campaignId: "", channelId: "", buyType: "", productId: "", audienceId: "" });
  const pickCampaign = (campaignId: string) => {
    const campaign = campaigns.find((c) => c.id === campaignId);
    change({ campaignId, flightStart: campaign?.startDate ?? "", flightEnd: campaign?.endDate ?? "" });
  };

  const save = () => {
    const found = validateLineDraft(draft, {
      ...env.budgetCtx,
      campaigns: env.db.campaigns,
      model,
      tradeAccounts: env.tradeAccounts,
      currency,
      liveFeedProductIds: env.liveFeeds,
      channels: env.channels.records,
    });
    setErrors(found);
    if (hasErrors(found)) return;
    const created = adtechActions(env).createLine(draft);
    toast.success(created.status === "Pending" ? "Line saved. Its budget is waiting for the paid media lead." : "Line saved with its budget approved.");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Set up media line</DialogTitle>
          <DialogDescription>The budget comes from an approved channel line. It cannot go above that line.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="line-name" label="Line name" error={errors.name}>
              <Input id="line-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
            </Field>
          </div>
          <PickList
            label="Brand"
            value={draft.brandId}
            onChange={pickBrand}
            options={env.setUpBrandIds.map((id) => ({ value: id, label: env.brandName(id) }))}
            error={errors.brandId}
          />
          <PickList
            label="Campaign"
            value={draft.campaignId}
            onChange={pickCampaign}
            options={campaigns.map((c) => ({ value: c.id, label: c.name }))}
            error={errors.campaignId}
          />
          <PickList
            label="Funding channel line"
            value={draft.channelId}
            onChange={(channelId) => change({ channelId })}
            options={funding.map((f) => ({ value: f.channelId, label: `${f.name}, ${fmtMoney(f.maximum, currency)} approved` }))}
            placeholder={draft.brandId && funding.length === 0 ? "No approved paid line" : "Choose"}
            error={errors.channelId}
          />
          <PickList
            label="Buy type"
            value={draft.buyType}
            onChange={(buyType) => change({ buyType: buyType as BuyType })}
            options={env.buyTypesOf(draft.brandId).map((b) => ({ value: b, label: b }))}
            hint={model === "B2B" ? "B2B buys account-based ads and professional networks." : undefined}
            error={errors.buyType}
          />
          <PickList
            label="Product feed"
            value={draft.productId}
            onChange={(productId) => change({ productId })}
            options={products.map((p) => ({ value: p.id, label: p.name }))}
            placeholder={products.length === 0 ? "No live feed" : "None"}
            error={errors.productId}
          />
          <PickList
            label="Audience"
            value={draft.audienceId}
            onChange={(audienceId) => change({ audienceId })}
            options={audiences.map((a) => ({ value: a.id, label: a.name }))}
            placeholder="None yet"
          />
          <Field id="line-start" label="Flight start">
            <Input id="line-start" type="date" value={draft.flightStart} onChange={(e) => change({ flightStart: e.target.value })} />
          </Field>
          <Field id="line-end" label="Flight end" error={errors.flightEnd}>
            <Input id="line-end" type="date" value={draft.flightEnd} onChange={(e) => change({ flightEnd: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field
              id="line-budget"
              label="Budget"
              error={errors.budget}
              hint={room ? `Approved maximum ${fmtMoney(room.maximum, currency)}, ${fmtMoney(room.available, currency)} left on this channel.` : undefined}
            >
              <Input id="line-budget" inputMode="decimal" value={draft.budget} onChange={(e) => change({ budget: e.target.value })} />
            </Field>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save line</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
