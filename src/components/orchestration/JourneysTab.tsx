/** The journey list: what exists, who owns it, and where it came from. */

import { useState } from "react";
import { Plus, Route, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty, OpenRowButton } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cycleText, fmtPercent, journeyCycle, type JourneyStatus, type OrchestrationJourney } from "@/data/enterprise/orchestration";
import { fmtDateShort } from "@/lib/format";
import { JourneyDetailSheet } from "./JourneyDetailSheet";
import { NewJourneyDialog } from "./NewJourneyDialog";
import { CycleBadge, JourneyStatusBadge, Note, RoleNote } from "./shared";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

const STATUSES: readonly JourneyStatus[] = ["Draft", "Active", "Paused", "Completed"];
type StatusFilter = "all" | JourneyStatus;

interface JourneysTabProps {
  env: OrchestrationEnv;
  onOpen: (journeyId: string) => void;
}

export function JourneysTab({ env, onOpen }: JourneysTabProps) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<OrchestrationJourney | null>(null);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [openId, setOpenId] = useState("");

  const journeys = env.scopedJourneys;
  const shown = status === "all" ? journeys : journeys.filter((j) => j.status === status);
  /* Read from the live list by id, so the sheet follows a pause or a new step. */
  const opened = journeys.find((j) => j.id === openId);

  const entered = (j: OrchestrationJourney): number => env.runOf(j.id)?.positions.length ?? 0;
  const entryText = (j: OrchestrationJourney): string =>
    j.entry.kind === "audience" ? env.audienceName(j.entry.audienceId) : j.entry.eventName || "No event";

  const columns: Column<OrchestrationJourney>[] = [
    {
      key: "name",
      label: "Journey",
      sort: (j) => j.name,
      csv: (j) => j.name,
      cell: (j) => (
        <button
          type="button"
          className="rounded-sm text-left text-info underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onOpen(j.id)}
        >
          {j.name}
        </button>
      ),
    },
    { key: "brand", label: "Brand", sort: (j) => env.brandName(j.brandId), csv: (j) => env.brandName(j.brandId), cell: (j) => env.brandName(j.brandId) },
    { key: "status", label: "Status", sort: (j) => j.status, csv: (j) => j.status, cell: (j) => <JourneyStatusBadge status={j.status} /> },
    {
      key: "cycle",
      label: "Cycle",
      sort: (j) => journeyCycle(j.steps),
      csv: (j) => `${journeyCycle(j.steps)}: ${cycleText(j.steps)}`,
      cell: (j) => (
        <div className="space-y-0.5">
          <CycleBadge steps={j.steps} />
          <div className="text-xs text-muted-foreground">{cycleText(j.steps)}</div>
        </div>
      ),
    },
    { key: "entry", label: "Entry", sort: entryText, csv: entryText, cell: entryText },
    { key: "steps", label: "Steps", right: true, sort: (j) => j.steps.length, csv: (j) => j.steps.length, cell: (j) => j.steps.length },
    { key: "entered", label: "Entered", right: true, sort: entered, csv: entered, cell: entered },
    { key: "holdout", label: "Holdout", right: true, sort: (j) => j.holdoutPct, csv: (j) => fmtPercent(j.holdoutPct), cell: (j) => fmtPercent(j.holdoutPct) },
    {
      key: "launched",
      label: "Launched",
      sort: (j) => j.launchedAt,
      csv: (j) => j.launchedAt.slice(0, 10),
      cell: (j) => (j.launchedAt ? fmtDateShort(j.launchedAt) : "Not launched"),
    },
    { key: "origin", label: "Origin", sort: (j) => j.origin, csv: (j) => j.origin, cell: (j) => j.origin },
    { key: "owner", label: "Owner", sort: (j) => env.personName(j.ownerStakeholderId), csv: (j) => env.personName(j.ownerStakeholderId), cell: (j) => env.personName(j.ownerStakeholderId) },
    {
      key: "actions",
      label: "Actions",
      cell: (j) =>
        env.canEditJourney(j) && j.status === "Draft" ? (
          <Button variant="ghost" size="sm" aria-label={`Delete ${j.name}`} onClick={() => setRemoving(j)}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        ) : null,
    },
    {
      key: "details",
      label: "Details",
      cell: (j) => <OpenRowButton label={`Open details of ${j.name}`} onClick={() => setOpenId(j.id)} />,
    },
  ];

  const add = env.canCreate ? { label: "New journey", onClick: () => setAdding(true) } : undefined;

  return (
    <div className="space-y-3">
      <Note>
        This is a separate builder from the Journeys page. Its journeys are this module's own records: copied from the pack's
        journeys, plus a short consumer journey, a long account journey and a draft above its daily limit.
      </Note>
      <RoleNote env={env} />
      {journeys.length > 0 && (
        <StatusFilterCards<StatusFilter>
          label="Filter journeys by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All journeys", count: journeys.length },
            ...STATUSES.map((value) => ({
              value,
              label: value,
              count: journeys.filter((j) => j.status === value).length,
              tone: filterTone(value, "Journey"),
            })),
          ]}
        />
      )}
      <DataList
        id="orchestration-journeys"
        rows={shown}
        outside={{ total: journeys.length, active: status !== "all", onClear: () => setStatus("all") }}
        columns={columns}
        text={(j) => `${j.name} ${env.brandName(j.brandId)}`}
        statusOf={(j) => j.status}
        defaultHidden={["owner"]}
        empty={
          journeys.length > 0 ? (
            <FilteredEmpty onClear={() => setStatus("all")}>No journey in this scope is {status.toLowerCase()}.</FilteredEmpty>
          ) : (
            <EmptyState icon={Route} title="No journeys in this scope" hint="A journey sequences messages across channels for one brand." action={add} />
          )
        }
        actions={
          env.canCreate ? (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New journey
            </Button>
          ) : undefined
        }
      />
      {opened && (
        <JourneyDetailSheet env={env} journey={opened} onClose={() => setOpenId("")} onOpenCanvas={onOpen} />
      )}
      {adding && <NewJourneyDialog env={env} onClose={() => setAdding(false)} onCreated={onOpen} />}
      <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>This draft has never launched, so nothing else links to it. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!removing) return;
                if (env.deleteJourney(removing)) toast.success(`${removing.name} deleted`);
                setRemoving(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
