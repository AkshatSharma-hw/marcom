/** Sales & Commercial (Synthetic) and Finance (Synthetic). */

import type { CompanyDepartment } from '../types';
import { num, spend, table, text } from './table';

export const salesCommercialDepartment: CompanyDepartment = {
  id: 'sales-commercial',
  name: 'Sales & Commercial',
  summary:
    'How the group sells: the price list for the marketing SKUs, sell-out by brand, channel and month, sell-in by partner net of commission, trade promotions, the trade spend build-up, channel mix, distribution and the commission contract run-rates Legal uses. Gross sales YTD EUR 340,850 thousand across 1,877,691 stays; direct share of stays 34.6%.',
  usedIn: [
    { label: 'Performance (monthly stays and gross sales by brand)', to: '/performance' },
    { label: 'Connectors (booking channels as retailers)', to: '/connectors' },
    { label: 'Commerce', to: '/commerce' },
    { label: 'Playbook evidence (promotion stays uplift)', to: '/learning' },
  ],
  tables: [
    table('sc-price-list', 'Price list (SKUs linked to Product Development records)', 'List prices in local currency, with the October 2026 FX rate applied for EUR (GBP 1.1588 and CHF 1.0449 EUR per unit).', [
      text('sku_id', 'SKU ID'), text('product_id', 'Product ID'), text('brand_id', 'Brand ID'), text('market', 'Market'), text('description', 'Description'), num('list_price_local', 'List price (local)'), text('currency', 'Currency'), num('eur_at_october_fx', 'EUR at October FX', 'EUR'),
    ], [
      ['SKU-LUM-STD', 'PD-LUM-ROOM-STD', 'BR-LUM', 'DE', 'Standard room, per night', 129.0, 'EUR', 129.0],
      ['SKU-LUM-BIZ', 'PD-LUM-ROOM-BIZ', 'BR-LUM', 'NL', 'Business room, per night', 149.0, 'EUR', 149.0],
      ['SKU-LUM-BRK', 'PD-LUM-PKG-BRK', 'BR-LUM', 'DE', 'Breakfast add-on, per guest per day', 19.5, 'EUR', 19.5],
      ['SKU-TDW-SEA', 'PD-TDW-ROOM-SEA', 'BR-TDW', 'ES', 'Sea-view room, per night', 239.0, 'EUR', 239.0],
      ['SKU-TDW-SPA', 'PD-TDW-PKG-SPA', 'BR-TDW', 'ES', 'Spa package, three nights', 690.0, 'EUR', 690.0],
      ['SKU-ASR-1BR', 'PD-ASR-APT-1BR', 'BR-ASR', 'UK', 'One-bedroom apartment, per night', 165.0, 'GBP', 191.2],
      ['SKU-ASR-CORP', 'PD-ASR-CORP-RATE', 'BR-ASR', 'UK', 'Corporate monthly rate, one-bedroom', 3900.0, 'GBP', 4519.32],
      ['SKU-MRD-DAY', 'PD-MRD-MEET-DAY', 'BR-MRD', 'CH', 'Meeting room day rate', 1240.0, 'CHF', 1295.68],
      ['SKU-MRD-GALA', 'PD-MRD-FB-GALA', 'BR-MRD', 'CH', 'Gala dinner, per guest', 118.0, 'CHF', 123.3],
    ]),
    table('sc-sellout-brand-channel', 'Sell-out by brand and channel, year to date (share of Finance gross sales)', 'Stays are the unit of sale. Channel shares by brand are assumptions for the demo.', [
      text('brand_id', 'Brand ID'), text('channel', 'Channel'), num('stays', 'Stays'), num('gross_sales', 'Gross sales', 'EUR thousands'), num('share_of_brand_pct', 'Share of Finance gross, brand', '%'),
    ], [
      ['BR-LUM', 'RT-DIR', 418840, 57800, 42.5],
      ['BR-LUM', 'RT-OTA1', 344927, 47600, 35.0],
      ['BR-LUM', 'RT-OTA2', 221740, 30600, 22.5],
      ['BR-LUM', 'total', 985507, 136000, 100.0],
      ['BR-TDW', 'RT-DIR', 150857, 36960, 40.0],
      ['BR-TDW', 'RT-OTA1', 132000, 32340, 35.0],
      ['BR-TDW', 'RT-OTA2', 94286, 23100, 25.0],
      ['BR-TDW', 'total', 377143, 92400, 100.0],
      ['BR-ASR', 'RT-DIR', 79711, 15145, 26.0],
      ['BR-ASR', 'RT-CRP', 104237, 19805, 34.0],
      ['BR-ASR', 'RT-OTA1', 122631, 23300, 40.0],
      ['BR-ASR', 'total', 306579, 58250, 100.0],
      ['BR-MRD', 'RT-CRP', 114654, 29810, 55.0],
      ['BR-MRD', 'RT-GDS', 93808, 24390, 45.0],
      ['BR-MRD', 'total', 208462, 54200, 100.0],
      ['Group', 'total', 1877691, 340850, null],
    ]),
    table('sc-sellout-brand-month', 'Sell-out by brand and month (August to October 2026)', 'Monthly stays are gross sales divided by the brand\'s average rate per stay: EUR 138 Lumen, EUR 245 Tidewater, EUR 190 Aster, EUR 260 Meridian. The share is 100.0 because Finance reports the same gross sales.', [
      text('month', 'Month'), text('brand_id', 'Brand ID'), num('gross_sales', 'Gross sales', 'EUR thousands'), num('stays', 'Stays'), num('share_pct', 'Share of Finance gross, month and brand', '%'),
    ], [
      ['2026-08', 'BR-LUM', 17900, 129710, 100.0],
      ['2026-08', 'BR-TDW', 16200, 66122, 100.0],
      ['2026-08', 'BR-ASR', 7300, 38421, 100.0],
      ['2026-08', 'BR-MRD', 7000, 26923, 100.0],
      ['2026-08', 'total', 48400, 261176, null],
      ['2026-09', 'BR-LUM', 14600, 105797, 100.0],
      ['2026-09', 'BR-TDW', 8900, 36327, 100.0],
      ['2026-09', 'BR-ASR', 6500, 34211, 100.0],
      ['2026-09', 'BR-MRD', 6900, 26538, 100.0],
      ['2026-09', 'total', 36900, 202873, null],
      ['2026-10', 'BR-LUM', 13800, 100000, 100.0],
      ['2026-10', 'BR-TDW', 6400, 26122, 100.0],
      ['2026-10', 'BR-ASR', 6250, 32895, 100.0],
      ['2026-10', 'BR-MRD', 6600, 25385, 100.0],
      ['2026-10', 'total', 33050, 184402, null],
    ]),
    table('sc-sellin-partner', 'Sell-in by partner, net of commission (year to date)', 'Commission is the partner\'s share of its sell-out gross.', [
      text('partner_id', 'Partner ID'), text('partner', 'Partner'), text('type', 'Type'), num('sellout_gross', 'Sell-out gross', 'EUR thousands'), num('commission_pct', 'Commission', '%'), spend('commission', 'Commission'), num('sellin_net', 'Sell-in net', 'EUR thousands'),
    ], [
      ['RT-DIR', 'Harbourline direct web and app', 'Direct', 109905, 0, 0, 109905],
      ['RT-CRP', 'Corporate direct accounts', 'Direct, account-based', 49615, 0, 0, 49615],
      ['RT-OTA1', 'Stellar Booking Hub', 'Online travel agency', 103240, 16, 16518, 86722],
      ['RT-OTA2', 'Wayfinder Travel', 'Online travel agency', 53700, 17, 9129, 44571],
      ['RT-GDS', 'Meridian GDS Connect', 'Global distribution system', 24390, 9, 2195, 22195],
      ['Total', null, null, 340850, null, 27842, 313008],
    ]),
    table('sc-distributor-memo', 'Distributor sell-in (memo only)', 'Distributor allotments are sold to guests through RT-OTA2, so their stays are already inside RT-OTA2 sell-out and are not added again.', [
      text('ds_id', 'DS ID'), text('name', 'Name'), text('type', 'Type'), num('wholesale_sellin', 'Wholesale sell-in', 'EUR thousands'), num('allowance_pct', 'Allowance', '%'), spend('allowance', 'Allowance'), text('added_to_sellout', 'Added to sell-out'),
    ], [
      ['DS-TOP', 'Compass Tour Operators', 'Tour operator, wholesale', 14800, 4, 592, 'not added'],
      ['DS-NWT', 'Northfield Wholesale Travel', 'Package wholesaler', 9350, 4, 374, 'not added'],
    ]),
    table('sc-promotions', 'Trade promotions, planned and actual spend, and stays uplift (year to date)', 'Uplift is the change in stays against a baseline, not a return on spend. All promotions ended on or before 31 October 2026.', [
      text('promo_id', 'Promo ID'), text('promotion', 'Promotion'), text('brand_id', 'Brand ID'), text('channel', 'Channel'), spend('planned', 'Planned'), spend('actual', 'Actual'), num('spend_variance_pct', 'Spend variance', '%'), num('stays_uplift_pct', 'Stays uplift', '%'),
    ], [
      ['PR-2026-01', 'Spring direct offer', 'BR-LUM', 'RT-DIR', 2400, 2610, 8.8, 6.1],
      ['PR-2026-02', 'Summer featured rate', 'BR-LUM', 'RT-OTA1', 3800, 4120, 8.4, 4.2],
      ['PR-2026-03', 'Tidewater early booking', 'BR-TDW', 'RT-DIR', 3600, 3980, 10.6, 7.9],
      ['PR-2026-04', 'Coastal OTA deal', 'BR-TDW', 'RT-OTA2', 2500, 2870, 14.8, 3.1],
      ['PR-2026-05', 'Aster corporate rate', 'BR-ASR', 'RT-CRP', 1000, 1190, 19.0, 2.8],
      ['PR-2026-06', 'Meridian GDS incentive', 'BR-MRD', 'RT-GDS', 1600, 1780, 11.3, 5.4],
      ['PR-2026-07', 'Lumen autumn breakfast', 'BR-LUM', 'RT-DIR', 3600, 4253, 18.1, 6.6],
      ['Total', null, null, null, 18500, 20803, 12.4, null],
    ]),
    table('sc-trade-spend', 'Trade spend build-up (year to date, reconciles to Finance trade intensity)', 'Total trade spend is 15.2% of gross sales of EUR 340,850 thousand.', [
      text('component', 'Component'), text('basis', 'Basis'), spend('amount', 'Amount'), num('share_of_gross_pct', 'Share of gross', '%'),
    ], [
      ['Channel commissions', 'OTA1 16%, OTA2 17%, GDS 9% of partner gross', 27842, 8.2],
      ['Direct loyalty rebate', '2% of RT-DIR gross (109,905)', 2198, 0.6],
      ['Distributor allowances', '4% of DS-TOP and DS-NWT wholesale sell-in', 966, 0.3],
      ['Trade promotions (actual)', 'PR-2026-01 to PR-2026-07', 20803, 6.1],
      ['Total trade spend', '15.2% of gross sales (340,850)', 51809, 15.2],
    ]),
    table('sc-channel-mix', 'Channel mix (year to date)', 'Shares are rounded to one decimal place, so the gross column adds to 100.1. The direct share of stays, 34.6%, is the S1 figure.', [
      text('channel', 'Channel'), num('share_of_stays_pct', 'Share of stays', '%'), num('share_of_gross_pct', 'Share of gross sales', '%'),
    ], [
      ['RT-DIR', 34.6, 32.2],
      ['RT-OTA1', 31.9, 30.3],
      ['RT-OTA2', 16.8, 15.8],
      ['RT-CRP', 11.7, 14.6],
      ['RT-GDS', 5.0, 7.2],
    ]),
    table('sc-distribution', 'Distribution (active rate plans at 31 October 2026)', '54 active rate plans across five channels and five markets.', [
      text('channel', 'Channel'), num('de', 'DE'), num('es', 'ES'), num('nl', 'NL'), num('uk', 'UK'), num('ch', 'CH'), num('total', 'Total'),
    ], [
      ['RT-DIR', 6, 5, 4, 3, 4, 22],
      ['RT-CRP', 2, 0, 2, 3, 2, 9],
      ['RT-OTA1', 4, 3, 3, 2, 0, 12],
      ['RT-OTA2', 0, 2, 0, 2, 0, 4],
      ['RT-GDS', 2, 0, 0, 2, 3, 7],
      ['Total', 14, 10, 9, 12, 9, 54],
    ]),
    table('sc-contract-run-rates', 'Commission contract run-rates for Legal (October run-rate x 12)', 'Calculated from unrounded October values. Legal\'s contract register carries these three annual values.', [
      text('contract_id', 'Contract ID'), text('partner', 'Partner'), spend('october_commission', 'October commission'), spend('annual_run_rate', 'Annual run-rate'),
    ], [
      ['CT-2026-0201', 'RT-OTA1 Stellar Booking Hub', 1531.2, 18374],
      ['CT-2026-0202', 'RT-OTA2 Wayfinder Travel', 799.9, 9598],
      ['CT-2026-0203', 'RT-GDS Meridian GDS Connect', 267.3, 3208],
    ]),
  ],
};

export const financeDepartment: CompanyDepartment = {
  id: 'finance',
  name: 'Finance',
  summary:
    'FX rates, the YTD P&L by brand and market, the monthly P&L for August to October 2026, the group P&L to EBITDA, budget against actual with RAG, intercompany management fees with eliminations, and a balanced general-ledger sample. Gross sales EUR 340,850k, net sales EUR 289,041k, EBITDA EUR 28,828k. FX rates are illustrative.',
  usedIn: [
    { label: 'Finance', to: '/finance' },
    { label: 'Budget', to: '/budget' },
    { label: 'Strategy (S2 trade intensity)', to: '/strategy' },
  ],
  tables: [
    table('fi-fx', 'FX rates by month, EUR per unit of local currency (Master Data)', 'Illustrative synthetic rates.', [
      text('month', 'Month'), num('gbp_eur', 'GBP EUR', 'EUR per GBP'), num('chf_eur', 'CHF EUR', 'EUR per CHF'),
    ], [
      ['2026-01', 1.171, 1.0462],
      ['2026-02', 1.1694, 1.0455],
      ['2026-03', 1.1678, 1.0448],
      ['2026-04', 1.1664, 1.044],
      ['2026-05', 1.1652, 1.0436],
      ['2026-06', 1.164, 1.0428],
      ['2026-07', 1.1631, 1.042],
      ['2026-08', 1.165, 1.0412],
      ['2026-09', 1.1602, 1.0431],
      ['2026-10', 1.1588, 1.0449],
      ['YTD average', 1.1651, 1.0438],
    ]),
    table('fi-pl-brand', 'Year-to-date P&L by brand, 1 January to 31 October 2026 (EUR thousands)', 'COGS is allocated in proportion to net sales, so every brand shows the same 66.2% margin; brand margins should not be read as performance.', [
      text('brand_id', 'Brand ID'), num('gross_sales', 'Gross sales', 'EUR thousands'), spend('trade_spend', 'Trade spend'), num('net_sales', 'Net sales', 'EUR thousands'), spend('cogs', 'COGS'), num('gross_margin', 'Gross margin', 'EUR thousands'), num('gm_pct_of_net', 'GM % of net', '%'), num('trade_pct_of_gross', 'Trade % of gross', '%'),
    ], [
      ['BR-LUM', 136000, 24957, 111043, 37496, 73547, 66.2, 18.4],
      ['BR-TDW', 92400, 17282, 75118, 25365, 49753, 66.2, 18.7],
      ['BR-ASR', 58250, 5595, 52655, 17780, 34875, 66.2, 9.6],
      ['BR-MRD', 54200, 3975, 50225, 16959, 33266, 66.2, 7.3],
      ['Group', 340850, 51809, 289041, 97600, 191441, 66.2, 15.2],
    ]),
    table('fi-pl-brand-market', 'Year-to-date P&L by brand and market (EUR thousands; trade and COGS allocated pro rata to gross)', 'Each brand-market pair books through one legal entity.', [
      text('brand_id', 'Brand ID'), text('market', 'Market'), text('legal_entity', 'Legal entity'), num('gross_sales', 'Gross sales', 'EUR thousands'), spend('trade_spend', 'Trade spend'), num('net_sales', 'Net sales', 'EUR thousands'), spend('cogs', 'COGS'), num('gross_margin', 'Gross margin', 'EUR thousands'),
    ], [
      ['BR-LUM', 'DE', 'LE-002', 74000, 13580, 60420, 20402, 40018],
      ['BR-LUM', 'NL', 'LE-003', 62000, 11377, 50623, 17094, 33529],
      ['BR-TDW', 'ES', 'LE-004', 92400, 17282, 75118, 25365, 49753],
      ['BR-ASR', 'UK', 'LE-005', 58250, 5595, 52655, 17780, 34875],
      ['BR-MRD', 'CH', 'LE-006', 54200, 3975, 50225, 16959, 33266],
      ['Total', null, null, 340850, 51809, 289041, 97600, 191441],
    ]),
    table('fi-pl-monthly', 'Monthly P&L, August to October 2026 (EUR thousands; trade spend at YTD brand intensity)', 'Actual promotion timing is not modelled.', [
      text('month', 'Month'), text('brand_id', 'Brand ID'), num('gross_sales', 'Gross sales', 'EUR thousands'), spend('trade_spend', 'Trade spend'), num('net_sales', 'Net sales', 'EUR thousands'),
    ], [
      ['2026-08', 'BR-LUM', 17900, 3285, 14615],
      ['2026-08', 'BR-TDW', 16200, 3030, 13170],
      ['2026-08', 'BR-ASR', 7300, 701, 6599],
      ['2026-08', 'BR-MRD', 7000, 513, 6487],
      ['2026-08', 'Total', 48400, 7529, 40871],
      ['2026-09', 'BR-LUM', 14600, 2679, 11921],
      ['2026-09', 'BR-TDW', 8900, 1665, 7235],
      ['2026-09', 'BR-ASR', 6500, 624, 5876],
      ['2026-09', 'BR-MRD', 6900, 506, 6394],
      ['2026-09', 'Total', 36900, 5474, 31426],
      ['2026-10', 'BR-LUM', 13800, 2532, 11268],
      ['2026-10', 'BR-TDW', 6400, 1197, 5203],
      ['2026-10', 'BR-ASR', 6250, 600, 5650],
      ['2026-10', 'BR-MRD', 6600, 484, 6116],
      ['2026-10', 'Total', 33050, 4813, 28237],
    ]),
    table('fi-group-pl', 'Group P&L, year to date to 31 October 2026 (EUR thousands)', 'EBITDA is 10.0% of net sales and 8.5% of gross sales. Other operating costs are a summary line, not split by category (open item).', [
      text('line', 'Line'), spend('amount', 'EUR k'), num('pct_of_gross', '% of gross sales', '%'), text('source', 'Source'),
    ], [
      ['Gross sales', 340850, 100.0, 'Sales & Commercial'],
      ['Trade spend', -51809, -15.2, 'Sales & Commercial'],
      ['Net sales', 289041, 84.8, 'derived'],
      ['COGS', -97600, -28.6, 'Operations and Procurement'],
      ['Gross margin', 191441, 56.2, 'derived'],
      ['Payroll', -108543, -31.8, 'HR'],
      ['Utilities', -14300, -4.2, 'Operations'],
      ['Freight', -4820, -1.4, 'Procurement'],
      ['Software', -3950, -1.2, 'Finance'],
      ['Other operating costs', -31000, -9.1, 'Finance (summary line)'],
      ['EBITDA', 28828, 8.5, 'derived (10.0% of net sales)'],
    ]),
    table('fi-budget-vs-actual', 'Budget against actual, year to date (EUR thousands; positive trade variance = overspend)', 'The trade budget is 14% of budget gross by brand. Gross sales are 0.2% below plan; trade spend is EUR 3,999k (8.4%) over plan.', [
      text('brand_id', 'Brand ID'), spend('budget_gross', 'Budget gross'), num('actual_gross', 'Actual gross', 'EUR thousands'), num('gross_variance_pct', 'Gross variance', '%'), spend('budget_trade', 'Budget trade'), spend('actual_trade', 'Actual trade'), spend('trade_variance', 'Trade variance'), num('trade_variance_pct', 'Trade variance', '%'), text('rag_gross', 'RAG gross'), text('rag_trade', 'RAG trade'),
    ], [
      ['BR-LUM', 139000, 136000, -2.2, 19460, 24957, 5497, 28.2, 'Amber', 'Red'],
      ['BR-TDW', 90000, 92400, 2.7, 12600, 17282, 4682, 37.2, 'Green', 'Red'],
      ['BR-ASR', 60000, 58250, -2.9, 8400, 5595, -2805, -33.4, 'Amber', 'Green'],
      ['BR-MRD', 52500, 54200, 3.2, 7350, 3975, -3375, -45.9, 'Green', 'Green'],
      ['Group', 341500, 340850, -0.2, 47810, 51809, 3999, 8.4, 'Amber', 'Red'],
    ]),
    table('fi-intercompany', 'Intercompany management fees, 2.5% of brand gross sales by operating company (EUR thousands)', 'Fees eliminate on consolidation: -8,521 income and -8,521 expense, leaving no net effect.', [
      text('legal_entity', 'Legal entity'), text('market', 'Market'), num('gross_sales_base', 'Gross sales base', 'EUR thousands'), spend('fee_to_le_001', 'Fee to LE-001'),
    ], [
      ['LE-002 Harbourline Hotels GmbH', 'DE', 74000, 1850],
      ['LE-003 Harbourline Nederland BV', 'NL', 62000, 1550],
      ['LE-004 Harbourline Espana SL', 'ES', 92400, 2310],
      ['LE-005 Harbourline UK Ltd', 'UK', 58250, 1456],
      ['LE-006 Harbourline Schweiz AG', 'CH', 54200, 1355],
      ['Total fees', null, 340850, 8521],
    ]),
    table('fi-gl-sample', 'General-ledger sample, October 2026 journals JE-202610-0001 to 0009 (EUR thousands)', 'The nine journals balance at EUR 5,690.6k on each side.', [
      text('journal_id', 'Journal ID'), text('account', 'Account'), text('cost_centre_or_partner', 'Cost centre or partner'), spend('debit', 'Debit'), spend('credit', 'Credit'), text('description', 'Description'),
    ], [
      ['JE-202610-0001', '1100 Trade receivables', 'CC-1110', 1250.0, null, 'Room revenue billed to guests'],
      ['JE-202610-0001', '4100 Room revenue', 'CC-1110', null, 1250.0, 'Room revenue billed to guests'],
      ['JE-202610-0002', '6700 Distribution commissions', 'CC-1300', 1531.2, null, 'OTA1 commission, October'],
      ['JE-202610-0002', '2100 Trade payables', 'RT-OTA1', null, 1531.2, 'OTA1 commission, October'],
      ['JE-202610-0003', '6700 Distribution commissions', 'CC-1300', 799.9, null, 'OTA2 commission, October'],
      ['JE-202610-0003', '2100 Trade payables', 'RT-OTA2', null, 799.9, 'OTA2 commission, October'],
      ['JE-202610-0004', '6700 Distribution commissions', 'CC-1300', 267.3, null, 'GDS commission, October'],
      ['JE-202610-0004', '2100 Trade payables', 'RT-GDS', null, 267.3, 'GDS commission, October'],
      ['JE-202610-0005', '6100 Payroll', 'CC-1110', 676.8, null, 'Payroll accrual, October'],
      ['JE-202610-0005', '2200 Accrued payroll', 'CC-1110', null, 676.8, 'Payroll accrual, October'],
      ['JE-202610-0006', '6200 Utilities', 'CC-1130', 310.0, null, 'Utilities invoice'],
      ['JE-202610-0006', '2100 Trade payables', 'SUP-005', null, 310.0, 'Utilities invoice'],
      ['JE-202610-0007', '6300 Freight', 'CC-1500', 480.0, null, 'Freight invoice'],
      ['JE-202610-0007', '2100 Trade payables', 'SUP-006', null, 480.0, 'Freight invoice'],
      ['JE-202610-0008', '6500 Management fee expense', 'CC-1110', 187.7, null, 'Management fee to parent, October'],
      ['JE-202610-0008', '2300 Intercompany payable', 'LE-001', null, 187.7, 'Management fee to parent, October'],
      ['JE-202610-0009', '1300 Intercompany receivable', 'LE-001', 187.7, null, 'Management fee income, October'],
      ['JE-202610-0009', '4500 Intercompany income', 'CC-1100', null, 187.7, 'Management fee income, October'],
      ['Total, nine journals', null, null, 5690.6, 5690.6, null],
    ]),
  ],
};
