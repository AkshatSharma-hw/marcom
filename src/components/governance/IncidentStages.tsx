/**
 * Where an incident stands in the crisis lifecycle, drawn from its own status.
 *
 * The record holds one status and two timestamps, so that is all this shows:
 * the stages before the status are behind it, the status is the current step,
 * and the declared and resolved times sit on the steps they belong to. The
 * caller renders this only for a viewer who may read the incident.
 */

import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import type { CrisisIncident, CrisisStatus } from "@/data/types";

/** The lifecycle in the order the status type lists it. */
const STAGES: readonly CrisisStatus[] = ["Monitoring", "Active", "Resolved", "Post-mortem"];

export function IncidentStages({
  incident,
  formatAt,
  className,
}: {
  incident: Pick<CrisisIncident, "id" | "status" | "declaredAt" | "resolvedAt">;
  /** The page's own timestamp format, so these times read as they do on the card. */
  formatAt: (iso: string) => string;
  className?: string;
}) {
  const at = STAGES.indexOf(incident.status);
  /* An incident still being watched has only been opened; one that is Active or
     later was declared at that time. */
  const declaredOn: CrisisStatus = incident.status === "Monitoring" ? "Monitoring" : "Active";

  const steps: WorkflowStep[] = STAGES.map((stage, index) => ({
    id: stage,
    label: stage,
    state: index < at ? "done" : index === at ? "current" : "upcoming",
    meta:
      stage === declaredOn
        ? `Declared ${formatAt(incident.declaredAt)}`
        : stage === "Resolved" && incident.resolvedAt
          ? `Resolved ${formatAt(incident.resolvedAt)}`
          : undefined,
  }));

  return <WorkflowPreview label={`Response stages for ${incident.id}`} steps={steps} className={className} />;
}
