/**
 * Lookups the asset operations pictures share with its pills and tables, kept out
 * of the component files so a thumbnail and the preview it opens, or a status pill
 * and its filter card, always agree.
 */

import { channelFormat } from "@/components/content/contentFormats";
import type { DesignFormat } from "@/components/platform/designFormats";
import type { AssetStage } from "@/data/enterprise/dam";

/**
 * The status each stage borrows its colour from. Amber means a person has to act,
 * red means an asset is out of date. Shared by the stage pill and the library's
 * status cards, so the two never disagree.
 */
export const STAGE_TONE: Record<AssetStage, string> = {
  "Held in intake": "Rework",
  "Ready for approval": "Requested",
  "In full review": "In review",
  "Sent back": "Rework",
  Approved: "Approved",
  Held: "Rework",
  Expired: "Expired",
  Retired: "Retired",
};

/**
 * WF-004. The words a stage is shown in. A submitted asset reads "Pending approval" here
 * as in the asset library, whoever it waits on; every other stage keeps its own name.
 */
export const stageLabel = (stage: AssetStage): string => (stage === "In full review" ? "Pending approval" : stage);

/** The frame a generated variant is drawn in, from the channel its size was cut for. */
export function variantFormat(channelKind: string): DesignFormat {
  return channelFormat(channelKind);
}
