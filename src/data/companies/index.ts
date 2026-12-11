/**
 * Department data per company. The first four demo packs have none: their data was
 * written for the marketing modules only.
 *
 * Each company's file is filled from its data set. Until then its entry is null and the
 * Company data page says so.
 *
 * ENG-002. A company's data set is part of its pack's chunk (`src/data/seed/packSource.ts`),
 * so a page load fetches only the active company's tables.
 */

import type { DemoPackId } from '@/lib/demoPack';
import { loadedPack } from '@/data/seed/packSource';

import type { CompanyDataset } from './types';

export type { CompanyColumn, CompanyDataset, CompanyDepartment, CompanyTable } from './types';

export function getCompanyDataset(pack: DemoPackId): CompanyDataset | null {
  if (pack === 'default') return null;
  const data = loadedPack(pack);
  if (!data) {
    throw new Error(
      `[companies] Pack '${pack}' is not loaded. Call loadPack('${pack}') from src/data/seed/packSource.ts first; src/main.tsx does this for the active pack.`,
    );
  }
  return data.dataset;
}
