/**
 * Harbourline Hospitality Group: every tab of the user's hospitality data set
 * (Hospitality.pdf, as of 6 November 2026), as tables, in the data set's tab order.
 *
 * The tables keep the data set's own keys (BR-LUM, RT-OTA1, PL-LUM-BER, ...), numbers and
 * labels. The pack in `src/data/seed/packs/hospitality.ts` maps the keys onto the app's
 * ids (BR-LUM is BRD-LUM, market DE is REG-DE, PS-B2C-01 is PER-001, KPI-01 is KPI-001)
 * and its header says which records come from which table.
 *
 * Budget and spend columns carry `restricted: 'budget'`. The data set holds no guest
 * contact details; the complaint case summaries, which describe individual guests'
 * complaints, carry `restricted: 'personal'`.
 */

import type { CompanyDataset } from './types';
import { masterDataDepartment } from './hospitality/master-data';
import { dataGuideDepartment, identityDepartment } from './hospitality/identity-guide';
import { hrDepartment, strategyDepartment } from './hospitality/strategy-hr';
import { financeDepartment, salesCommercialDepartment } from './hospitality/sales-finance';
import { legalDepartment, productDevelopmentDepartment } from './hospitality/product-legal';
import { customerEngagementDepartment, operationsDepartment, procurementDepartment } from './hospitality/engagement-operations';
import { marketingToolDemoDepartment } from './hospitality/marketing-tool-demo';

export const hospitalityDataset: CompanyDataset = {
  pack: 'hospitality',
  company: 'Harbourline Hospitality Group',
  asOf: '2026-11-06',
  syntheticNote:
    'Synthetic. Harbourline Hospitality Group, its brands, its booking and distribution partners, its suppliers, and every person named in the dataset are fictional. Figures are illustrative.',
  departments: [
    masterDataDepartment,
    identityDepartment,
    dataGuideDepartment,
    strategyDepartment,
    hrDepartment,
    salesCommercialDepartment,
    financeDepartment,
    productDevelopmentDepartment,
    legalDepartment,
    customerEngagementDepartment,
    operationsDepartment,
    procurementDepartment,
    marketingToolDemoDepartment,
  ],
};
