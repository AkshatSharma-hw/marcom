/**
 * Customer Engagement, Operations / Service Delivery and Procurement tabs of the Halvern
 * data set, as tables. Values and labels are the data set's own. Freight, purchase
 * orders, vendor values and the COGS reconciliation follow the budget mask.
 *
 * The Operations tab names delivery centres PL-02 to PL-05 differently from Master Data
 * (for example PL-02 is "Berlin Cloud Platform Centre" in Master Data and "Lyon Service
 * Centre" here). The table keeps this tab's own labels and says so.
 */

import type { CompanyDepartment } from '../types';
import { num, spend, table, text } from './table';

export const customerEngagementDepartment: CompanyDepartment = {
  id: 'customer-engagement',
  name: 'Customer Engagement',
  summary:
    'Customer contacts, complaints, NPS and consumer churn by brand and market, October 2026 with August and September for the trend and year to date. Complaint rate = complaints in the period ÷ sell-out units in the same period × 100,000.',
  usedIn: [
    { label: 'Customers and households', to: '/customers' },
    { label: 'Privacy and consent', to: '/privacy' },
    { label: 'Social listening', to: '/listening' },
    { label: 'Scorecard', to: '/scorecard' },
  ],
  tables: [
    table(
      'ce-brand-october',
      'Contacts and complaints by brand, October 2026',
      [text('brand', 'Brand'), num('contacts', 'Contacts'), num('complaints', 'Complaints'), num('units', 'Sell-out units'), num('rate', 'Complaint rate', 'per 100,000 units'), num('nps', 'NPS'), num('churn', 'Consumer churn', '%')],
      [
        ['BR-01 Halvern Managed', 2300, 90, 15100, 596.0, 28, null],
        ['BR-02 Halvern Cloud', 1650, 60, 9900, 606.1, 34, null],
        ['BR-03 Halvern Secure', 1000, 33, 6650, 496.2, 41, null],
        ['BR-04 Tidemark Home Connect', 610, 30, 3850, 779.2, 12, 2.9],
        ['Total', 5560, 213, 35500, 600.0, null, null],
      ],
    ),
    table(
      'ce-market-october',
      'Contacts and complaints by market, October 2026',
      [text('market', 'Market'), text('partners', 'Channel partners'), num('contacts', 'Contacts'), num('complaints', 'Complaints'), num('units', 'Sell-out units'), num('rate', 'Complaint rate', 'per 100,000 units')],
      [
        ['DE', 'RT-01, DS-01', 2600, 95, 16500, 575.8],
        ['FR', 'RT-02, DS-02', 1650, 60, 10400, 576.9],
        ['NL', 'RT-03', 700, 28, 4750, 589.5],
        ['UK', 'RT-04', 610, 30, 3850, 779.2],
        ['Total', '', 5560, 213, 35500, null],
      ],
      'Market totals equal brand totals. BR-04 is sold only through RT-04 (UK), so BR-04 and UK figures are equal.',
    ),
    table(
      'ce-categories-october',
      'Complaint categories, October 2026',
      [text('id', 'ID'), text('category', 'Category'), num('count', 'Complaints'), num('share', 'Share', '%')],
      [
        ['CAT-01', 'Service delivery and SLA breach', 52, 24.4],
        ['CAT-02', 'Billing and charges', 48, 22.5],
        ['CAT-03', 'Device or hardware fault', 39, 18.3],
        ['CAT-04', 'Connectivity or outage', 34, 16.0],
        ['CAT-05', 'Marketing claim or contract dispute', 14, 6.6],
        ['CAT-06', 'Data protection and consent', 12, 5.6],
        ['CAT-07', 'Other', 14, 6.6],
        ['Total', '', 213, null],
      ],
    ),
    table(
      'ce-trend',
      'Complaint trend',
      [text('period', 'Period'), num('complaints', 'Complaints'), num('units', 'Sell-out units'), num('rate', 'Complaint rate', 'per 100,000 units'), num('nps', 'NPS')],
      [
        ['2026-08', 205, 33500, 611.9, 24],
        ['2026-09', 198, 34200, 578.9, 25],
        ['2026-10', 213, 35500, 600.0, 27],
        ['YTD 2026-01 to 2026-10', 2190, 338200, 647.5, null],
      ],
      'January to July accounts for 1,574 complaints. NPS uses survey responses from the reporting month; October had 1,840 responses.',
    ),
    table(
      'ce-consumer-churn',
      'Consumer churn (BR-04)',
      [text('month', 'Month'), num('churn', 'Churn', '% per month'), num('target', 'Target', '% per month')],
      [
        ['2026-08', 2.6, 2.5],
        ['2026-09', 2.7, 2.5],
        ['2026-10', 2.9, 2.5],
      ],
      'Matches Strategy INI-05 (Red). A retention plan owner needs to be named.',
    ),
    table(
      'ce-cases',
      'Sample cases linked to other departments',
      [text('id', 'Case'), text('party', 'Party'), text('partyId', 'Party ID'), text('brand', 'Brand'), text('category', 'Category'), text('issue', 'Issue'), text('links', 'Linked records')],
      [
        ['CASE-001', 'Zeeland Health NV', 'RT-03', 'BR-01', 'CAT-01', 'SLA breach and service credit claim (claim EUR 420k, provision EUR 180k, hearing 2026-11-20).', 'DSP-01'],
        ['CASE-002', 'Nordlicht Industrie AG', 'RT-01', 'BR-01', 'CAT-05', 'Customer asks for proof of the under-15-minute incident response claim (LR-001 in review, due 2026-11-20).', 'PD-HM-01, LR-001'],
        ['CASE-003', 'Thames Retail Group Ltd', 'RT-04', 'BR-04', 'CAT-06', 'Marketing email sent without a recorded consent (PECR query, response due 2026-11-28).', 'DSP-03'],
        ['CASE-004', 'Thames Retail Group Ltd', 'RT-04', 'BR-04', 'CAT-04', 'Home connection uptime complaints (TST-004: 99.2% against 99.5%; CLM-005 blocked).', 'PD-TM-01, TST-004, LR-002'],
        ['CASE-005', 'Seine Logistique SAS', 'RT-02', 'BR-02', 'CAT-01', 'Cloud platform latency complaints (TST-003: p95 2.3s against 1.5s, retest 2026-12-05).', 'PD-HC-02, TST-003'],
        ['CASE-006', 'Thames Retail Group Ltd', 'RT-04', 'BR-04', 'CAT-04', 'Connection drops traced to the access line supplier (Lumen Telecom Services, sole source).', 'SPEC-TM-01-A, SUP-04'],
      ],
      'Sample cases: 6, of which 3 have an open Legal link. Do not reference CLM-003 in customer communications until LR-001 is closed.',
    ),
  ],
};

export const operationsDepartment: CompanyDepartment = {
  id: 'operations-service-delivery',
  name: 'Operations / Service Delivery',
  summary:
    'Delivery centres, service queues, service levels, release batches, distribution stock, demand forecast accuracy, OTIF delivery, freight, and supply risks. Replaces Supply Chain for an IT services business: delivery centres replace plants and releases replace production batches.',
  usedIn: [
    { label: 'Strategy initiative INI-04 (Delivery reliability)', to: '/strategy' },
    { label: 'Performance', to: '/performance' },
    { label: 'Crisis and incident readiness', to: '/governance' },
  ],
  tables: [
    table(
      'ops-delivery-centres',
      'Delivery centres and queues',
      [text('id', 'ID'), text('name', 'Name (as in this tab)'), text('market', 'Market'), text('queues', 'Queues'), num('fte', 'Delivery FTE')],
      [
        ['PL-01', 'Hamburg Delivery Centre', 'DE', 'Managed services, service desk and incident queues', 760],
        ['PL-02', 'Lyon Service Centre', 'FR', 'Managed services and service desk queues', 330],
        ['PL-03', 'Utrecht Delivery Centre', 'NL', 'Managed services and cloud operations queues', 310],
        ['PL-04', 'Leeds Service Centre', 'UK', 'Connectivity and home service queues', 180],
        ['PL-05', 'Berlin Security Operations Centre', 'DE', 'Detection and response queues', 220],
        ['Total', '', '', '', 1800],
      ],
      'Total delivery FTE equals the headcount in HR cost centres CC-101, CC-201 and CC-301 (820 + 580 + 400). The names of PL-02 to PL-05 differ from Master Data, which is the source of keys.',
    ),
    table(
      'ops-service-levels',
      'Service levels, October 2026',
      [text('id', 'ID'), text('measure', 'Measure'), num('target', 'Target', '%'), num('actual', 'Actual', '%'), text('status', 'Status')],
      [
        ['SL-01', 'Incident P1 response within 15 minutes', 95.0, 93.8, 'Amber'],
        ['SL-02', 'Incident P2 resolution within 4 hours', 90.0, 91.2, 'Green'],
        ['SL-03', 'Service desk first contact resolution', 70.0, 72.4, 'Green'],
        ['SL-04', 'Cloud platform availability', 99.9, 99.94, 'Green'],
        ['INI-04', 'Composite SLA attainment', 98.5, 97.6, 'Amber'],
      ],
    ),
    table(
      'ops-service-effectiveness',
      'Service effectiveness (OEE-equivalent)',
      [text('month', 'Month'), num('availability', 'Availability', '%'), num('performance', 'Performance', '%'), num('quality', 'Quality', '%'), num('result', 'Service effectiveness', '%')],
      [
        ['2026-08', null, null, null, 95.6],
        ['2026-09', null, null, null, 95.8],
        ['2026-10', 99.2, 97.4, 99.4, 96.0],
      ],
      'Service effectiveness = availability × performance × quality.',
    ),
    table(
      'ops-release-batches',
      'Release batches linked to Product Development',
      [text('id', 'Release'), text('product', 'Product'), text('gate', 'Gate'), num('changes', 'Changes'), num('successful', 'Successful'), num('success', 'Change success', '%'), text('status', 'Status'), text('note', 'Note')],
      [
        ['REL-HS-2610', 'PD-HS-01 Managed Detection and Response', 'G5', 46, 45, 97.8, 'Released', ''],
        ['REL-TM-2610', 'PD-TM-01 Home Connect Plus', 'G5', 43, 40, 93.0, 'Hold', 'Hold in place until TST-004 retest passes on 2026-12-15.'],
        ['REL-HM-2610', 'PD-HM-01 Managed Core Service (pilot, 2 sites)', 'G4', 18, 17, 94.4, 'Pilot', 'No production release until the gate G5 decision.'],
      ],
    ),
    table(
      'ops-distribution-stock',
      'Distribution centres and stock, October 2026',
      [text('id', 'ID'), text('name', 'Name'), num('opening', 'Opening stock', 'EUR thousands'), num('receipts', 'Receipts', 'EUR thousands'), num('issues', 'Issues', 'EUR thousands'), num('closing', 'Closing stock', 'EUR thousands'), num('cover', 'Days of cover'), num('coverTarget', 'Target days'), text('status', 'Status')],
      [
        ['DC-01', 'Hamburg Stock Hub', 1690, 1090, 1140, 1640, 44.6, 45, ''],
        ['DC-02', 'Rotterdam Hardware Hub', 1020, 480, 540, 960, 55.1, 40, 'Amber, stock above target'],
        ['Blended', '', null, null, null, 2600, 48.0, null, ''],
      ],
      'Stock values at cost. Licences from Silverline Software Licences (SUP-10) are held as a pool, not as stock. DC-02 needs a reorder review before the December close.',
    ),
    table(
      'ops-forecast-accuracy',
      'Demand forecast accuracy, October 2026',
      [text('brand', 'Brand'), num('forecast', 'Forecast', 'EUR thousands'), num('actual', 'Actual', 'EUR thousands'), num('accuracy', 'Accuracy', '%')],
      [
        ['BR-01 Halvern Managed', 15400, 15100, 98.0],
        ['BR-02 Halvern Cloud', 9600, 9900, 97.0],
        ['BR-03 Halvern Secure', 6900, 6650, 96.2],
        ['BR-04 Tidemark Home Connect', 3600, 3850, 93.5],
        ['Total', 35500, 35500, 96.9],
      ],
      'Total absolute error 1,100. Forecast accuracy = 1 − (absolute error ÷ actual).',
    ),
    table(
      'ops-otif-freight',
      'OTIF and freight by market, October 2026',
      [text('market', 'Market'), num('shipments', 'Shipments'), num('otif', 'OTIF', '%'), spend('freight', 'Freight'), spend('perShipment', 'Freight per shipment', 'EUR')],
      [
        ['DE', 1240, 96.8, 240, 193.5],
        ['FR', 760, 95.4, 150, 197.4],
        ['NL', 410, 97.5, 90, 219.5],
        ['UK', 190, 93.9, 40, 210.5],
        ['Total', 2600, 96.3, 520, 200.0],
      ],
      'Freight total equals the Granite Logistics Network (SUP-09) October run-rate, and is not part of the 58 percent materials share of COGS.',
    ),
    table(
      'ops-supply-risks',
      'Supply risks',
      [text('id', 'Risk'), text('supplier', 'Supplier'), text('supId', 'SUP_ID'), text('reference', 'Reference'), text('issue', 'Issue'), text('impact', 'Impact'), text('due', 'Due or mitigation')],
      [
        ['RISK-01', 'Northwind Hyperscale Cloud', 'SUP-01', 'CTR-2024-011 (sole source)', 'Cloud hosting for managed and cloud services', 'High', 'Continuity plan due 2026-12-31'],
        ['RISK-02', 'Lumen Telecom Services', 'SUP-04', 'CTR-2023-027 (sole source)', 'Access lines for home connectivity', 'High', 'Secondary carrier due 2027-01-31'],
        ['RISK-03', 'Kestrel Security Tools', 'SUP-02', 'GAP-02', 'Service level schedule expired on 2026-09-30', 'Medium', 'Due 2026-11-30'],
        ['RISK-04', 'Corvus Hardware Supply', 'SUP-03', 'CTR-2024-019', 'Lead time of nine weeks for security appliances', 'Medium', 'Mitigated by DC-02 cover, which is above target'],
        ['RISK-05', 'Brightwater Staffing Partners', 'SUP-05', 'GAP-01', 'Contract staff with no signed data processing agreement', 'Medium', 'Due 2026-11-30'],
      ],
    ),
  ],
};

export const procurementDepartment: CompanyDepartment = {
  id: 'procurement',
  name: 'Procurement',
  summary:
    'Vendor master, purchase orders by vendor and category, reconciliation of purchase spend to Finance COGS, and supplier scorecard. Materials spend reconciles to 58 percent of Finance COGS; freight is shown separately.',
  usedIn: [
    { label: 'Marketing finance and commitments', to: '/finance' },
    { label: 'Agencies and suppliers', to: '/agencies' },
  ],
  tables: [
    table(
      'proc-vendor-master',
      'Vendor master',
      [text('supId', 'SUP_ID'), text('vendor', 'Vendor'), text('category', 'Category'), text('subCategory', 'Sub-category'), text('soleSource', 'Sole source'), text('contract', 'Contract'), spend('annual', 'Annual value')],
      [
        ['SUP-01', 'Northwind Hyperscale Cloud', 'Materials', 'Cloud hosting', 'Yes', 'CTR-2024-011', 22200],
        ['SUP-02', 'Kestrel Security Tools', 'Materials', 'Security tools', 'No', 'CTR-2025-004', 3720],
        ['SUP-03', 'Corvus Hardware Supply', 'Materials', 'Hardware', 'No', 'CTR-2024-019', 5040],
        ['SUP-04', 'Lumen Telecom Services', 'Materials', 'Access lines', 'Yes', 'CTR-2023-027', 3180],
        ['SUP-05', 'Brightwater Staffing Partners', 'Contract staffing', 'Delivery', 'No', 'CTR-2025-010', 8160],
        ['SUP-06', 'Oakline Facilities Management', 'Facilities', 'Operating expense', 'No', 'CTR-2024-031', 2280],
        ['SUP-07', 'Meridian Training Academy', 'Training', 'Operating expense', 'No', 'CTR-2025-002', 540],
        ['SUP-08', 'Pelham Legal Services', 'Legal services', 'Operating expense', 'No', 'CTR-2025-007', 720],
        ['SUP-09', 'Granite Logistics Network', 'Freight', '', 'No', 'CTR-2024-040', 6240],
        ['SUP-10', 'Silverline Software Licences', 'Materials', 'Software licences', 'No', 'CTR-2025-015', 2880],
      ],
    ),
    table(
      'proc-purchase-orders-october',
      'Purchase orders by category, October 2026',
      [text('vendor', 'Vendor'), text('category', 'Category'), num('orders', 'Purchase orders'), spend('value', 'Value')],
      [
        ['SUP-01 Northwind Hyperscale Cloud', 'Materials', 12, 1850],
        ['SUP-02 Kestrel Security Tools', 'Materials', 9, 310],
        ['SUP-03 Corvus Hardware Supply', 'Materials', 14, 420],
        ['SUP-04 Lumen Telecom Services', 'Materials', 6, 265],
        ['SUP-10 Silverline Software Licences', 'Materials', 4, 240],
        ['Other materials vendors (aggregated)', 'Materials', null, 9269],
        ['Materials total', 'Materials', null, 12354],
        ['SUP-09 Granite Logistics Network', 'Freight', 24, 520],
        ['SUP-05 Brightwater Staffing Partners', 'Contract staffing', 18, 680],
        ['SUP-06 Oakline Facilities Management', 'Operating expense', 12, 190],
        ['SUP-07 Meridian Training Academy', 'Operating expense', 5, 45],
        ['SUP-08 Pelham Legal Services', 'Operating expense', 6, 60],
        ['Master vendor total', '', null, 4580],
      ],
      'Other materials vendors are not individually mastered; their purchase order count is to be confirmed. The master vendor total equals the Legal supplier run-rate for October. Values are October values, not invoice totals.',
    ),
    table(
      'proc-cogs-reconciliation',
      'Reconciliation to Finance COGS, October 2026',
      [text('line', 'Line'), spend('amount', 'Amount'), text('note', 'Note')],
      [
        ['Finance COGS', 21300, 'From Finance P&L, October'],
        ['Materials', 12354, '58 percent of COGS: 3,085 for master materials vendors plus 9,269 for other materials vendors. Difference: 0.'],
        ['Freight (SUP-09)', 520, 'Procured and included in COGS'],
        ['Contract staffing (SUP-05)', 680, 'Included in COGS'],
        ['Other direct costs', 7746, 'Not procured through purchase orders. Balancing figure from Finance, to be confirmed.'],
        ['Check', 21300, 'Materials + freight + contract staffing + other direct = 21,300. Difference: 0.'],
        ['Operating expense outside COGS', 295, 'Facilities 190, training 45, legal 60'],
      ],
    ),
    table(
      'proc-materials-trend',
      'Materials trend',
      [text('period', 'Period'), spend('cogs', 'COGS'), spend('materials', 'Materials'), num('share', 'Materials share', '%')],
      [
        ['2026-08', 20125, 11673, 58],
        ['2026-09', 20525, 11905, 58],
        ['2026-10', 21300, 12354, 58],
        ['YTD 2026-01 to 2026-10', 203625, 118103, 58],
      ],
    ),
    table(
      'proc-supplier-scorecard',
      'Supplier scorecard, October 2026',
      [text('supId', 'SUP_ID'), text('vendor', 'Vendor'), num('score', 'Score'), text('rating', 'Rating'), num('onTime', 'On-time', '%'), text('note', 'Note')],
      [
        ['SUP-01', 'Northwind Hyperscale Cloud', 91, 'Green', 99.5, 'SLA attainment 99.9%. Compliance Green. Risk High (sole source; continuity plan due 2026-12-31). Linked spec SPEC-HC-02-A (approved).'],
        ['SUP-02', 'Kestrel Security Tools', 78, 'Amber', 96.0, 'Compliance Amber (service level schedule expired 2026-09-30, GAP-02). Linked specs SPEC-HM-01-A and SPEC-HS-01-A (approved).'],
        ['SUP-03', 'Corvus Hardware Supply', 84, 'Green', 92.0, 'Lead time nine weeks for security appliances. Linked spec SPEC-TM-01-B (in review).'],
        ['SUP-04', 'Lumen Telecom Services', 80, 'Amber', 94.0, 'Sole source. Access line fault in UK under review. Linked spec SPEC-TM-01-A (approved).'],
        ['SUP-05', 'Brightwater Staffing Partners', 74, 'Red', null, 'No signed data processing agreement (GAP-01). Contract staff claim DSP-02 (EUR 95k) open.'],
        ['SUP-06', 'Oakline Facilities Management', 88, 'Green', 98.0, 'Compliance Green.'],
        ['SUP-07', 'Meridian Training Academy', 92, 'Green', null, 'Training completion data supplied on time.'],
        ['SUP-08', 'Pelham Legal Services', 86, 'Green', null, 'Matter turnaround within agreed time.'],
        ['SUP-09', 'Granite Logistics Network', 83, 'Green', null, 'OTIF in Operations 96.3 percent blended. Liability cap not reviewed since 2024 (GAP-03, due 2026-12-31).'],
        ['SUP-10', 'Silverline Software Licences', 81, 'Amber', null, 'Linked spec SPEC-HM-02-A is still a draft.'],
      ],
      'Scores are out of 100 and combine on-time delivery, SLA attainment, compliance and risk. Vendors on Red or Amber: 4 of 10.',
    ),
  ],
};
