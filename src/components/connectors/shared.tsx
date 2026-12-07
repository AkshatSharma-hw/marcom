/** Small pieces every tab of the channel connectors page uses. */

import { MASKED_FIELD } from "@/lib/restricted";
import { Building2, Lock } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { moneyHint } from "@/data/enterprise/channels";
import type { BatchStatus, CodeState, ResultStatus, RetailSourceStatus, SetupStatus, StagedRow } from "@/data/enterprise/connectors";
import { cn } from "@/lib/utils";
import { BATCH_TONE, CODE_TONE, RESULT_TONE, SETUP_TONE, SOURCE_TONE } from "./tones";
import type { ConnectorsEnv } from "./useConnectorsEnv";

export function SetupStatusBadge({ status }: { status: SetupStatus }) {
  return <StatusBadge status={SETUP_TONE[status]}>{status}</StatusBadge>;
}

export function CodeStateBadge({ state }: { state: CodeState }) {
  return <StatusBadge status={CODE_TONE[state]}>{state}</StatusBadge>;
}

export function BatchBadge({ status }: { status: BatchStatus }) {
  return <StatusBadge status={BATCH_TONE[status]}>{status}</StatusBadge>;
}

export function ResultBadge({ status }: { status: ResultStatus }) {
  return <StatusBadge status={RESULT_TONE[status]}>{status}</StatusBadge>;
}

export function SourceBadge({ status }: { status: RetailSourceStatus }) {
  return <StatusBadge status={SOURCE_TONE[status]}>{status}</StatusBadge>;
}

/** SC-04: nothing below the tab bar reaches someone without a brand in scope. */
export function NoBrandInScope({ env }: { env: ConnectorsEnv }) {
  return (
    <EmptyState
      icon={Building2}
      title={env.heldBrandIds.length === 0 ? "You are not assigned to a brand" : "No brand of yours is in this scope"}
      hint="Connectors, codes and results show only for brands you are assigned."
    />
  );
}

/** An amount in the brand's currency, with the converted value on hover. */
export function Money({ env, value, brandId = env.brandId }: { env: ConnectorsEnv; value: number; brandId?: string }) {
  return <span title={moneyHint(value, env.currencyOf(brandId))}>{env.money(value, brandId)}</span>;
}

/** A value this person may not see: no figure reaches the page, a tooltip or an export. */
export function Masked() {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Lock className="h-3 w-3" aria-hidden="true" /> {MASKED_FIELD}
    </span>
  );
}

/**
 * Rows on their way in. A rejected row shows its reason and opens for correction where
 * it stands, so nobody has to edit the file and start again. `editable` stays fixed from
 * the first check, so a row cannot close under someone halfway through typing a number.
 */
export function StagedRowsTable(props: {
  columns: readonly string[];
  rows: readonly StagedRow[];
  editable: ReadonlySet<number>;
  onChange: (row: number, column: string, value: string) => void;
}) {
  const { columns, rows, editable, onChange } = props;
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Row</TableHead>
            {columns.map((column) => <TableHead key={column}>{column}</TableHead>)}
            <TableHead>Result</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((staged) => (
            <TableRow key={staged.row} data-testid="staged-row" data-row={staged.row} className={cn(staged.error && "bg-destructive/5")}>
              <TableCell className="tabular-nums">{staged.row}</TableCell>
              {columns.map((column) => (
                <TableCell key={column}>
                  {editable.has(staged.row) ? (
                    <Input
                      className="h-7 min-w-24"
                      aria-label={`Row ${staged.row} ${column}`}
                      value={staged.cells[column] ?? ""}
                      onChange={(e) => onChange(staged.row, column, e.target.value)}
                    />
                  ) : (
                    staged.cells[column]
                  )}
                </TableCell>
              ))}
              <TableCell className={cn("text-xs", staged.error ? "text-destructive" : "text-muted-foreground")}>
                {staged.error ?? "Ready"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
