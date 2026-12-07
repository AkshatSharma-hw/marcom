/** Small display pieces the experiment tabs share. */

import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDownUp, ChevronDown, X } from "lucide-react";

import { KpiTile } from "@/components/marcomm/KpiTile";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableHead } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  EXPOSURE_LAST_SYNC, decisionHref, linkedDecision, needsDecision,
  type ExperimentTile, type LaunchState, type RegistryView, type ResultVerdict,
} from "@/data/enterprise/experiments";
import type { LoopTest, TestStatus } from "@/data/enterprise/loop";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { useSavedViews } from "@/hooks/useSavedViews";
import { fmtDate, fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { canSeeNav } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { TEST_STATUS_TONE } from "./testStage";
import type { ExperimentsEnv } from "./useExperiments";


const VERDICT_TONE: Record<ResultVerdict, string> = {
  Winner: "Succeeded",
  "Worse than control": "Failed",
  Inconclusive: "No data yet",
};

const LAUNCH_TONE: Record<LaunchState, string> = {
  Ready: "Approved",
  "Awaiting approval": "In approval",
  Blocked: "Blocked",
};

export function TestStatusBadge({ status }: { status: TestStatus }) {
  return <StatusBadge status={TEST_STATUS_TONE[status]}>{status}</StatusBadge>;
}

export function VerdictBadge({ verdict }: { verdict: ResultVerdict }) {
  return <StatusBadge status={VERDICT_TONE[verdict]}>{verdict}</StatusBadge>;
}

export function LaunchStateBadge({ state }: { state: LaunchState }) {
  return <StatusBadge status={LAUNCH_TONE[state]}>{state}</StatusBadge>;
}

/** Waiting on a person, so amber. */
export function NeedsDecisionBadge() {
  return <StatusBadge status="In review">Needs decision</StatusBadge>;
}

export function SimulatedChip({ children = "Simulated" }: { children?: ReactNode }) {
  return (
    <Badge variant="outline" className="font-normal text-muted-foreground">
      {children}
    </Badge>
  );
}

export function Field(props: { id?: string; label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={props.id}>{props.label}</Label>
      {props.children}
      {props.hint && <p className="text-xs text-muted-foreground">{props.hint}</p>}
      {props.error && <p className="text-xs text-destructive">{props.error}</p>}
    </div>
  );
}

export function ErrorSummary({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
      <p className="font-medium">{plural(messages.length, "item")} to fix</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {messages.map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
    </div>
  );
}

/** Global KPI rule: definition on hover, then unit, period, refresh and source. */
export function DefinedKpi({ tile }: { tile: ExperimentTile }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div tabIndex={0} className="h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <KpiTile
            className="h-full"
            label={tile.label}
            value={tile.value}
            sub={`${tile.unit} · as of ${fmtDateShort(TODAY)} · refreshed ${fmtStamp(EXPOSURE_LAST_SYNC)} · seeded data`}
          />
        </div>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{tile.definition}</TooltipContent>
    </Tooltip>
  );
}

const toggled = <T,>(list: readonly T[], value: T): T[] =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

export function CheckMenu<T extends string>(props: {
  label: string;
  items: readonly { value: T; label: string }[];
  checked: T[];
  onChange: (checked: T[]) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          {props.label}
          <ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {props.items.map((item) => (
          <DropdownMenuCheckboxItem
            key={item.value}
            checked={props.checked.includes(item.value)}
            onCheckedChange={() => props.onChange(toggled(props.checked, item.value))}
            onSelect={(e) => e.preventDefault()}
          >
            {item.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FilterToggle(props: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button size="sm" variant={props.on ? "secondary" : "outline"} aria-pressed={props.on} onClick={props.onClick}>
      {props.children}
    </Button>
  );
}

export function SortHead(props: { label: string; active: boolean; dir: "asc" | "desc"; onClick: () => void; className?: string }) {
  const aria = props.active ? (props.dir === "asc" ? "ascending" : "descending") : "none";
  return (
    <TableHead aria-sort={aria} className={props.className}>
      <button type="button" className="inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground" onClick={props.onClick}>
        {props.label}
        <ArrowDownUp className={cn("h-3 w-3", props.active ? "text-foreground" : "text-muted-foreground/50")} aria-hidden="true" />
      </button>
    </TableHead>
  );
}

export function SavedViewsMenu(props: { view: RegistryView; onApply: (view: RegistryView) => void }) {
  const [name, setName] = useState("");
  const { views, saveView, applyView, deleteView } = useSavedViews<RegistryView>("experiments", props.onApply);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          Saved views
          <ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {views.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">No saved views yet</div>}
        {views.map((saved) => (
          <DropdownMenuItem key={saved.name} onSelect={() => applyView(saved.name)} className="justify-between gap-2">
            <span className="truncate">{saved.name}</span>
            <button
              type="button"
              aria-label={`Delete view ${saved.name}`}
              className="rounded p-0.5 text-muted-foreground hover:text-destructive"
              onClick={(e) => {
                e.stopPropagation();
                deleteView(saved.name);
              }}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <div className="flex items-center gap-2 p-2" onKeyDown={(e) => e.stopPropagation()}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="View name" aria-label="View name" className="h-8" />
          <Button
            size="sm"
            disabled={name.trim() === ""}
            onClick={() => {
              saveView(name, props.view);
              setName("");
            }}
          >
            Save
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** FR-8.2.05. Renders nothing while a test is still short of needing one. */
export function DecisionPanel({ test, env }: { test: LoopTest; env: ExperimentsEnv }) {
  const decision = linkedDecision(test, env.decisions);
  const canOpen = canSeeNav(env.role, "programs");
  const programsLink = (label: string) =>
    canOpen ? (
      <Link to={decisionHref(test.id)} className="text-info underline-offset-2 hover:underline">
        {label}
      </Link>
    ) : (
      <span className="text-muted-foreground">Program review is not open to your role.</span>
    );

  if (decision) {
    return (
      <div data-testid="decision-link" className="rounded-md border p-3 text-sm">
        <p className="font-medium">
          Decision: {decision.decision}, {fmtDate(decision.decidedOn)}
        </p>
        <p className="mt-0.5 text-muted-foreground">{decision.reason}</p>
        <p className="mt-1">{programsLink(`Open ${decision.id} in Program review`)}</p>
      </div>
    );
  }
  if (!needsDecision(test, env.decisions)) return null;
  return (
    <div data-testid="needs-decision" className="rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <NeedsDecisionBadge />
        <span className="text-muted-foreground">On the review agenda until a decision is recorded.</span>
      </div>
      <p className="mt-1">{programsLink("Record the decision in Program review")}</p>
    </div>
  );
}
