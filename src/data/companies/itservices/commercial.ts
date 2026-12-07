/**
 * Sales & Commercial and Finance tabs of the Halvern data set, as tables. Amounts are
 * thousands EUR unless a column says otherwise. Trade spend, budgets and intercompany
 * charges follow the budget mask.
 */

import type { CompanyDepartment } from '../types';
import { facts, num, spend, table, text } from './table';

export const salesCommercialDepartment: CompanyDepartment = {
  id: 'sales-commercial',
  name: 'Sales & Commercial',
  summary:
    'Price list, sell-out, sell-in, trade promotions, channel mix, and distribution. Periods: monthly August to October 2026, year to date January to October 2026. UK prices are set in GBP; EUR equivalents use October FX (GBP to EUR 1.158).',
  usedIn: [
    { label: 'Accounts and partners', to: '/accounts' },
    { label: 'Retail and partner connectors', to: '/connectors' },
    { label: 'Campaigns built on trade promotions', to: '/campaigns' },
  ],
  tables: [
    table(
      'sales-price-list',
      'Price list',
      [
        text('sku', 'SKU'),
        text('product', 'Product'),
        text('brand', 'Brand'),
        text('productLink', 'Product link'),
        text('unit', 'Unit'),
        num('eurList', 'EUR list', 'EUR'),
        num('gbpList', 'UK list', 'GBP'),
        num('eurEquivalent', 'UK list, EUR equivalent', 'EUR'),
      ],
      [
        ['SKU-HM-001', 'Managed Core Service', 'BR-01', 'PD-HM-01', 'Per managed endpoint per month', 18.5, 16.0, 18.53],
        ['SKU-HM-002', 'Managed Service Desk Premium', 'BR-01', 'PD-HM-02', 'Per user per month', 9.8, 8.5, 9.84],
        ['SKU-HC-001', 'Cloud Migration Assessment', 'BR-02', 'PD-HC-01', 'Fixed fee per project', 42000, 36000, 41688],
        ['SKU-HC-002', 'Cloud Platform Operations', 'BR-02', 'PD-HC-02', 'Per workload per month', 310, 265, 307],
        ['SKU-HS-001', 'Managed Detection and Response', 'BR-03', 'PD-HS-01', 'Per endpoint per month', 14.2, 12.3, 14.24],
        ['SKU-HS-002', 'Compliance Pack ISO 27001', 'BR-03', 'PD-HS-02', 'Per annual subscription', 58000, 50000, 57900],
        ['SKU-TM-001', 'Home Connect Plus', 'BR-04', 'PD-TM-01', 'Per home per month', 29.9, 25.0, 28.95],
        ['SKU-TM-002', 'Small Business Connect', 'BR-04', 'PD-TM-02', 'Per site per month', 49.0, 42.0, 48.64],
      ],
      'Eight SKUs, one per marketing SKU, each linked to a brand and a Product Development record.',
    ),
    table(
      'sales-gross-by-brand-month',
      'Gross sales by brand and month (Finance gross sales)',
      [text('month', 'Month'), num('br01', 'BR-01', 'EUR thousands'), num('br02', 'BR-02', 'EUR thousands'), num('br03', 'BR-03', 'EUR thousands'), num('br04', 'BR-04', 'EUR thousands'), num('total', 'Total', 'EUR thousands')],
      [
        ['2026-08', 14200, 9100, 6300, 3900, 33500],
        ['2026-09', 14600, 9500, 6400, 3700, 34200],
        ['2026-10', 15100, 9900, 6650, 3850, 35500],
      ],
    ),
    table(
      'sales-sell-out-october',
      'Sell-out by channel partner, brand and month (October 2026)',
      [text('channelId', 'Channel ID'), text('partner', 'Channel partner'), text('brand', 'Brand'), num('value', 'Gross sell-out', 'EUR thousands'), num('share', 'Share of October gross sales', '%')],
      [
        ['RT-01', 'Nordlicht Industrie AG', 'BR-01', 5600, 15.8],
        ['RT-01', 'Nordlicht Industrie AG', 'BR-02', 3700, 10.4],
        ['RT-01', 'Nordlicht Industrie AG', 'BR-03', 2100, 5.9],
        ['RT-02', 'Seine Logistique SAS', 'BR-01', 4300, 12.1],
        ['RT-02', 'Seine Logistique SAS', 'BR-02', 2600, 7.3],
        ['RT-03', 'Zeeland Health NV', 'BR-01', 3100, 8.7],
        ['RT-03', 'Zeeland Health NV', 'BR-03', 1650, 4.6],
        ['RT-04', 'Thames Retail Group Ltd', 'BR-04', 3850, 10.8],
        ['DS-01', 'Brightpath Distribution GmbH', 'BR-02', 3600, 10.1],
        ['DS-01', 'Brightpath Distribution GmbH', 'BR-03', 1500, 4.2],
        ['DS-02', 'Rivage Channel SARL', 'BR-01', 2100, 5.9],
        ['DS-02', 'Rivage Channel SARL', 'BR-03', 1400, 3.9],
        ['Total', '', '', 35500, 99.7],
      ],
      'Shares use October Finance gross sales of 35,500 as the denominator and are rounded to one decimal place, so they add to 99.7 percent.',
    ),
    table(
      'sales-sell-in-october',
      'Sell-in by customer and distributor (October 2026)',
      [text('id', 'ID'), text('name', 'Name'), text('route', 'Route'), num('value', 'Sell-in', 'EUR thousands')],
      [
        ['RT-01', 'Nordlicht Industrie AG', 'Direct', 8600],
        ['RT-02', 'Seine Logistique SAS', 'Direct', 6000],
        ['RT-03', 'Zeeland Health NV', 'Direct', 5000],
        ['RT-04', 'Thames Retail Group Ltd', 'Direct', 7200],
        ['Subtotal', 'Direct to customers', 'Direct', 26800],
        ['DS-01', 'Brightpath Distribution GmbH', 'Distributor', 5300],
        ['DS-02', 'Rivage Channel SARL', 'Distributor', 3400],
        ['Subtotal', 'To distributors', 'Distributor', 8700],
        ['Total', 'Total sell-in', '', 35500],
      ],
      'Total sell-in equals October sell-out. Sell-in and sell-out differ by month in practice; the demo sets them equal for October only.',
    ),
    table(
      'sales-trade-promotions',
      'Trade promotions (October 2026)',
      [
        text('id', 'ID'),
        text('promotion', 'Promotion'),
        text('channelId', 'Channel ID'),
        text('brand', 'Brand'),
        spend('planned', 'Planned'),
        spend('actual', 'Actual'),
        num('uplift', 'Uplift', '%'),
        text('windowStart', 'Window start'),
        text('windowEnd', 'Window end'),
        text('status', 'Status'),
      ],
      [
        ['TP-01', 'Partner renewal bonus', 'RT-01', 'BR-01', 420, 455, 3.1, '2026-09-01', '2026-10-31', 'Expired'],
        ['TP-02', 'Cloud migration credit', 'DS-01', 'BR-02', 300, 240, 4.8, '2026-10-01', '2026-10-31', 'Expired'],
        ['TP-03', 'Security bundle promotion', 'RT-03', 'BR-03', 180, 190, 6.2, '2026-10-15', '2026-11-30', 'Active'],
        ['TP-04', 'Winter broadband offer', 'RT-04', 'BR-04', 260, 395, 9.4, '2026-10-01', '2026-12-15', 'Active'],
        ['TP-05', 'Distributor volume rebate', 'DS-02', 'BR-01', 150, 150, 2.0, '2026-10-01', '2026-12-31', 'Active'],
        ['Total', '', '', '', 1310, 1430, null, '', '', ''],
      ],
      'Over plan by 120 (9.2 percent). Trade spend is 4.0 percent of October gross sales. Uplift is measured against planned baseline sales and is not audited.',
    ),
    table(
      'sales-channel-mix',
      'Channel mix (October 2026)',
      [text('route', 'Route'), num('value', 'Sell-in', 'EUR thousands'), num('share', 'Share of sell-in', '%')],
      [
        ['Direct to customers', 26800, 75.5],
        ['Through distributors', 8700, 24.5],
      ],
    ),
    table(
      'sales-brand-share',
      'Sell-out by brand, share of October gross sales',
      [text('brand', 'Brand'), num('share', 'Share', '%')],
      [
        ['BR-01', 42.5],
        ['BR-02', 27.9],
        ['BR-03', 18.7],
        ['BR-04', 10.8],
      ],
    ),
    table(
      'sales-distribution',
      'Distribution (October 2026)',
      [text('id', 'ID'), text('measure', 'Measure'), num('active', 'Active'), num('target', 'Target')],
      [
        ['DS-01', 'Active resellers, Brightpath Distribution GmbH', 210, 240],
        ['DS-02', 'Active resellers, Rivage Channel SARL', 145, 160],
        ['RT-01 to RT-04', 'Active direct customer accounts', 4, 4],
      ],
      'Active resellers: 355 against a target of 400. The reseller target needs sign-off from the distribution lead.',
    ),
  ],
};

export const financeDepartment: CompanyDepartment = {
  id: 'finance',
  name: 'Finance',
  summary:
    'FX rates, P&L by brand and market, budget against actuals, intercompany charges, and a general ledger sample. COGS is set at 62.5 percent of net sales for every brand and market, a planning assumption.',
  usedIn: [
    { label: 'Marketing finance', to: '/finance' },
    { label: 'Budget', to: '/budget' },
    { label: 'Board reports', to: '/reports' },
  ],
  tables: [
    table(
      'finance-fx',
      'FX rates, August to October 2026',
      [text('month', 'Month'), num('rate', 'GBP to EUR')],
      [
        ['2026-08', 1.157],
        ['2026-09', 1.162],
        ['2026-10', 1.158],
      ],
      'October UK gross sales: EUR 3,850k, equal to GBP 3,325k at 1.158.',
    ),
    table(
      'finance-pnl-brand-october',
      'P&L by brand (October 2026)',
      [text('brand', 'Brand'), num('gross', 'Gross', 'EUR thousands'), num('trade', 'Trade', 'EUR thousands'), num('net', 'Net', 'EUR thousands'), num('cogs', 'COGS', 'EUR thousands'), num('margin', 'Margin', 'EUR thousands'), num('tradeIntensity', 'Trade intensity', '%')],
      [
        ['BR-01 Halvern Managed', 15100, 605, 14495, 9060, 5435, 4.0],
        ['BR-02 Halvern Cloud', 9900, 240, 9660, 6040, 3620, 2.4],
        ['BR-03 Halvern Secure', 6650, 190, 6460, 4040, 2420, 2.9],
        ['BR-04 Tidemark Home Connect', 3850, 395, 3455, 2160, 1295, 10.3],
        ['Total', 35500, 1430, 34070, 21300, 12770, 4.0],
      ],
      'Trade spend is promotion spend from Sales & Commercial.',
    ),
    table(
      'finance-pnl-market-october',
      'P&L by market (October 2026)',
      [text('market', 'Market'), num('gross', 'Gross', 'EUR thousands'), num('trade', 'Trade', 'EUR thousands'), num('net', 'Net', 'EUR thousands'), num('cogs', 'COGS', 'EUR thousands'), num('margin', 'Margin', 'EUR thousands'), num('tradeIntensity', 'Trade intensity', '%')],
      [
        ['DE', 16500, 695, 15805, 9884, 5921, 4.2],
        ['FR', 10400, 150, 10250, 6406, 3844, 1.4],
        ['NL', 4750, 190, 4560, 2850, 1710, 4.0],
        ['UK', 3850, 395, 3455, 2160, 1295, 10.3],
        ['Total', 35500, 1430, 34070, 21300, 12770, null],
      ],
      'Market totals equal brand totals.',
    ),
    table(
      'finance-pnl-month',
      'P&L by month and year to date',
      [text('period', 'Period'), num('gross', 'Gross', 'EUR thousands'), num('trade', 'Trade', 'EUR thousands'), num('net', 'Net', 'EUR thousands'), num('cogs', 'COGS', 'EUR thousands'), num('margin', 'Margin', 'EUR thousands')],
      [
        ['2026-08', 33500, 1300, 32200, 20125, 12075],
        ['2026-09', 34200, 1360, 32840, 20525, 12315],
        ['2026-10', 35500, 1430, 34070, 21300, 12770],
        ['YTD 2026-01 to 2026-10', 338200, 12400, 325800, 203625, 122175],
      ],
      'Year-to-date trade intensity 3.7 percent. October margin is 37.5 percent of net sales.',
    ),
    table(
      'finance-budget-vs-actual',
      'Budget against actuals',
      [text('measure', 'Measure'), spend('budget', 'Budget'), spend('actual', 'Actual'), spend('variance', 'Variance'), num('variancePct', 'Variance', '%')],
      [
        ['Gross sales, October 2026', 35000, 35500, 500, 1.4],
        ['Gross sales, year to date', 336000, 338200, 2200, 0.7],
        ['Margin, year to date', 120000, 122175, 2175, 1.8],
      ],
    ),
    table(
      'finance-intercompany',
      'Intercompany charges (October 2026)',
      [text('from', 'From'), text('service', 'Shared service'), spend('bu01', 'BU-01'), spend('bu02', 'BU-02'), spend('bu03', 'BU-03'), spend('bu04', 'BU-04'), spend('subtotal', 'Subtotal')],
      [
        ['CC-901', 'Corporate Finance', 1200, 900, 650, 250, 3000],
        ['CC-902', 'Human Resources', 300, 300, 120, 80, 800],
        ['CC-903', 'Marketing', 200, 150, 150, 100, 600],
        ['CC-904', 'Legal and Compliance', 120, 120, 110, 50, 400],
        ['Total', '', null, null, null, null, 4800],
      ],
      'Each charge has an equal and opposite entry in the shared cost centre, so the group net is zero.',
    ),
    table(
      'finance-gl-sample',
      'General ledger sample (October 2026)',
      [text('je', 'Journal'), text('debit', 'Debit account'), num('debitAmount', 'Debit', 'EUR thousands'), text('credit', 'Credit account'), num('creditAmount', 'Credit', 'EUR thousands'), text('description', 'Description')],
      [
        ['JE-2026-10-0001', '1200 Receivables', 16500, '4000 Gross sales', 16500, 'Oct gross sales invoices, DE'],
        ['JE-2026-10-0002', '4100 Trade deductions', 1430, '2300 Accrued trade', 1430, 'October promotion accrual'],
        ['JE-2026-10-0003', '6200 Intercompany cost, BU-01', 1200, '6100 Intercompany income, CC-901', 1200, 'Corporate Finance recharge'],
        ['JE-2026-10-0004', '5000 COGS', 21300, '2000 Inventory and payables', 21300, 'October cost of sales'],
        ['Totals', '', 40430, '', 40430, 'Every journal balances'],
      ],
    ),
    facts('finance-materials-share', 'Materials share of COGS (October 2026)', [
      ['COGS', 'EUR 21,300k'],
      ['Materials share of COGS', '58%'],
      ['Materials', 'EUR 12,354k'],
      ['Reconciliation', 'The Procurement tab reconciles its October purchase orders to this figure.'],
    ]),
  ],
};
