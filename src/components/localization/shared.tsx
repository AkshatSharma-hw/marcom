/** Small pieces the localization tabs share. */

import type { ReactNode } from "react";
import { Flag, TriangleAlert } from "lucide-react";

import { LocaleText } from "@/components/marcomm/LocaleText";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import {
  draftState, glossarySegments, type BrandTerm, type MarketStatus, type TranslationTask,
} from "@/data/enterprise/localization";
import { cn } from "@/lib/utils";

import { STATUS_TONE } from "./statusTones";

/* The tone lookup is shared with the task timeline, so it lives in statusTones. */

export function MarketStatusBadge({ status }: { status: MarketStatus }) {
  return <StatusBadge status={STATUS_TONE[status]} className="whitespace-nowrap">{status}</StatusBadge>;
}

/** Amber while a machine draft waits on a person, plain once a person has approved it. */
export function DraftBadge({ task }: { task: Pick<TranslationTask, "machineDrafted" | "approvedBy"> }) {
  const state = draftState(task);
  return (
    <span data-testid="draft-state">
      <StatusBadge status={state === "Machine draft" ? "Requested" : state === "Human translation" ? "Planned" : "Approved"}>{state}</StatusBadge>
    </span>
  );
}

/**
 * Text in its own direction and face, with glossary terms marked. `LocaleText` types
 * its children as a string, so the marks go in through this one cast: it renders them
 * as they are, and copying its direction and font rules here would be worse.
 */
export function MarkedText(props: { locale: string; text: string; terms: readonly BrandTerm[]; showChip?: boolean }) {
  const { locale, text, terms, showChip = false } = props;
  const marked = glossarySegments(text, terms).map((segment, index) =>
    segment.term ? (
      <mark key={index} data-testid="glossary-term" title={`Approved: ${segment.term.approved}`} className="rounded-sm bg-primary/15 px-0.5 text-foreground">
        {segment.text}
      </mark>
    ) : (
      segment.text
    ),
  );
  return <LocaleText locale={locale} showChip={showChip}>{marked as unknown as string}</LocaleText>;
}

export function Refusal({ children, testId = "loc-refusal" }: { children: ReactNode; testId?: string }) {
  return <p role="alert" data-testid={testId} className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{children}</p>;
}

/** A person has to act on this, and it does not stop the work. */
export function FlagLine({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-start gap-1 text-xs text-warning", className)} data-testid="loc-flag">
      <Flag className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Says what is simulated, wherever a simulated thing is shown. */
export function SimulatedNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1 text-xs text-muted-foreground" data-testid="simulated-note">
      <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
