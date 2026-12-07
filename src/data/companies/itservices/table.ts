/**
 * Table builders for the Halvern department data. Rows are written as arrays in column
 * order, which keeps a transcription of the data set readable line by line; `table`
 * turns them into keyed rows and refuses a row whose length does not match its columns.
 */

import type { CompanyColumn, CompanyTable } from '../types';

export type Cell = string | number | boolean | null;

export const text = (key: string, label: string): CompanyColumn => ({ key, label });

export const num = (key: string, label: string, unit?: string): CompanyColumn => ({
  key,
  label,
  numeric: true,
  ...(unit ? { unit } : {}),
});

/** A budget or spend column: follows the budget mask. */
export const spend = (key: string, label: string, unit = 'EUR thousands'): CompanyColumn => ({
  key,
  label,
  numeric: true,
  unit,
  restricted: 'budget',
});

/** A customer record column: follows the customer contact mask. */
export const personal = (key: string, label: string): CompanyColumn => ({ key, label, restricted: 'personal' });

export function table(
  id: string,
  title: string,
  columns: CompanyColumn[],
  rows: Cell[][],
  description?: string,
): CompanyTable {
  return {
    id,
    title,
    ...(description ? { description } : {}),
    columns,
    rows: rows.map((cells, index) => {
      if (cells.length !== columns.length) {
        throw new Error(`[companies/itservices] ${id} row ${index + 1} has ${cells.length} cells for ${columns.length} columns`);
      }
      return Object.fromEntries(columns.map((column, i) => [column.key, cells[i]]));
    }),
  };
}

/** A two-column table of labelled facts. */
export function facts(id: string, title: string, rows: [string, Cell][], description?: string): CompanyTable {
  return table(id, title, [text('item', 'Item'), text('value', 'Value')], rows, description);
}
