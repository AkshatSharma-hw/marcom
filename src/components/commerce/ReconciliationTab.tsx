/** FR-7.5.03. Reported sales against the warehouse, by week and source, with a review for what is out of tolerance. */

import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FilteredEmpty } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { fmtMoney } from "@/data/enterprise/accounts";
import {
  BLANK_REVIEW, RECON_TOLERANCE_PCT, REVIEW_OUTCOMES, reconTiles, sourceWord,
  type DraftErrors, type ReconRow, type ReconState, type ReviewDraft,
} from "@/data/enterprise/commerce";
import { fmtChange } from "@/data/enterprise/personas";
import { fmtDateShort } from "@/lib/format";
import { Money, ReconBadge, ScopeEmpty, TileGrid } from "./shared";
import { RECON_TONE } from "./tones";
import type { CommerceEnv } from "./useCommerceEnv";

const signed = (value: number, currency: string): string => `${value > 0 ? "+" : ""}${fmtMoney(value, currency)}`;

function ReviewDialog({ env, row, onClose }: { env: CommerceEnv; row: ReconRow; onClose: () => void }) {
  const [draft, setDraft] = useState<ReviewDraft>(BLANK_REVIEW);
  const [errors, setErrors] = useState<DraftErrors>({});

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = env.write.recordReview(row, draft);
    setErrors(found);
    if (!Object.values(found).some(Boolean)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Record a review</DialogTitle>
            <DialogDescription>
              {row.source}, week of {fmtDateShort(row.weekStart)}: {signed(row.difference ?? 0, row.currency)} ({fmtChange(row.differencePct ?? 0)}) against the warehouse.
            </DialogDescription>
          </DialogHeader>
          <ErrorSummary errors={errors} />
          <PickList
            label="Outcome"
            value={draft.outcome}
            onChange={(outcome) => setDraft((d) => ({ ...d, outcome }))}
            options={REVIEW_OUTCOMES.map((value) => ({ value, label: value }))}
            error={errors.outcome}
          />
          <Field id="commerce-review-note" label="What you found" error={errors.note}>
            <Textarea id="commerce-review-note" value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">Record review</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* What waits on a person first, then what is settled, then what is still to come. */
const STATES: readonly ReconState[] = ["Flagged for review", "Within tolerance", "Reviewed", "Awaiting report"];
type StateFilter = "all" | ReconState;

export function ReconciliationTab({ env }: { env: CommerceEnv }) {
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [state, setState] = useState<StateFilter>("all");
  const weeks = env.reconRows;
  const shown = state === "all" ? weeks : weeks.filter((r) => r.state === state);
  const row = env.reconRows.find((r) => r.id === reviewing);
  const word = sourceWord(env.view);
  const brand = (r: ReconRow) => env.brandName(r.brandId);
  const reviewText = (r: ReconRow) => (r.review ? `${r.review.outcome}: ${r.review.note}` : "");
  const kinds = new Set(env.reconRows.map((r) => r.channel));

  const columns: Column<ReconRow>[] = [
    { key: "week", label: "Week of", cell: (r) => <span className="whitespace-nowrap">{fmtDateShort(r.weekStart)}</span>, sort: (r) => r.weekStart, csv: (r) => r.weekStart },
    { key: "source", label: word, cell: (r) => r.source, sort: (r) => r.source, csv: (r) => r.source },
    { key: "brand", label: "Brand", cell: brand, sort: brand, csv: brand },
    { key: "channel", label: "Kind", cell: (r) => r.channel, sort: (r) => r.channel, csv: (r) => r.channel },
    {
      key: "reported",
      label: "Reported",
      right: true,
      money: (r) => r.currency,
      cell: (r) => (r.reported === null ? <span className="text-muted-foreground">No report yet</span> : <Money value={r.reported} currency={r.currency} />),
      sort: (r) => r.reported ?? -1,
      csv: (r) => r.reported ?? "",
    },
    { key: "warehouse", label: "Warehouse", right: true, money: (r) => r.currency, cell: (r) => <Money value={r.warehouse} currency={r.currency} />, sort: (r) => r.warehouse, csv: (r) => r.warehouse },
    {
      key: "difference",
      label: "Difference",
      right: true,
      money: (r) => r.currency,
      cell: (r) => (r.difference === null ? "" : signed(r.difference, r.currency)),
      sort: (r) => r.difference ?? 0,
      csv: (r) => r.difference ?? "",
    },
    {
      key: "pct",
      label: "Difference %",
      right: true,
      cell: (r) => (r.differencePct === null ? "" : fmtChange(r.differencePct)),
      sort: (r) => Math.abs(r.differencePct ?? 0),
      csv: (r) => (r.differencePct === null ? "" : r.differencePct.toFixed(1)),
    },
    { key: "state", label: "State", cell: (r) => <ReconBadge state={r.state} />, sort: (r) => r.state, csv: (r) => r.state },
    {
      key: "review",
      label: "Review",
      cell: (r) => r.review && (
        <span className="text-xs">
          {r.review.outcome}
          <span className="block text-muted-foreground">{r.review.note}, {env.personName(r.review.reviewerStakeholderId)}</span>
          <span className="block text-muted-foreground" data-testid={`recon-confirm-${r.id}`}>
            {r.review.confirmedByStakeholderId
              ? `Confirmed by ${env.personName(r.review.confirmedByStakeholderId)}`
              : "Waiting for a second person (the CMO or the CFO) to confirm"}
          </span>
        </span>
      ),
      csv: reviewText,
    },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => r.review && !r.review.confirmedByStakeholderId ? (
        env.confirmBlockersFor(r).length === 0 && (
          <Button size="sm" variant="outline" aria-label={`Confirm review of ${r.source}`} onClick={() => { const refused = env.write.confirmReview(r); if (refused) toast.error(refused); }}>
            Confirm review
          </Button>
        )
      ) : r.state === "Flagged for review" && env.canReview && (
        <Button
          size="sm"
          variant="outline"
          aria-label={`Record review of ${r.source}`}
          disabled={env.reviewBlockersFor(r).length > 0}
          title={env.reviewBlockersFor(r)[0]}
          onClick={() => setReviewing(r.id)}
        >
          Record review
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <TileGrid tiles={reconTiles(env.reconRows, env.scopedFacts)} />
      <div className="flex flex-wrap items-center gap-2">
        {(kinds.has("Retailer") || kinds.has("Marketplace")) && <ExternalDataLabel feed="m7.5-retailer-sales" />}
        {kinds.has("Partner orders") && <ExternalDataLabel feed="m7.5-partner-sales" />}
        {kinds.has("CRM orders") && <ExternalDataLabel feed="m7.5-crm-sales" />}
        <ExternalDataLabel feed="m7.5-warehouse-sales" />
      </div>
      <p className="text-xs text-muted-foreground">
        Tolerance is {RECON_TOLERANCE_PCT.toFixed(1)}% either way. Difference is reported less warehouse, as a percent of warehouse.
        A week with a missing report waits for its feed rather than counting as a difference.
      </p>
      {weeks.length > 0 && (
        <StatusFilterCards<StateFilter>
          label="Filter weeks by reconciliation state"
          value={state}
          onChange={setState}
          options={[
            { value: "all", label: "All weeks", count: weeks.length },
            ...STATES.map((value) => ({
              value,
              label: value,
              count: weeks.filter((r) => r.state === value).length,
              // The card takes the colour of the state pill in the grid.
              tone: filterTone(RECON_TONE[value]),
            })),
          ]}
        />
      )}
      <DataList
        id="commerce-recon"
        rows={shown}
        outside={{ total: weeks.length, active: state !== "all", onClear: () => setState("all") }}
        columns={columns}
        text={(r) => [r.source, brand(r), r.channel, fmtDateShort(r.weekStart), r.weekStart, r.state].join(" ")}
        statusOf={(r) => r.state}
        statusLabel="states"
        defaultHidden={["channel"]}
        empty={
          weeks.length > 0 ? (
            <FilteredEmpty onClear={() => setState("all")}>No week in this scope is in that state.</FilteredEmpty>
          ) : (
            <ScopeEmpty title="No sales to compare in this scope. This list sets reported sales against the warehouse." />
          )
        }
      />
      {row && <ReviewDialog key={row.id} env={env} row={row} onClose={() => setReviewing(null)} />}
    </div>
  );
}
