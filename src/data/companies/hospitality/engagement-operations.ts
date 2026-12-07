/** Customer Engagement (Synthetic), Operations (Synthetic) and Procurement (Synthetic). */

import type { CompanyDepartment } from '../types';
import { num, personal, spend, table, text } from './table';

export const customerEngagementDepartment: CompanyDepartment = {
  id: 'customer-engagement',
  name: 'Customer Engagement',
  summary:
    'How the group hears from its guests: complaints per 100,000 stays (the S3 metric, 134.0 against 120.0, Red), complaints by brand, month and category, complaint cases linked to Legal, guest contacts by channel and NPS (40.1 from 5,290 responses). Charged to CC-1400 (Group Marketing).',
  usedIn: [
    { label: 'Strategy (S3 complaints per 100,000 stays)', to: '/strategy' },
    { label: 'Performance (monthly complaints by brand)', to: '/performance' },
    { label: 'Listening', to: '/listening' },
    { label: 'Scorecard', to: '/scorecard' },
  ],
  tables: [
    table('ce-complaint-rate-brand', 'Complaint rate by brand, year to date (stays from Sales & Commercial)', 'Rates are complaints divided by stays times 100,000. The group rate is 11.7% worse than the S3 target.', [
      text('brand_id', 'Brand ID'), num('stays_ytd', 'Stays YTD'), num('complaints_ytd', 'Complaints YTD'), num('per_100k_stays', 'Complaints per 100,000 stays'), text('strategy_target', 'Strategy target (S3)'),
    ], [
      ['BR-LUM', 985507, 1190, 120.8, null],
      ['BR-TDW', 377143, 690, 183.0, null],
      ['BR-ASR', 306579, 260, 84.8, null],
      ['BR-MRD', 208462, 376, 180.4, null],
      ['Group', 1877691, 2516, 134.0, '120.0 (Red)'],
    ]),
    table('ce-monthly-complaints', 'Monthly complaints and rate per 100,000 stays, August to October 2026', 'January to July complaints are not shown by month; they make up the remaining 1,700 of the 2,516 YTD total.', [
      text('month', 'Month'), text('brand_id', 'Brand ID'), num('stays', 'Stays'), num('complaints', 'Complaints'), num('per_100k_stays', 'Per 100,000 stays'),
    ], [
      ['2026-08', 'BR-LUM', 129710, 150, 115.6],
      ['2026-08', 'BR-TDW', 66122, 92, 139.1],
      ['2026-08', 'BR-ASR', 38421, 33, 85.9],
      ['2026-08', 'BR-MRD', 26923, 48, 178.3],
      ['2026-08', 'Total', 261176, 323, 123.7],
      ['2026-09', 'BR-LUM', 105797, 118, 111.5],
      ['2026-09', 'BR-TDW', 36327, 61, 167.9],
      ['2026-09', 'BR-ASR', 34211, 27, 78.9],
      ['2026-09', 'BR-MRD', 26538, 47, 177.1],
      ['2026-09', 'Total', 202873, 253, 124.7],
      ['2026-10', 'BR-LUM', 100000, 109, 109.0],
      ['2026-10', 'BR-TDW', 26122, 58, 222.0],
      ['2026-10', 'BR-ASR', 32895, 30, 91.2],
      ['2026-10', 'BR-MRD', 25385, 43, 169.4],
      ['2026-10', 'Total', 184402, 240, 130.2],
    ]),
    table('ce-categories', 'Complaints by category, year to date', 'Shares are rounded to one decimal place, so they add to 99.9.', [
      text('category', 'Category'), num('complaints_ytd', 'Complaints YTD'), num('share_pct', 'Share of complaints', '%'),
    ], [
      ['Room condition', 610, 24.2],
      ['Noise', 420, 16.7],
      ['Staff service', 388, 15.4],
      ['Billing and charges', 352, 14.0],
      ['Booking and rate', 318, 12.6],
      ['Food and beverage', 262, 10.4],
      ['Spa and leisure', 166, 6.6],
      ['Total', 2516, 99.9],
    ]),
    table('ce-cases', 'Complaint case sample, linked to Legal where a record applies', 'Cases with a Legal link use the CLM- IDs from the Legal tab. In the app, CMP-2026-001655 (OTA rate below direct) is where the rate parity incident CRI-002 was first seen, and CMP-2026-001402 is incident CRI-001.', [
      text('case_id', 'Case ID'), text('date', 'Date'), text('property', 'Property'), text('category', 'Category'), personal('summary', 'Summary'), text('status', 'Status'), text('legal_link', 'Legal link'),
    ], [
      ['CMP-2026-000231', '2026-08-09', 'Lumen Berlin Mitte', 'Room condition', 'Room not ready at check-in; one night refunded', 'Closed', 'None'],
      ['CMP-2026-001187', '2026-09-14', 'Tidewater Malaga Bay', 'Spa and leisure', 'Spa package inclusions unclear at booking; credit issued', 'Closed', 'CLM-2026-001'],
      ['CMP-2026-001402', '2026-10-18', 'Meridian Zurich Conference Centre', 'Food and beverage', 'Allergen information missing at gala dinner', 'Closed', 'None'],
      ['CMP-2026-001514', '2026-10-05', 'Lumen Berlin Mitte', 'Booking and rate', 'Guest questioned a carbon-neutral claim on the booking page', 'Closed', 'CLM-2026-002'],
      ['CMP-2026-001655', '2026-10-22', 'Tidewater Malaga Bay', 'Billing and charges', 'Rate shown on an OTA booking differed from the direct rate', 'Open', 'None'],
      ['CMP-2026-001820', '2026-10-28', 'Aster London Court', 'Noise', 'Late-night noise from adjacent works', 'Closed', 'None'],
    ]),
    table('ce-contacts', 'Guest contacts by channel, year to date', 'In person has no first-response time (n/a). Email is the busiest channel.', [
      text('channel', 'Channel'), num('contacts_ytd', 'Contacts YTD'), num('median_first_response_hours', 'Median first response', 'hours'),
    ], [
      ['Email', 5210, 6.4],
      ['Phone', 3470, 0.1],
      ['Chat', 3120, 0.2],
      ['Social media', 1580, 3.8],
      ['In person', 1000, null],
      ['Total', 14380, null],
    ]),
    table('ce-nps', 'Net Promoter Score by brand, guest survey year to date', 'NPS is calculated from unrounded shares, so the displayed shares may not subtract exactly.', [
      text('brand_id', 'Brand ID'), num('responses', 'Responses'), num('promoters_pct', 'Promoters', '%'), num('detractors_pct', 'Detractors', '%'), num('nps', 'NPS'),
    ], [
      ['BR-LUM', 2140, 58.0, 16.0, 42.0],
      ['BR-TDW', 1410, 53.0, 17.0, 36.0],
      ['BR-ASR', 980, 61.0, 13.0, 48.0],
      ['BR-MRD', 760, 49.0, 17.0, 32.0],
      ['Group', 5290, 55.9, 15.9, 40.1],
    ]),
  ],
};

export const operationsDepartment: CompanyDepartment = {
  id: 'operations',
  name: 'Operations',
  summary:
    'How the group runs its sites and supply: five properties and three supply hubs, kitchen and laundry-handling lines with OEE (replacing manufacturing lines), kitchen batches, inventory cover, OTIF (94.1% against 95.0%, Amber) and forecast accuracy, freight by market and month, and the supply risk register.',
  usedIn: [
    { label: 'Strategy (S5 OTIF)', to: '/strategy' },
    { label: 'Market intelligence (OTIF trend)', to: '/market' },
  ],
  tables: [
    table('op-sites', 'Sites (PL-) and their production lines', 'Seven lines across five sites.', [
      text('site_id', 'Site ID'), text('site', 'Site'), text('brand_id', 'Brand ID'), text('market', 'Market'), text('lines', 'Lines'), text('cost_centre', 'Cost centre'),
    ], [
      ['PL-LUM-BER', 'Lumen Berlin Mitte', 'BR-LUM', 'DE', '2 kitchen', 'CC-1110'],
      ['PL-LUM-AMS', 'Lumen Amsterdam Canal', 'BR-LUM', 'NL', '1 kitchen', 'CC-1120'],
      ['PL-TDW-MAL', 'Tidewater Malaga Bay', 'BR-TDW', 'ES', '1 kitchen, 1 laundry handling', 'CC-1130'],
      ['PL-ASR-LON', 'Aster London Court', 'BR-ASR', 'UK', '1 laundry handling', 'CC-1210'],
      ['PL-MRD-ZRH', 'Meridian Zurich Conference Centre', 'BR-MRD', 'CH', '1 kitchen', 'CC-1220'],
      ['Total', null, null, null, '7', null],
    ]),
    table('op-hubs', 'Supply hubs (DC-) and stock points', 'As Master Data.', [text('hub_id', 'Hub ID'), text('name', 'Name'), text('markets_served', 'Markets served'), text('type', 'Type')], [
      ['DC-BER', 'Berlin Central Supply Hub', 'DE, NL', 'Central supply hub'],
      ['DC-MAD', 'Madrid Iberian Supply Hub', 'ES', 'Central supply hub'],
      ['DC-LON', 'London Supply Store', 'UK, CH', 'Regional stock point'],
    ]),
    table('op-oee', 'Production line OEE, year to date (OEE = availability x performance x quality)', 'Laundry-handling lines measure linen-room throughput, because washing is outsourced to Coastal Linen Services (SUP-002).', [
      text('line_id', 'Line ID'), text('site', 'Site'), text('type', 'Type'), num('availability_pct', 'Availability', '%'), num('performance_pct', 'Performance', '%'), num('quality_pct', 'Quality', '%'), num('oee_pct', 'OEE', '%'),
    ], [
      ['LN-LUM-BER-K1', 'PL-LUM-BER', 'Kitchen', 91.2, 88.5, 98.1, 79.2],
      ['LN-LUM-BER-K2', 'PL-LUM-BER', 'Kitchen', 89.4, 86.0, 97.6, 75.0],
      ['LN-LUM-AMS-K1', 'PL-LUM-AMS', 'Kitchen', 90.1, 84.7, 98.4, 75.1],
      ['LN-TDW-MAL-K1', 'PL-TDW-MAL', 'Kitchen', 86.3, 82.9, 97.0, 69.4],
      ['LN-TDW-MAL-L1', 'PL-TDW-MAL', 'Laundry handling', 92.0, 90.4, 99.1, 82.4],
      ['LN-ASR-LON-L1', 'PL-ASR-LON', 'Laundry handling', 88.7, 87.2, 98.9, 76.5],
      ['LN-MRD-ZRH-K1', 'PL-MRD-ZRH', 'Kitchen', 84.5, 83.1, 96.8, 68.0],
    ]),
    table('op-batches', 'Sample kitchen batches, linked to Product Development products', 'Formulation IDs will be added once a formulation register exists.', [
      text('batch_id', 'Batch ID'), text('line_id', 'Line ID'), text('product_id', 'Product ID'), text('date', 'Date'), num('planned_portions', 'Planned portions'), num('produced_portions', 'Produced portions'), num('yield_pct', 'Yield', '%'),
    ], [
      ['BT-2026-0812', 'LN-LUM-BER-K1', 'PD-LUM-PKG-BRK', '2026-08-14', 1200, 1176, 98.0],
      ['BT-2026-0913', 'LN-LUM-AMS-K1', 'PD-LUM-PKG-BRK', '2026-09-09', 900, 873, 97.0],
      ['BT-2026-1020', 'LN-MRD-ZRH-K1', 'PD-MRD-FB-GALA', '2026-10-20', 240, 228, 95.0],
    ]),
    table('op-inventory', 'Inventory cover by hub at 31 October 2026 (days = stock value / (materials YTD / 304 days))', 'EUR 2,830k of stock is 14.2 days of materials.', [
      text('hub_id', 'Hub ID'), num('stock_value', 'Stock value', 'EUR thousands'), spend('materials_ytd', 'Materials YTD'), num('days_on_hand', 'Days on hand', 'days'),
    ], [
      ['DC-BER', 1240, 27000, 14.0],
      ['DC-MAD', 980, 19000, 15.7],
      ['DC-LON', 610, 14512, 12.8],
      ['Group', 2830, 60512, 14.2],
    ]),
    table('op-otif', 'OTIF and forecast accuracy by market, year to date', 'Forecast accuracy is measured at hub level and shown against each market served. A 90.0% target is proposed but not agreed (open item 11).', [
      text('market', 'Market'), text('hub', 'Hub'), num('order_lines', 'Order lines'), num('on_time_in_full', 'On time in full'), num('otif_pct', 'OTIF', '%'), num('forecast_accuracy_pct', 'Forecast accuracy, hub', '%'),
    ], [
      ['DE', 'DC-BER', 2400, 2280, 95.0, 88.4],
      ['NL', 'DC-BER', 1500, 1403, 93.5, 88.4],
      ['ES', 'DC-MAD', 1850, 1721, 93.0, 86.9],
      ['UK', 'DC-LON', 1350, 1273, 94.3, 84.2],
      ['CH', 'DC-LON', 900, 854, 94.9, 84.2],
      ['Group', null, 8000, 7531, 94.1, 86.9],
    ]),
    table('op-otif-monthly', 'Monthly OTIF, group (%)', 'Shown as rates, not line counts, so not reconciled to the YTD lines.', [text('month', 'Month'), num('otif_pct', 'OTIF', '%')], [
      ['2026-08', 94.6],
      ['2026-09', 94.0],
      ['2026-10', 93.4],
    ]),
    table('op-freight', 'Freight by market and month (EUR thousands; ties to Procurement and Finance)', 'The October total of EUR 480k equals Finance freight invoice JE-202610-0007.', [
      text('market', 'Market'), text('hub', 'Hub'), spend('ytd', 'Year to date'), spend('m_2026_08', '2026-08'), spend('m_2026_09', '2026-09'), spend('m_2026_10', '2026-10'),
    ], [
      ['DE', 'DC-BER', 1180, 118, 112, 118],
      ['NL', 'DC-BER', 760, 74, 70, 72],
      ['ES', 'DC-MAD', 1020, 102, 98, 100],
      ['UK', 'DC-LON', 1080, 108, 103, 110],
      ['CH', 'DC-LON', 780, 78, 74, 80],
      ['Total', null, 4820, 480, 457, 480],
    ]),
    table('op-risks', 'Supply risk register', 'Main supply risks and their owners.', [
      text('risk_id', 'Risk ID'), text('risk', 'Risk'), text('linked_supplier', 'Linked supplier'), text('likelihood', 'Likelihood'), text('impact', 'Impact'), text('mitigation', 'Mitigation'), text('owner', 'Owner'),
    ], [
      ['SR-01', 'Single source for linen handling', 'SUP-002', 'Medium', 'High', 'Qualify a second linen supplier by Q2 2027', 'Procurement'],
      ['SR-02', 'Energy price rise at Malaga and Berlin kitchens', 'SUP-005', 'Medium', 'Medium', 'Hedge part of forecast consumption', 'Finance'],
      ['SR-03', 'Freight capacity into Madrid in peak season', 'SUP-006', 'High', 'Medium', 'Pre-book peak capacity from June 2027', 'Procurement'],
      ['SR-04', 'Booking platform outage', 'SUP-007', 'Low', 'High', 'Test failover each quarter', 'Operations'],
    ]),
  ],
};

export const procurementDepartment: CompanyDepartment = {
  id: 'procurement',
  name: 'Procurement',
  summary:
    'How the group buys: the vendor master for the seven suppliers, purchase orders for materials by vendor and month, non-materials spend, freight by market, the reconciliation to Finance and Operations, and the supplier scorecard. Total spend EUR 83,582k YTD; materials EUR 60,512k (62.0% of cost of sales).',
  usedIn: [
    { label: 'Finance', to: '/finance' },
    { label: 'Governance (vendor contract gaps behind POL-006)', to: '/governance' },
  ],
  tables: [
    table('pr-vendor-master', 'Vendor master, year-to-date spend (EUR thousands)', 'Two suppliers are sole source: Coastal Linen Services (SUP-002) and Vantage Booking Tech (SUP-007).', [
      text('sup_id', 'SUP ID'), text('supplier', 'Supplier'), text('category', 'Category'), text('contract_id', 'Contract ID'), text('sole_source', 'Sole source'), text('spend_class', 'Spend class'), spend('ytd_spend', 'YTD spend'), num('share_of_spend_pct', 'Share of spend', '%'),
    ], [
      ['SUP-001', 'Harvest Fresh Foods Ltd', 'F&B food and beverage', 'CT-2026-0101', 'N', 'Materials', 31240, 37.4],
      ['SUP-002', 'Coastal Linen Services', 'Laundry', 'CT-2026-0102', 'Y', 'Materials', 9850, 11.8],
      ['SUP-003', 'Alpine Amenities GmbH', 'Guest amenities', 'CT-2026-0103', 'N', 'Materials', 11320, 13.5],
      ['SUP-004', 'Brightwater Cleaning Supplies', 'Housekeeping chemicals', 'CT-2026-0104', 'N', 'Materials', 8102, 9.7],
      ['SUP-005', 'Northstar Energy Supply', 'Utilities', 'CT-2026-0105', 'N', 'Non-materials', 14300, 17.1],
      ['SUP-006', 'Relay Freight Partners', 'Inbound freight', 'CT-2026-0106', 'N', 'Non-materials', 4820, 5.8],
      ['SUP-007', 'Vantage Booking Tech', 'Property and booking software', 'CT-2026-0107', 'Y', 'Non-materials', 3950, 4.7],
      ['Total', null, null, null, null, null, 83582, 100.0],
    ]),
    table('pr-po-materials', 'Purchase orders for materials by vendor and month (EUR thousands)', 'Materials POs equal the materials figure used for inventory days in Operations.', [
      text('sup_id', 'SUP ID'), text('supplier', 'Supplier'), num('pos_ytd', 'POs YTD'), spend('ytd', 'Year to date'), spend('m_2026_08', '2026-08'), spend('m_2026_09', '2026-09'), spend('m_2026_10', '2026-10'),
    ], [
      ['SUP-001', 'Harvest Fresh Foods Ltd', 412, 31240, 3240, 2760, 2410],
      ['SUP-002', 'Coastal Linen Services', 118, 9850, 880, 790, 720],
      ['SUP-003', 'Alpine Amenities GmbH', 264, 11320, 1010, 905, 830],
      ['SUP-004', 'Brightwater Cleaning Supplies', 191, 8102, 720, 650, 590],
      ['Total materials', null, 985, 60512, 5850, 5105, 4550],
    ]),
    table('pr-non-materials', 'Non-materials spend by vendor and month (EUR thousands)', 'The GL sample journal JE-202610-0006 is one Tidewater utilities invoice, not the monthly total.', [
      text('sup_id', 'SUP ID'), text('supplier', 'Supplier'), spend('ytd', 'Year to date'), spend('m_2026_08', '2026-08'), spend('m_2026_09', '2026-09'), spend('m_2026_10', '2026-10'),
    ], [
      ['SUP-005', 'Northstar Energy Supply', 14300, 1520, 1410, 1350],
      ['SUP-006', 'Relay Freight Partners', 4820, 480, 457, 480],
      ['SUP-007', 'Vantage Booking Tech', 3950, 395, 395, 395],
      ['Total non-materials', null, 23070, 2395, 2262, 2225],
    ]),
    table('pr-freight', 'Freight by market and month, SUP-006 (EUR thousands; equals Operations freight)', 'Matches Operations by month and market.', [
      text('market', 'Market'), text('hub', 'Hub'), spend('ytd', 'Year to date'), spend('m_2026_08', '2026-08'), spend('m_2026_09', '2026-09'), spend('m_2026_10', '2026-10'),
    ], [
      ['DE', 'DC-BER', 1180, 118, 112, 118],
      ['NL', 'DC-BER', 760, 74, 70, 72],
      ['ES', 'DC-MAD', 1020, 102, 98, 100],
      ['UK', 'DC-LON', 1080, 108, 103, 110],
      ['CH', 'DC-LON', 780, 78, 74, 80],
      ['Total', null, 4820, 480, 457, 480],
    ]),
    table('pr-reconciliation', 'Reconciliation to Finance and Operations (EUR thousands)', 'All lines match. Operations does not report utilities or software (n/a, shown empty).', [
      text('line', 'Line'), spend('procurement', 'Procurement'), spend('finance', 'Finance'), spend('operations', 'Operations'), num('difference', 'Difference', 'EUR thousands'), text('status', 'Status'),
    ], [
      ['Materials (COGS materials)', 60512, 60512, 60512, 0, 'Matched'],
      ['Freight', 4820, 4820, 4820, 0, 'Matched'],
      ['Utilities', 14300, 14300, null, 0, 'Matched'],
      ['Software', 3950, 3950, null, 0, 'Matched'],
      ['October freight invoice (JE-202610-0007)', 480, 480, 480, 0, 'Matched'],
    ]),
    table('pr-scorecard', 'Supplier scorecard, year to date', 'Measures differ by vendor: SUP-005 has no delivery measure (n/a, shown empty); for SUP-007 the measure is uptime and quality is incidents.', [
      text('sup_id', 'SUP ID'), num('delivery_or_uptime_pct', 'On-time delivery or uptime', '%'), text('quality', 'Quality rejects or incidents'), num('price_variance_pct', 'Price variance vs contract', '%'), num('score', 'Score', '0 to 100'), text('grade', 'Grade'), text('contract_note', 'Contract note'),
    ], [
      ['SUP-001', 96.2, '0.8% rejects', 2.1, 88, 'A', 'Expires 2027-06-30'],
      ['SUP-002', 93.1, '1.9% rejects', 0.0, 79, 'B', 'Sole source; GAP-02 open'],
      ['SUP-003', 97.0, '0.4% rejects', 0.6, 92, 'A', 'Expires 2027-01-31'],
      ['SUP-004', 94.5, '0.9% rejects', 1.3, 86, 'A', 'Notice window closes 2026-11-30'],
      ['SUP-005', null, 'n/a', 4.8, 74, 'C', 'No service-level schedule (GAP-03)'],
      ['SUP-006', 91.4, '0.7% claims', 1.9, 81, 'B', 'Peak capacity risk (SR-03)'],
      ['SUP-007', 99.8, '3 incidents', 0.0, 84, 'B', 'Sole source; GAP-01 High'],
    ]),
  ],
};
