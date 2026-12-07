/**
 * FR-4.2.03. Where an asset stands on the way to approval, from what this module
 * holds about it: whether its claims and tags are recorded, what the rule check
 * finds, and the route its last submission produced. Approval itself is decided
 * elsewhere, so the picture stops at the route.
 */

import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { assetRoute, type AssetClaimsRecord, type AssetConflict } from "@/data/enterprise/guardrails";
import { fmtDate, plural } from "@/lib/format";

export function AssetRoute(props: {
  assetId: string;
  /** The saved overlay, if the asset has one. */
  overlay?: AssetClaimsRecord;
  /** The rule check as it reads now. */
  conflicts: readonly AssetConflict[];
  /** Resolves the submitter's id to a name. */
  personName: (id: string) => string;
  className?: string;
}) {
  const { assetId, overlay, conflicts, personName, className } = props;
  const submission = overlay?.submission;
  /* The same call the form's own route line and its submit make, so the three agree. */
  const now = assetRoute(conflicts);

  const steps: WorkflowStep[] = [
    {
      id: "recorded",
      label: "Claims and tags recorded",
      state: overlay ? "done" : "current",
      meta: overlay ? `${plural(overlay.claimIds.length, "claim")}, ${plural(overlay.usageTags.length, "usage tag")}` : "Nothing saved yet",
    },
    {
      id: "check",
      label: "Rule check",
      state: conflicts.length > 0 ? "blocked" : overlay ? "done" : "upcoming",
      note: conflicts.length > 0 ? `${plural(conflicts.length, "conflict")} with the rules` : undefined,
      meta: conflicts.length === 0 && overlay ? "No conflicts" : undefined,
    },
    {
      id: "submitted",
      label: "Submitted for approval",
      state: submission ? "done" : overlay && conflicts.length === 0 ? "current" : "upcoming",
      owner: submission ? personName(submission.submittedByStakeholderId) : undefined,
      meta: submission ? fmtDate(submission.submittedOn) : undefined,
    },
    submission
      ? {
          id: "route",
          label: submission.route,
          state: "current",
          meta: `${plural(submission.conflicts.length, "conflict")} at the time`,
        }
      : {
          id: "route",
          label: now.route,
          state: "upcoming",
          meta: "The route a submission would take now",
        },
  ];

  return <WorkflowPreview label={`Route of ${assetId}`} steps={steps} className={className} />;
}
