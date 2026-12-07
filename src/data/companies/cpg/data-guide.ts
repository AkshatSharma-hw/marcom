/**
 * Data Guide tab of the Meridian Consumer Group data set (CPG.pdf), as tables.
 *
 * Generated from the extracted text and checked against the totals the tab's own key
 * figures state. Values and labels are the data set's own. Where the extractor scrambled
 * a record, it was reassembled by hand:
 *  - none in this tab.
 */

import type { CompanyDepartment } from '../types';

export const dataGuideDepartment: CompanyDepartment = {
  id: 'data-guide',
  name: 'Data Guide',
  summary: 'Explains every dataset in the demo: what each tab covers, how the tabs connect, the period and conventions used, and what is still being rebuilt. Monthly tabs cover August to October 2026; amounts are in EUR thousands unless stated; consumers and employees appear as IDs only.',
  usedIn: [
    { label: 'Open items as rules: consent review, illustrative prices, trademarks', to: '/rulebook' },
  ],
  tables: [
    {
      id: 'data-guide-open-items',
      title: 'Status and open items',
      description: 'All tabs hold the August to October 2026 data for all five brands, keyed to Master Data as of 31 October 2026.',
      columns: [
        { key: 'item', label: 'Open item' },
      ],
      rows: [
        { item: 'Consent regimes need legal review' },
        { item: 'Prices marked illustrative have no source' },
        { item: 'GTINs are pending' },
        { item: 'USD equivalents for Module 2 are still to be added' },
        { item: 'Trademark checks are needed for Brightwash and Silk Hair' },
      ],
    },
  ],
};
