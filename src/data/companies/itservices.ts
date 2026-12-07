/**
 * Halvern Technologies Group GmbH: every tab of the user's IT services data set
 * (IT Services, 53 pages, Synthetic, as of 5 November 2026), as tables.
 *
 * One file per tab or pair of tabs under `./itservices/`, in the data set's own tab
 * order. The tables keep the data set's keys (BU-01, BR-01, RT-01, SUP-01, PD-HM-01,
 * ...), numbers and labels; the pack in `src/data/seed/packs/itservices.ts` maps those
 * keys onto the app's ids (BR-01 is BRD-001, DE is REG-DE, CMP-01 is CMP-001, AST-001
 * and PER-01 keep their numbers) and says which of its records come from which table.
 *
 * Budget and spend columns carry `restricted: 'budget'`. The data set holds no personal
 * data and names people by role only; the one individual record (IND-00412 and its
 * household) carries `restricted: 'personal'`.
 */

import type { CompanyDataset } from './types';
import { masterDataDepartment, identityDepartment, dataGuideDepartment } from './itservices/master-data';
import { strategyDepartment, hrDepartment } from './itservices/strategy-hr';
import { salesCommercialDepartment, financeDepartment } from './itservices/commercial';
import { productDevelopmentDepartment, legalDepartment } from './itservices/product-legal';
import { customerEngagementDepartment, operationsDepartment, procurementDepartment } from './itservices/operations';
import { marketingToolDemoDepartment } from './itservices/marketing-tool-demo';

export const itservicesDataset: CompanyDataset = {
  pack: 'itservices',
  company: 'Halvern Technologies Group GmbH',
  asOf: '2026-11-05',
  syntheticNote: 'All data is Synthetic. Halvern Technologies Group GmbH is fictional; no real company data, real people or live system connections.',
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
