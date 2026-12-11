/**
 * Meridian Consumer Group: every tab of the user's CPG data set (CPG.pdf), as tables.
 *
 * One file per tab under `./cpg/`, in the data set's own tab order. The tables keep the
 * data set's keys (SD-001, IN, RT-IN-001, ...), numbers and labels; the pack in
 * `src/data/seed/packs/cpg.ts` maps those keys onto the app's ids (SD-001 is BRD-001, IN
 * is REG-IN, and so on) and says which of its records come from which table.
 *
 * Budget and spend columns carry `restricted: 'budget'`. The data set holds no consumer
 * contact details; the complaint case summaries, which are consumers' own reports, carry
 * `restricted: 'personal'`.
 */

import type { CompanyDataset } from './types';
import { identityDepartment } from './cpg/identity';
import { masterDataDepartment } from './cpg/master-data';
import { dataGuideDepartment } from './cpg/data-guide';
import { financeDepartment } from './cpg/finance';
import { salesCommercialDepartment } from './cpg/sales-commercial';
import { procurementDepartment } from './cpg/procurement';
import { logisticsSupplyChainDepartment } from './cpg/logistics-supply-chain';
import { hrDepartment } from './cpg/hr';
import { strategyDepartment } from './cpg/strategy';
import { rdProductDevelopmentDepartment } from './cpg/rd-product-development';
import { legalDepartment } from './cpg/legal';
import { customerEngagementDepartment } from './cpg/customer-engagement';
import { marketingToolDemoDepartment } from './cpg/marketing-tool-demo';

export const cpgDataset: CompanyDataset = {
  pack: 'cpg',
  company: 'Meridian Consumer Group',
  asOf: '2026-10-31',
  // The data set's label also names the real company it is not; that name is left out here.
  syntheticNote: 'Meridian Consumer Group data set, as of Oct 31, 2026.',
  departments: [
    identityDepartment,
    masterDataDepartment,
    dataGuideDepartment,
    financeDepartment,
    salesCommercialDepartment,
    procurementDepartment,
    logisticsSupplyChainDepartment,
    hrDepartment,
    strategyDepartment,
    rdProductDevelopmentDepartment,
    legalDepartment,
    customerEngagementDepartment,
    marketingToolDemoDepartment,
  ],
};
