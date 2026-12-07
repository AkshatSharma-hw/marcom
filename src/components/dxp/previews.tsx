/**
 * An entry's route from draft to live, drawn from its state and its own state log.
 *
 * The log is what makes this honest. A step is ticked only when the log shows the
 * entry arriving there since it last returned to draft, with who moved it and when.
 * Scheduling is optional in the workflow, so an entry published straight from
 * approval shows that step as skipped rather than done.
 */

import { WorkflowPreview, type WorkflowStep, type WorkflowStepState } from "@/components/platform/WorkflowPreview";
import type { ContentEntry, EntryState } from "@/data/enterprise/channelCreative";
import { logForEntry, type StateChange } from "@/data/enterprise/dxp";
import { fmtDate, fmtDateShort } from "@/lib/format";

import type { DxpEnv } from "./useDxpEnv";

const ROUTE: readonly EntryState[] = ["Draft", "In review", "Approved", "Scheduled", "Published"];

export function EntryRoute({ env, entry }: { env: DxpEnv; entry: ContentEntry }) {
  /* Newest first. This pass is everything since the entry last arrived in draft:
     an earlier pass belongs to an earlier revision and proves nothing about this one. */
  const log = logForEntry(env.stateLog.records, entry.id);
  const arrivals = new Map<EntryState, StateChange>();
  for (const row of log) {
    if (!arrivals.has(row.to)) arrivals.set(row.to, row);
    if (row.to === "Draft") break;
  }
  const schedule = env.schedules.records.find((s) => s.id === entry.id);
  const live = env.liveOf(entry.id);
  const at = ROUTE.indexOf(entry.state);
  const archived = entry.state === "Archived";

  const stateOf = (state: EntryState, index: number): WorkflowStepState => {
    const reached = arrivals.has(state) || state === "Draft";
    if (archived) return reached ? "done" : "skipped";
    if (index > at) return "upcoming";
    if (index === at) return state === "Published" ? "done" : "current";
    return reached ? "done" : "skipped";
  };

  const steps: WorkflowStep[] = ROUTE.map((state, index) => {
    const arrived = arrivals.get(state);
    const stepState = stateOf(state, index);
    const shown = stepState === "done" || stepState === "current";
    return {
      id: state,
      label: state,
      state: stepState,
      owner: shown && arrived ? env.personName(arrived.actorId) : undefined,
      meta:
        state === "Scheduled" && stepState === "current" && schedule
          ? `Publishes ${fmtDate(schedule.publishOn)}`
          : state === "Published" && stepState === "done" && live && !archived
            ? `v${live.version} live`
            : shown && arrived
              ? fmtDateShort(arrived.at)
              : undefined,
      note: stepState === "skipped" ? "Not used on this revision" : undefined,
    };
  });

  if (archived) {
    const arrived = arrivals.get("Archived");
    steps.push({
      id: "Archived",
      label: "Archived",
      state: "current",
      owner: arrived ? env.personName(arrived.actorId) : undefined,
      meta: arrived ? fmtDateShort(arrived.at) : undefined,
    });
  }

  return (
    <div className="rounded-md border p-3" data-testid="entry-route">
      <WorkflowPreview steps={steps} label={`Workflow of ${entry.title}`} />
    </div>
  );
}
