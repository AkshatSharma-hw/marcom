/**
 * Identity tab of the Meridian Consumer Group data set (CPG.pdf), as tables.
 *
 * Generated from the extracted text and checked against the totals the tab's own key
 * figures state. Values and labels are the data set's own. Where the extractor scrambled
 * a record, it was reassembled by hand:
 *  - none in this tab.
 */

import type { CompanyDepartment } from '../types';

export const identityDepartment: CompanyDepartment = {
  id: 'identity',
  name: 'Identity',
  summary: 'Reference text: the Global Enterprise Data Architect role, the company profile for Meridian Consumer Group, the departments and what each holds, and the data standards that apply to every tab.',
  usedIn: [
    { label: 'Organisation and brands', to: '/strategy' },
  ],
  tables: [
    {
      id: 'identity-company-profile',
      title: 'Company profile',
      columns: [
        { key: 'item', label: 'Item' },
        { key: 'value', label: 'Value' },
      ],
      rows: [
        { item: 'Name', value: 'Meridian Consumer Group (a placeholder, so the data is clearly synthetic)' },
        { item: 'Structure', value: 'Three business groups: Home Care, Beauty & Personal Care, and Foods & Refreshment' },
        { item: 'Brand portfolio', value: 'Around 40 brands across mass, mid and premium price tiers, with global, regional and local brands' },
        { item: 'Geography', value: 'About six regions (Europe, North America, Latin America, South Asia, Africa and Middle East, Asia Pacific) and roughly 30 countries' },
        { item: 'Scale', value: 'Hundreds of manufacturing and distribution sites, thousands of SKUs, millions of retail outlet transactions a year, a multi-tier supplier base' },
        { item: 'Reporting currency', value: 'EUR' },
        { item: 'Demo scope', value: 'Five brands (Sparkle Dish, Glow Pure, Hearth Tea, Brightwash, Silk Hair), four markets, as of 31 October 2026' },
      ],
    },
    {
      id: 'identity-departments',
      title: 'Departments and their data',
      columns: [
        { key: 'department', label: 'Department' },
        { key: 'holds', label: 'Holds' },
      ],
      rows: [
        { department: 'Finance', holds: 'General ledger, P&L by brand and market, cost centers, intercompany transactions, FX rates, and budgets vs. actuals' },
        { department: 'Sales & Commercial', holds: 'Sell-in and sell-out, retailer and distributor master data, promotions, pricing, trade spend, and market share' },
        { department: 'Supply Chain and Manufacturing', holds: 'Plants, production lines, batch and lot records, OEE, inventory, forecasts, logistics, and warehouse data' },
        { department: 'Marketing', holds: 'Campaign spend, media plans, brand health metrics, consumer panel data, and launch timelines' },
        { department: 'R&D and Product Development', holds: 'Formulations, ingredient specs, stability tests, claims substantiation, and innovation stage gates' },
        { department: 'Procurement', holds: 'Supplier master, purchase orders, contracts, raw material pricing, and spend categories' },
        { department: 'HR', holds: 'Headcount, org hierarchy, roles, grades, attrition, and training records' },
        { department: 'Sustainability and Compliance', holds: 'Carbon emissions by site, water and waste metrics, packaging recyclability, plastic commitments, and regulatory filings' },
        { department: 'Customer Service and Quality', holds: 'Consumer complaints, quality incidents, and recall records' },
        { department: 'Strategy', holds: 'Strategic initiatives, portfolio roles, market share tracking, scenario planning, and the acquisition and market-entry pipeline' },
      ],
    },
    {
      id: 'identity-data-standards',
      title: 'Data standards',
      columns: [
        { key: 'standard', label: 'Standard' },
      ],
      rows: [
        { standard: 'Consistent master keys across departments: brand IDs, SKU codes, plant codes, market codes, and fiscal calendar periods' },
        { standard: 'Realistic distributions, seasonality, and outliers instead of uniform random values' },
        { standard: 'Referential integrity, so a sales record always links to a valid SKU, market, and period' },
        { standard: 'Multi-currency with stated FX conventions and a consistent fiscal calendar' },
        { standard: 'Clear labeling of all records as synthetic' },
      ],
    },
  ],
};
