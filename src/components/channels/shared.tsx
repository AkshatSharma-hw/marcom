/** Small pieces every tab of the channel strategy page uses. */

import { MaskMark } from "@/components/marcomm/Masked";
import { Building2 } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { PickList } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import type { ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import { moneyHint, type LineState, type ReserveState, type ReviewState } from "@/data/enterprise/channels";
import { consumerFacingModel } from "@/data/enterprise/vocabulary";
import type { ChannelsEnv } from "./useChannelsEnv";

/* `Active` is the crisis word in the shared tone map, so a live channel borrows green. */
const CHANNEL_TONE: Record<ChannelRegisterEntry["status"], string> = { Active: "On track", Planned: "Planned" };

export function ChannelStatusBadge({ status }: { status: ChannelRegisterEntry["status"] }) {
  return <StatusBadge status={CHANNEL_TONE[status]}>{status}</StatusBadge>;
}

/* An unclassified channel is blocked from plans, so it is red rather than waiting. */
export function PesoBadge({ peso }: { peso: ChannelRegisterEntry["peso"] }) {
  if (!peso) return <StatusBadge status="Blocked">No PESO class</StatusBadge>;
  return <Badge variant="outline" className="font-normal">{peso}</Badge>;
}

const LINE_TONE: Record<LineState, string> = {
  Blocked: "Blocked",
  "Needs approver": "In approval",
  Draft: "Draft",
  Approved: "Approved",
};

export function LineStateBadge({ state }: { state: LineState }) {
  return <StatusBadge status={LINE_TONE[state]}>{state}</StatusBadge>;
}

const RESERVE_TONE: Record<ReserveState, string> = {
  "Within limit": "On track",
  "Needs approver": "In approval",
  "Approved above limit": "Approved",
};

export function ReserveBadge({ state }: { state: ReserveState }) {
  return <StatusBadge status={RESERVE_TONE[state]}>{state}</StatusBadge>;
}

const REVIEW_TONE: Record<ReviewState, string> = {
  "Not reviewed": "Planned",
  "Waiting on review": "In review",
  Reviewed: "Completed",
  "Changed since review": "In review",
};

export function ReviewBadge({ state, label }: { state: ReviewState; label?: string }) {
  return <StatusBadge status={REVIEW_TONE[state]}>{label ?? state}</StatusBadge>;
}

/** An amount in the brand's currency, with the converted value on hover. */
export function Money({ env, value }: { env: ChannelsEnv; value: number }) {
  /* The mask itself, so neither the figure nor its title reaches the page. */
  if (env.budgetHidden) return <MaskMark />;
  return <span title={moneyHint(value, env.currency)}>{env.money(value)}</span>;
}

/** Which brand's plan this is. Budgets are per brand, so every plan tab needs one. */
export function BrandBar({ env, onPick }: { env: ChannelsEnv; onPick: (brandId: string) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-64">
        <PickList
          id="plan-brand"
          label="Plan for brand"
          value={env.brandId}
          onChange={onPick}
          options={env.brandOptions.map((id) => ({ value: id, label: env.brandName(id) }))}
        />
      </div>
      <p className="pb-2 text-xs text-muted-foreground">
        {MODEL_WORD[consumerFacingModel(env.model)]} brand, reporting in {env.currency}. The brand owns this plan and its
        budgets; channel accounts are shared. Business unit and region narrow the brands on offer.
      </p>
    </div>
  );
}

/* CHAN-007: a consumer brand reads as one, not as a market code; a retailer-selling company's mixed brand is a consumer brand here (its trade side lives on Trade accounts). */
const MODEL_WORD: Record<ChannelsEnv["model"], string> = { B2C: "Consumer", B2B: "B2B", mixed: "Mixed" };

/** SC-04: no plan figures reach someone without the brand. */
export function NoBrandInScope({ env, onOpenRegister }: { env: ChannelsEnv; onOpenRegister: () => void }) {
  return (
    <EmptyState
      icon={Building2}
      title={env.heldBrandIds.length === 0 ? "You are not assigned to a brand" : "No brand of yours is in this scope"}
      hint="Plans and budgets show only for brands you are assigned. The channel register is shared."
      action={{ label: "Open the channel register", onClick: onOpenRegister }}
    />
  );
}
