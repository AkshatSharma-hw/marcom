/**
 * A record's facts as a labelled grid: a small grey label over each value.
 *
 * The same shape the routed record pages open with, for the read-only detail
 * sheets, so a field reads the same way whether its record has a page or not.
 */

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface FieldItem {
  label: string;
  value: ReactNode;
  /** Spans the full row, for a value too long to sit in a column. */
  wide?: boolean;
}

export function FieldGrid({ fields, className }: { fields: readonly FieldItem[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-3", className)}>
      {fields.map((field) => (
        <div key={field.label} className={cn("min-w-0", field.wide && "col-span-2")}>
          <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{field.label}</dt>
          <dd className="mt-0.5 break-words text-sm">{field.value}</dd>
        </div>
      ))}
    </dl>
  );
}
