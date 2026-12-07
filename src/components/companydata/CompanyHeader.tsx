import { Info } from "lucide-react";
import type { CompanyDataset } from "@/data/companies";
import { fmtDate } from "@/lib/format";

/** Which company, as of when, and the data set's own statement that it is synthetic. */
export function CompanyHeader({ dataset }: { dataset: CompanyDataset }) {
  const tables = dataset.departments.reduce((total, d) => total + d.tables.length, 0);
  return (
    <section aria-label="Company" className="space-y-2 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-medium">{dataset.company}</h2>
        <span className="text-sm text-muted-foreground">
          As of <time dateTime={dataset.asOf}>{fmtDate(dataset.asOf)}</time>
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        {dataset.departments.length} departments, {tables} tables.
      </p>
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{dataset.syntheticNote}</span>
      </p>
    </section>
  );
}
