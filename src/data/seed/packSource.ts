/**
 * ENG-002. Where each named pack's data comes from in the app.
 *
 * Every pack except `default` is its own chunk: its seed (`./packs/<pack>`) and, where the
 * company has one, its department data set (`src/data/companies/<pack>`). A page load
 * fetches only the pack it runs. `src/main.tsx` awaits `loadPack(activeDemoPackId())`
 * before it imports the app, so `getSeedDB()` and `getCompanyDataset()` stay synchronous.
 *
 * Tests read `packSource.eager.ts` instead (alias in vitest.config.ts): there every pack
 * is in memory up front, because tests pin packs with `getPackDB(id)` and reset modules.
 */

import type { CompanyDataset } from '@/data/companies/types';
import type { DemoPackId } from '@/lib/demoPack';
import type { SeedDB } from '../types';

export type NamedPackId = Exclude<DemoPackId, 'default'>;

export interface PackData {
  seed: SeedDB;
  /** The company's department data set; null for the packs written for marketing only. */
  dataset: CompanyDataset | null;
}

const LOADERS: Record<NamedPackId, () => Promise<PackData>> = {
  renewable: async () => ({ seed: (await import('./packs/renewable')).renewablePack, dataset: null }),
  cloud: async () => ({ seed: (await import('./packs/cloud')).cloudPack, dataset: null }),
  lifesciences: async () => ({ seed: (await import('./packs/lifesciences')).lifesciencesPack, dataset: null }),
  cpg: async () => {
    const [seed, data] = await Promise.all([import('./packs/cpg'), import('@/data/companies/cpg')]);
    return { seed: seed.cpgPack, dataset: data.cpgDataset };
  },
  hospitality: async () => {
    const [seed, data] = await Promise.all([import('./packs/hospitality'), import('@/data/companies/hospitality')]);
    return { seed: seed.hospitalityPack, dataset: data.hospitalityDataset };
  },
  itservices: async () => {
    const [seed, data] = await Promise.all([import('./packs/itservices'), import('@/data/companies/itservices')]);
    return { seed: seed.itservicesPack, dataset: data.itservicesDataset };
  },
};

const loaded: Partial<Record<NamedPackId, PackData>> = {};

/** Fetches a pack's data once. The default pack is part of the app and needs no load. */
export async function loadPack(id: DemoPackId): Promise<void> {
  if (id === 'default' || loaded[id]) return;
  loaded[id] = await LOADERS[id]();
}

/** A pack's data if it has been loaded, else undefined. */
export function loadedPack(id: NamedPackId): PackData | undefined {
  return loaded[id];
}
