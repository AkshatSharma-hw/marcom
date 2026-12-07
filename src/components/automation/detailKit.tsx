/**
 * The pieces a grid needs to open a record: the labelled fact, the chevron at
 * the end of a row, and what a list says when a filter empties it.
 * Kept in one file so the activation modules
 * (automation, orchestration, connectors, ad tech, social, personalization and
 * commerce) open and describe a row the same way.
 */

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { CountChip } from "@/components/platform/CountChip";
import { CardHeading } from "@/components/platform/CardHeading";
import type { IconTone } from "@/components/platform/IconBadge";
import { cn } from "@/lib/utils";

/**
 * The header of a card that holds a list: its title, one grey line saying what
 * the list is, and on the right a chip, a toggle or a link.
 */
export function ListCardHeader({ title, description, right, icon, tone }: {
  title: ReactNode; description?: ReactNode; right?: ReactNode; icon?: ReactNode; tone?: IconTone;
}) {
  return <CardHeading title={title} description={description} right={right} icon={icon} tone={tone} className="pb-2" />;
}

/** One labelled value in a detail view. */
export function Fact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

export function FactGrid({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-3">{children}</dl>;
}

/** An id or a code, in the monospace the guidelines give identifiers. */
export function Code({ children }: { children: ReactNode }) {
  return <span className="font-mono text-xs">{children}</span>;
}

/** A band inside a detail view: a small title, and a chip saying how much is under it. */
export function DetailSection({ title, chip, children }: { title: string; chip?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {chip !== undefined && <CountChip>{chip}</CountChip>}
      </div>
      {children}
    </section>
  );
}

/** The chevron that ends a row which opens a record. */
export function OpenRowButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ChevronRight className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

/** What a list says when a status card leaves it with nothing, with the way back. */
export function FilteredEmpty({ children, onClear }: { children: ReactNode; onClear: () => void }) {
  return (
    <p className="rounded-md border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
      {children}{" "}
      <button
        type="button"
        className="rounded-sm text-info transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onClear}
      >
        Show all
      </button>
    </p>
  );
}
