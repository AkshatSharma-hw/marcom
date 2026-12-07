/**
 * A company's department data, as its data set states it, for the Company data page.
 *
 * The three companies (CPG, hospitality, IT services) each arrived as a data set with a
 * tab per department. What a marketing module can use is wired into the pack and the
 * modules; this holds every department table as well, so nothing in the data set is lost
 * and each table can say where else in the app it shows.
 */

import type { DemoPackId } from '@/lib/demoPack';

export interface CompanyColumn {
  key: string;
  label: string;
  /** Right-aligned and sorted as a number. */
  numeric?: boolean;
  /** For the header, such as "EUR thousands" or "%". */
  unit?: string;
  /**
   * A restricted field: `budget` follows the budget mask (`budget.line`), `personal`
   * follows the customer contact mask. Left out, the column is open to whoever opens the page.
   */
  restricted?: 'budget' | 'personal';
}

export interface CompanyTable {
  /** Unique within the company, kebab case, such as `finance-pl-by-brand`. */
  id: string;
  title: string;
  /** The data set's own explanation of the table, shortened if long. */
  description?: string;
  columns: readonly CompanyColumn[];
  rows: readonly Record<string, string | number | boolean | null>[];
}

export interface CompanyDepartment {
  /** Kebab case, such as `finance`, `sales-commercial`, `marketing-tool-demo`. */
  id: string;
  /** The data set's tab name, such as "Finance" or "Sales & Commercial". */
  name: string;
  /** One or two sentences from the data set saying what the tab covers. */
  summary: string;
  tables: readonly CompanyTable[];
  /** Where this department's data also shows in the app. */
  usedIn: readonly { label: string; to: string }[];
}

export interface CompanyDataset {
  pack: DemoPackId;
  company: string;
  /** ISO date, the data set's as-of date. Matches `PACK_CLOCKS[pack]`. */
  asOf: string;
  /** The data set's own statement that the data is synthetic. */
  syntheticNote: string;
  departments: readonly CompanyDepartment[];
}
