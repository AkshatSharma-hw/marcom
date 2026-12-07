/**
 * Department data per company. The first four demo packs have none: their data was
 * written for the marketing modules only.
 *
 * Each company's file is filled from its data set. Until then its entry is null and the
 * Company data page says so.
 */

import type { DemoPackId } from '@/lib/demoPack';

import type { CompanyDataset } from './types';
import { cpgDataset } from './cpg';
import { hospitalityDataset } from './hospitality';
import { itservicesDataset } from './itservices';

export type { CompanyColumn, CompanyDataset, CompanyDepartment, CompanyTable } from './types';

const DATASETS: Partial<Record<DemoPackId, CompanyDataset>> = {
  cpg: cpgDataset,
  hospitality: hospitalityDataset,
  itservices: itservicesDataset,
};

export function getCompanyDataset(pack: DemoPackId): CompanyDataset | null {
  return DATASETS[pack] ?? null;
}
