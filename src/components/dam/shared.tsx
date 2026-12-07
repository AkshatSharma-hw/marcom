/** Small pieces the DAM tabs share. */

import { FileText, Film, Image as ImageIcon, Music, type LucideIcon } from "lucide-react";

import { mediaFormat } from "@/components/assets/assetFormats";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DesignThumb } from "@/components/platform/DesignPreview";
import { Badge } from "@/components/ui/badge";
import type {
  AssetKind, AssetStage, AssetVariant, ReviewState, RetirementState,
} from "@/data/enterprise/dam";
import type { AssetRouteKind } from "@/data/enterprise/guardrails";
import type { MediaType } from "@/data/types";
import { cn } from "@/lib/utils";
import { STAGE_TONE, stageLabel } from "./previewRules";

const MEDIA_ICON: Record<MediaType, LucideIcon> = { image: ImageIcon, video: Film, audio: Music, document: FileText };

/**
 * Nothing is stored, so every thumbnail is a media-type placeholder.
 *
 * Given the asset's id as `seed`, the placeholder is the platform's generated
 * artwork instead of a grey tile, picked from that id so one asset looks the same in
 * intake, the library, the picker and its own dialog. Audio keeps the grey tile: a
 * sound has no picture to stand in for.
 */
export function MediaThumb({ mediaType, kind, className, seed }: { mediaType: MediaType; kind?: AssetKind; className?: string; seed?: string }) {
  const Icon = MEDIA_ICON[mediaType];
  if (seed && mediaType !== "audio") {
    return (
      <div className={cn("relative overflow-hidden rounded-md", className)} data-testid="media-thumb">
        <DesignThumb format={mediaFormat(mediaType)} seed={seed} className="aspect-auto h-full w-full rounded-none" />
        {kind && (
          <span className="absolute inset-x-0 bottom-0 truncate bg-slate-900/50 px-2 py-0.5 text-center text-xs text-white">{kind}</span>
        )}
        <span className="sr-only">{mediaType} placeholder</span>
      </div>
    );
  }
  return (
    <div className={cn("flex flex-col items-center justify-center gap-1 rounded-md bg-muted text-muted-foreground", className)} data-testid="media-thumb">
      <Icon className="h-5 w-5" aria-hidden="true" />
      {kind && <span className="text-xs">{kind}</span>}
      <span className="sr-only">{mediaType} placeholder</span>
    </div>
  );
}

/* The stage tones are shared with the library's status cards, so they live in previewRules. */

export function StageBadge({ stage }: { stage: AssetStage }) {
  return <StatusBadge status={STAGE_TONE[stage]}>{stageLabel(stage)}</StatusBadge>;
}

export function RouteBadge({ route }: { route: AssetRouteKind }) {
  /* Full review waits on people, so it is amber. A fast track is a process in motion. */
  return <StatusBadge status={route === "Full review" ? "In review" : "In progress"}>{route}</StatusBadge>;
}

const REVIEW_TONE: Record<ReviewState, string> = { "In review": "In review", Approved: "Approved", "Sent back": "Rework" };

export function ReviewBadge({ state }: { state: ReviewState }) {
  return <StatusBadge status={REVIEW_TONE[state]}>{state}</StatusBadge>;
}

const VARIANT_TONE: Record<AssetVariant["status"], string> = {
  Flagged: "Blocked",
  "Waiting for approval": "In review",
  Approved: "Approved",
  Rejected: "Rejected",
  Retired: "Retired",
};

export function VariantBadge({ status }: { status: AssetVariant["status"] }) {
  return <StatusBadge status={VARIANT_TONE[status]}>{status}</StatusBadge>;
}

const RETIREMENT_TONE: Record<RetirementState, string> = { "Waiting on owner": "In review", Retired: "Retired", Declined: "Rejected" };

export function RetirementBadge({ state }: { state: RetirementState }) {
  return <StatusBadge status={RETIREMENT_TONE[state]}>{state}</StatusBadge>;
}

export function TagList({ tags, className }: { tags: readonly string[]; className?: string }) {
  if (tags.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {tags.map((tag) => <Badge key={tag} variant="outline" className="font-normal">{tag}</Badge>)}
    </div>
  );
}

/** A waiting note, in amber: a person still has something to do. */
export function HoldNote({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <p data-testid={testId} className="rounded-md border border-warning/30 bg-warning/5 p-2 text-xs text-warning">
      {children}
    </p>
  );
}
