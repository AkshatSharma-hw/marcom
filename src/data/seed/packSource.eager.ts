/**
 * ENG-002. The test build of `packSource.ts` (see the alias in vitest.config.ts): every
 * named pack is imported up front, so `getPackDB(id)` and `getCompanyDataset(id)` answer
 * for any pack without a load.
 */

import { cpgDataset } from '@/data/companies/cpg';
import { hospitalityDataset } from '@/data/companies/hospitality';
import { itservicesDataset } from '@/data/companies/itservices';
import type { DemoPackId } from '@/lib/demoPack';
import type { NamedPackId, PackData } from './packSource';
import { renewablePack } from './packs/renewable';
import { cloudPack } from './packs/cloud';
import { lifesciencesPack } from './packs/lifesciences';
import { cpgPack } from './packs/cpg';
import { hospitalityPack } from './packs/hospitality';
import { itservicesPack } from './packs/itservices';

export type { NamedPackId, PackData } from './packSource';

const PACKS: Record<NamedPackId, PackData> = {
  renewable: { seed: renewablePack, dataset: null },
  cloud: { seed: cloudPack, dataset: null },
  lifesciences: { seed: lifesciencesPack, dataset: null },
  cpg: { seed: cpgPack, dataset: cpgDataset },
  hospitality: { seed: hospitalityPack, dataset: hospitalityDataset },
  itservices: { seed: itservicesPack, dataset: itservicesDataset },
};

export async function loadPack(_id: DemoPackId): Promise<void> {
  /* every pack is already in memory */
}

export function loadedPack(id: NamedPackId): PackData | undefined {
  return PACKS[id];
}
