/**
 * The Company data page's rules: who reads which column, what a cell shows and exports,
 * and which "also shown in" links a role may follow. Pure, so the masking is tested
 * without a page.
 */

import type { CompanyColumn, CompanyTable } from "@/data/companies";
import { MASK, canSeeField } from "@/data/enterprise/accessMasking";
import type { AppRole } from "@/data/types";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { canReachPath } from "@/lib/rbac";

export type CellValue = string | number | boolean | null;

/** One table row, with the id `DataList` keys it by. */
export interface CompanyRow {
  id: string;
  values: Readonly<Record<string, CellValue>>;
}

/**
 * Whether a role reads a column's values. A `budget` column follows the budget mask
 * (`budget.line`); a `personal` column follows the customer contact mask
 * (`customer.email`). Any other column is open to whoever opens the page.
 */
export function columnOpenTo(role: AppRole, column: Pick<CompanyColumn, "restricted">): boolean {
  if (column.restricted === "budget") return canSeeField(role, "budget.line");
  if (column.restricted === "personal") return canSeeField(role, "customer.email");
  return true;
}

export function rowsOf(table: Pick<CompanyTable, "id" | "rows">): CompanyRow[] {
  return table.rows.map((values, index) => ({ id: `${table.id}-${index + 1}`, values }));
}

/** The header a column reads as, with its unit: "Net revenue (EUR thousands)". */
export function columnHeading(column: Pick<CompanyColumn, "label" | "unit">): string {
  return column.unit ? `${column.label} (${column.unit})` : column.label;
}

/** A value as text: numbers grouped in the app's locale, booleans as Yes or No, null as blank. */
export function cellText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 2 });
  return value;
}

/** Whether a cell is masked for the role: a closed column with a value in it. */
export function isMasked(role: AppRole, column: CompanyColumn, value: CellValue | undefined): boolean {
  return !columnOpenTo(role, column) && cellText(value) !== "";
}

/** What the CSV carries: the raw value, or the mask. Never the value behind a mask. */
export function csvValue(role: AppRole, column: CompanyColumn, value: CellValue | undefined): string | number {
  if (isMasked(role, column, value)) return MASK;
  if (typeof value === "number") return value;
  return cellText(value);
}

/** What a sort compares. A closed column does not sort, or its order would leak the values. */
export function sortValue(column: CompanyColumn, value: CellValue | undefined): string | number {
  if (column.numeric && typeof value === "number") return value;
  return cellText(value);
}

/** The text a search looks through: the open columns only, so a masked value cannot be found. */
export function searchText(role: AppRole, columns: readonly CompanyColumn[], row: CompanyRow): string {
  return columns
    .filter((column) => columnOpenTo(role, column))
    .map((column) => cellText(row.values[column.key]))
    .join(" ");
}

/** The "also shown in" links the role can open. A link to a module it cannot reach is left out. */
export function reachableLinks<T extends { to: string }>(role: AppRole, links: readonly T[]): T[] {
  return links.filter((link) => canReachPath(role, link.to));
}
