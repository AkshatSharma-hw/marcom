/**
 * Pictures of what asset operations already holds: where a master is on its route
 * from intake to retirement, and what a generated variant's text looks like in the
 * frame of its channel. Each is drawn from the record as the page's own scoped
 * lists return it and decides nothing.
 */

import { DesignPreview } from "@/components/platform/DesignPreview";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  areaFits, reviewOfVersion, textFieldLabel, type AssetVariant, type AssetView,
} from "@/data/enterprise/dam";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { variantFormat } from "./previewRules";
import { VariantBadge } from "./shared";
import type { DamEnv } from "./useDamEnv";

/**
 * A master's route. The steps are the stages the page already names, in the order
 * an asset meets them. Only what is on record is drawn as done: a seeded asset that
 * is approved with no review of its current version shows the review step as
 * skipped, with the reason, instead of a tick nobody earned.
 */
export function StageRoute({ env, asset }: { env: DamEnv; asset: AssetView }) {
  const review = reviewOfVersion(asset, env.reviews.records);
  const waiting = env.retirements.records.find((r) => r.assetId === asset.id && r.state === "Waiting on owner");
  const { stage } = asset;
  const past = stage === "Approved" || stage === "Expired" || stage === "Retired";
  const decider = review?.decidedByStakeholderId ? env.personName(review.decidedByStakeholderId) : undefined;

  const intake: WorkflowStep = {
    id: "intake",
    label: "Intake",
    // Held is amber in this module: a person has to supply what is missing.
    state: stage === "Held in intake" ? "waiting" : "done",
    note: stage === "Held in intake" ? `Held. Missing: ${asset.missing.join(", ")}.` : undefined,
  };

  const reviewStep: WorkflowStep = {
    id: "review",
    label: review ? review.route : "Review",
    state:
      stage === "Held in intake"
        ? "upcoming"
        : stage === "Sent back"
          ? "blocked"
          : stage === "Ready for approval" || stage === "In full review"
            ? "current"
            : review
              ? "done"
              : "skipped",
    owner: past ? decider : undefined,
    meta:
      stage === "Ready for approval"
        ? "Ready to submit"
        : stage === "In full review" && review
          ? `Submitted ${fmtDate(review.submittedOn)}`
          : past && review?.decidedOn
            ? `Decided ${fmtDate(review.decidedOn)}`
            : undefined,
    note:
      stage === "Sent back"
        ? `Sent back${review?.note ? `: ${review.note}` : "."}`
        : past && !review
          ? `No review on record for version ${asset.version}`
          : undefined,
  };

  const approved: WorkflowStep = {
    id: "approved",
    label: "Approved",
    state:
      stage === "Approved"
        ? "current"
        : stage === "Expired"
          ? "done"
          : stage === "Retired"
            ? review?.state === "Approved" ? "done" : "skipped"
            : "upcoming",
    meta: stage === "Approved" ? "On offer to channels" : undefined,
    note: stage === "Retired" && review?.state !== "Approved" ? "No approval on record for this version" : undefined,
  };

  const end: WorkflowStep =
    stage === "Retired"
      ? { id: "end", label: "Retired", state: "done", meta: "Out of every channel picker" }
      : stage === "Expired"
        ? { id: "end", label: "Expired", state: "blocked", note: `Expiry date ${fmtDate(asset.expiryDate)} has passed` }
        : waiting
          ? { id: "end", label: "Retirement", state: "waiting", meta: `Requested ${fmtDate(waiting.requestedOn)}`, note: "Waiting on campaign owners" }
          : { id: "end", label: "Expiry", state: "upcoming", meta: asset.expiryDate ? fmtDate(asset.expiryDate) : "No date set" };

  return (
    <div className="rounded-md border p-3" data-testid="dam-stage-route">
      <WorkflowPreview steps={[intake, reviewStep, approved, end]} label={`Route of ${asset.id}`} />
    </div>
  );
}

/**
 * One generated variant at full size: its own headline, supporting line and call to
 * action in the frame of the channel its size was cut for, beside the record. The
 * status rides with it, so a flagged or rejected variant never reads as cleared.
 */
export function VariantPreviewDialog({ env, variant, onClose }: { env: DamEnv; variant: AssetVariant; onClose: () => void }) {
  const master = env.inView(variant.masterAssetId);
  const template = env.scopedTemplates.find((t) => t.id === variant.templateId);
  const fits = areaFits(variant.areas, variant.texts);
  const rows: [string, string][] = [
    ["Variant", variant.id],
    ["Master", `${variant.masterAssetId} v${variant.masterVersion}${master ? ` · ${master.name}` : ""}`],
    ["Template", template ? template.name : variant.templateId],
    ["Size", `${variant.sizeLabel} ${variant.width} x ${variant.height}`],
    ["Channel", env.channelName(variant.channelKind)],
    ["Generated", `${fmtDate(variant.generatedOn)} by ${env.personName(variant.generatedByStakeholderId)}`],
    ["Decided", variant.decidedOn ? `${fmtDate(variant.decidedOn)} by ${env.personName(variant.decidedByStakeholderId)}` : "Not decided"],
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl" data-testid="dam-variant-preview">
        <DialogHeader>
          <DialogTitle>Preview of {variant.id}</DialogTitle>
          <DialogDescription>
            {variant.sizeLabel}, {variant.width} x {variant.height}. A layout mock-up of the variant's own text: uploads are simulated, so there is no artwork behind it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-[minmax(0,20rem)_1fr]">
          <div className="space-y-2">
            <div className="flex justify-center"><VariantBadge status={variant.status} /></div>
            <DesignPreview
              format={variantFormat(variant.channelKind)}
              seed={variant.masterAssetId}
              brand={master ? env.brandName(master.brandId) : undefined}
              headline={variant.texts.headline}
              body={variant.texts.body}
              cta={variant.texts.cta}
              caption={`${variant.sizeLabel} ${variant.width} x ${variant.height} · ${env.channelName(variant.channelKind)} layout mock-up`}
            />
          </div>
          <div className="space-y-3">
            <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[7rem_1fr]">
              {rows.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className={label === "Variant" ? "font-mono text-xs" : "break-words"}>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-1.5">
              <h3 className="text-xs font-medium">Text areas</h3>
              <ul className="space-y-1.5">
                {fits.map((fit) => (
                  <li key={fit.field} className="rounded-md border p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">{textFieldLabel(fit.field)}</span>
                      <span className={cn("tabular-nums", fit.over > 0 ? "text-destructive" : "text-muted-foreground")}>
                        {fit.length} / {fit.capacity}{fit.over > 0 ? `, over by ${fit.over}` : ""}
                      </span>
                    </div>
                    <p className="mt-0.5 break-words">{variant.texts[fit.field] || "No text"}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
