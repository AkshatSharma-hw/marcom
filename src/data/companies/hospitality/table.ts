/**
 * Table helpers for the Harbourline Hospitality Group department data.
 *
 * Rows are written as arrays in column order, the way the data set's pipe tables read,
 * and turned into records here, so every row carries every column key by construction.
 * A row of the wrong length is a transcription mistake: it fails loudly rather than
 * leaving a column silently empty.
 */

import type { CompanyColumn, CompanyTable } from '../types';

export type Cell = string | number | boolean | null;

const EUR_K = 'EUR thousands';

/** A text column. */
export const text = (key: string, label: string): CompanyColumn => ({ key, label });

/** A numeric column, with its unit for the header. */
export const num = (key: string, label: string, unit?: string): CompanyColumn => ({
  key,
  label,
  numeric: true,
  ...(unit ? { unit } : {}),
});

/** A budget or spend column: numeric, EUR thousands unless stated, behind the budget mask. */
export const spend = (key: string, label: string, unit: string = EUR_K): CompanyColumn => ({
  key,
  label,
  numeric: true,
  unit,
  restricted: 'budget',
});

/** A budget or spend column whose cells are not all numbers (such as "See Procurement"). */
export const spendText = (key: string, label: string, unit: string = EUR_K): CompanyColumn => ({
  key,
  label,
  unit,
  restricted: 'budget',
});

/** A column that describes an individual guest's contact with the company. */
export const personal = (key: string, label: string): CompanyColumn => ({ key, label, restricted: 'personal' });

export function table(
  id: string,
  title: string,
  description: string,
  columns: readonly CompanyColumn[],
  rows: readonly (readonly Cell[])[],
): CompanyTable {
  return {
    id,
    title,
    description,
    columns,
    rows: rows.map((row, index) => {
      if (row.length !== columns.length) {
        throw new Error(`[companies/hospitality] ${id} row ${index + 1} has ${row.length} cells for ${columns.length} columns.`);
      }
      return Object.fromEntries(columns.map((column, i) => [column.key, row[i]]));
    }),
  };
}
