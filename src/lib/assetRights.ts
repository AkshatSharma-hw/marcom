/**
 * Asset rights-window arithmetic and the rules that follow from it, shared by
 * the `/assets` library row and the `/assets/:id` record page.
 *
 * One definition of "expiring soon" so a row and a record can never disagree
 * about the same asset. Every day figure on either surface comes from here —
 * none is written into a string.
 *
 * The rules below are where expired usage rights stop an asset: an upload with
 * a past expiry is saved as Expired, approval and placement ("In Use") refuse,
 * and the row-level brand check carries a "Rights valid" check that blocks. The
 * page reads these rather than deciding on its own, so hiding a button is never
 * the only thing standing between an unlicensed asset and a channel.
 */

import { TODAY } from "@/data/selectors";
import type { Asset, AssetStatus, ReviewFinding } from "@/data/types";
import { fmtDate } from "@/lib/format";

/** Rights expiring within this many days of the demo clock get an amber warning. */
export const EXPIRY_WARNING_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whole days from the demo clock (`TODAY`) until the given ISO date; negative
 * once the window has closed.
 */
export function daysUntil(isoDate: string, today: string = TODAY): number {
  return Math.round((Date.parse(isoDate) - Date.parse(today)) / DAY_MS);
}

/** The rights window has closed: the expiry date is before the demo clock's today. */
export function rightsLapsed(rightsExpiry: string | undefined, today: string = TODAY): boolean {
  return rightsExpiry !== undefined && rightsExpiry !== "" && daysUntil(rightsExpiry, today) < 0;
}

/** Why an asset with lapsed rights cannot be used, or null while its rights hold. */
export function rightsExpiredReason(
  asset: Pick<Asset, "rightsExpiry">,
  today: string = TODAY,
): string | null {
  const { rightsExpiry } = asset;
  if (rightsExpiry === undefined || !rightsLapsed(rightsExpiry, today)) return null;
  return `Rights expiry ${fmtDate(rightsExpiry)} is in the past: the asset cannot be used`;
}

/** An upload whose rights have already lapsed is saved as Expired, not queued for cataloging. */
export function statusOnUpload(rightsExpiry: string | undefined, today: string = TODAY): AssetStatus {
  return rightsLapsed(rightsExpiry, today) ? "Expired" : "Uploaded";
}

/**
 * The moves that put an asset in front of a channel: approval, and a new
 * placement (Approved → In Use). Every other move — cataloging, sending back,
 * marking expired, archiving — stays open, so a lapsed asset can still be
 * taken out of circulation.
 */
const RIGHTS_GATED_MOVES: readonly AssetStatus[] = ["Approved", "In Use"];

/** Why an asset may not move to `to`, or null when the move is allowed. */
export function assetMoveBlock(
  asset: Pick<Asset, "rightsExpiry">,
  to: AssetStatus,
  today: string = TODAY,
): string | null {
  if (!RIGHTS_GATED_MOVES.includes(to)) return null;
  return rightsExpiredReason(asset, today);
}

export const approvalBlock = (asset: Pick<Asset, "rightsExpiry">, today: string = TODAY): string | null =>
  assetMoveBlock(asset, "Approved", today);

export const placementBlock = (asset: Pick<Asset, "rightsExpiry">, today: string = TODAY): string | null =>
  assetMoveBlock(asset, "In Use", today);

/** Rule id of the brand check's rights check, so a run's findings can be told apart. */
export const RIGHTS_VALID_RULE_ID = "asset-rights-valid";

/**
 * The "Rights valid" check a row-level brand check adds to the guardrail
 * findings: it blocks once the expiry is before today, and passes otherwise.
 * An asset with no expiry on record has nothing to lapse, so it passes and says so.
 */
export function rightsValidFinding(
  asset: Pick<Asset, "rightsExpiry">,
  today: string = TODAY,
): ReviewFinding {
  const reason = rightsExpiredReason(asset, today);
  if (reason) {
    return {
      ruleId: RIGHTS_VALID_RULE_ID,
      severity: "block",
      message: `Rights valid: ${reason}.`,
      confidence: 1,
      remediation: "Renew the usage rights and record the new expiry before the asset is approved or placed.",
    };
  }
  return {
    ruleId: RIGHTS_VALID_RULE_ID,
    severity: "pass",
    message: asset.rightsExpiry
      ? `Rights valid: rights run to ${fmtDate(asset.rightsExpiry)}.`
      : "Rights valid: no rights expiry is on record.",
    confidence: 1,
  };
}

const SEVERITY_RANK: Record<ReviewFinding["severity"], number> = { pass: 0, warn: 1, block: 2 };

/** The guardrail findings plus the rights check, and the verdict across all of them. */
export function withRightsCheck(
  findings: readonly ReviewFinding[],
  asset: Pick<Asset, "rightsExpiry">,
  today: string = TODAY,
): { findings: ReviewFinding[]; overallSeverity: ReviewFinding["severity"] } {
  const all = [...findings, rightsValidFinding(asset, today)];
  const overallSeverity = all.reduce<ReviewFinding["severity"]>(
    (worst, f) => (SEVERITY_RANK[f.severity] > SEVERITY_RANK[worst] ? f.severity : worst),
    "pass",
  );
  return { findings: all, overallSeverity };
}
