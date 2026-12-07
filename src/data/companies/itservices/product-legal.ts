/**
 * Product Development and Legal tabs of the Halvern data set, as tables. Values and
 * labels are the data set's own. Supplier contract run-rates follow the budget mask.
 */

import type { CompanyDepartment } from '../types';
import { num, spend, table, text } from './table';

export const productDevelopmentDepartment: CompanyDepartment = {
  id: 'product-development',
  name: 'Product Development',
  summary:
    'Product pipeline, stage gates, service designs, specifications with supplier links, tests with results, and claims and certifications with evidence. Covers the eight products in the price list. A product moves to the next gate only when its gate review is recorded with a decision.',
  usedIn: [
    { label: 'Products on campaigns (launch gate)', to: '/campaigns' },
    { label: 'Claims and guardrails', to: '/guardrails' },
    { label: 'Assets carrying claims', to: '/dam' },
  ],
  tables: [
    table(
      'pd-stage-gates',
      'Stage gates',
      [text('gate', 'Gate'), text('name', 'Name')],
      [
        ['G0', 'Idea'],
        ['G1', 'Concept'],
        ['G2', 'Design'],
        ['G3', 'Build'],
        ['G4', 'Launch preparation'],
        ['G5', 'Live'],
      ],
    ),
    table(
      'pd-pipeline',
      'Product pipeline',
      [
        text('id', 'Product ID'),
        text('product', 'Product'),
        text('brand', 'Brand'),
        text('bu', 'BU'),
        text('cc', 'Cost centre'),
        text('stage', 'Stage'),
        text('nextDate', 'Next gate or review'),
        text('status', 'Status'),
        text('note', 'Note'),
      ],
      [
        ['PD-HM-01', 'Managed Core Service', 'BR-01', 'BU-01', 'CC-101', 'G4 Launch preparation', '2026-12-10', 'On track', ''],
        ['PD-HM-02', 'Managed Service Desk Premium', 'BR-01', 'BU-01', 'CC-101', 'G3 Build', '2027-01-20', 'On track', ''],
        ['PD-HC-01', 'Cloud Migration Assessment', 'BR-02', 'BU-02', 'CC-201', 'G5 Live', '2026-09-30', 'Overdue', 'Annual review due 2026-09-30, now overdue.'],
        ['PD-HC-02', 'Cloud Platform Operations', 'BR-02', 'BU-02', 'CC-201', 'G2 Design', '2027-03-15', 'On track', 'Load test failed (TST-003).'],
        ['PD-HS-01', 'Managed Detection and Response', 'BR-03', 'BU-03', 'CC-301', 'G5 Live', '2027-02-28', 'Live', 'Next review 2027-02-28.'],
        ['PD-HS-02', 'Compliance Pack ISO 27001', 'BR-03', 'BU-03', 'CC-301', 'G4 Launch preparation', '2026-11-30', 'At risk', 'Claim review open.'],
        ['PD-TM-01', 'Home Connect Plus', 'BR-04', 'BU-04', 'CC-401', 'G5 Live', '2026-10-15', 'Overdue', 'Annual review due 2026-10-15, now overdue. Uptime target missed in testing.'],
        ['PD-TM-02', 'Small Business Connect', 'BR-04', 'BU-04', 'CC-401', 'G1 Concept', '2027-02-01', 'On track', ''],
      ],
      'Products: 8. Live: 3 (PD-HC-01, PD-HS-01, PD-TM-01). Product owners are the business unit heads in Master Data.',
    ),
    table(
      'pd-specifications',
      'Specifications and supplier links',
      [
        text('id', 'Specification'),
        text('description', 'Description'),
        text('version', 'Version'),
        text('status', 'Status'),
        text('supplier', 'Supplier'),
        text('soleSource', 'Sole source'),
        text('contract', 'Contract'),
        text('licenceSupplier', 'Licence supplier'),
        text('usedBy', 'Used by'),
      ],
      [
        ['SPEC-HC-02-A', 'Cloud platform reference architecture', '2.1', 'Approved', 'SUP-01 Northwind Hyperscale Cloud', 'Yes', 'CTR-2024-011', '', 'PD-HC-02'],
        ['SPEC-HM-01-A', 'Endpoint management agent', '3.0', 'Approved', 'SUP-02 Kestrel Security Tools', 'No', 'CTR-2025-004', '', 'PD-HM-01'],
        ['SPEC-HS-01-A', 'Detection rule set', '1.4', 'Approved', 'SUP-02 Kestrel Security Tools', 'No', 'CTR-2025-004', 'SUP-10 Silverline Software Licences (CTR-2025-015)', 'PD-HS-01'],
        ['SPEC-HM-02-A', 'Service desk tooling', '1.0', 'Draft', 'SUP-10 Silverline Software Licences', 'No', 'CTR-2025-015', '', 'PD-HM-02'],
        ['SPEC-TM-01-A', 'Home connectivity service', '1.2', 'Approved', 'SUP-04 Lumen Telecom Services', 'Yes', 'CTR-2023-027', '', 'PD-TM-01'],
        ['SPEC-TM-01-B', 'Home router hardware', '1.0', 'Under review', 'SUP-03 Corvus Hardware Supply', 'No', 'CTR-2024-019', '', 'PD-TM-01'],
      ],
      'Specifications: 6, of which 4 approved and 2 in draft or review. SPEC-HM-02-A and SPEC-TM-01-B need sign-off before their products can pass gate G3.',
    ),
    table(
      'pd-tests',
      'Tests and results',
      [text('id', 'Test'), text('test', 'Description'), text('product', 'Product'), text('date', 'Date'), text('result', 'Result'), text('measure', 'Measured'), text('target', 'Target or limit'), text('followUp', 'Follow-up')],
      [
        ['TST-001', 'Endpoint agent performance', 'PD-HM-01', '2026-09-18', 'Pass', 'CPU overhead 1.8%', '3.0% limit', ''],
        ['TST-002', 'Detection efficacy', 'PD-HS-01', '2026-08-27', 'Pass', 'Detection rate 92%', '90%', ''],
        ['TST-003', 'Load test at 5,000 workloads', 'PD-HC-02', '2026-10-22', 'Fail', 'p95 latency 2.3 seconds', '1.5 seconds', 'Retest planned for 2026-12-05'],
        ['TST-004', 'Router uptime over 30 days', 'PD-TM-01', '2026-10-30', 'Fail', 'Uptime 99.2%', '99.5%', 'Retest planned for 2026-12-15'],
        ['TST-005', 'Audit readiness walkthrough', 'PD-HS-02', '2026-10-12', 'Pass with two findings', '2 findings', '', 'Both findings due for closure by 2026-11-30'],
      ],
      'Tests: 5, of which 3 passed and 2 failed. Results are from synthetic test runs.',
    ),
    table(
      'pd-claims',
      'Claims and certifications',
      [text('id', 'Claim'), text('claim', 'Wording'), text('products', 'Products'), text('evidence', 'Evidence'), text('status', 'Status'), text('dates', 'Dates and conditions')],
      [
        ['CLM-001', 'Certified to ISO 27001 for managed security operations', 'PD-HS-01, PD-HS-02', 'CERT-ISO27001-2025', 'Approved', 'Issued 2025-06-30, expires 2028-06-29'],
        ['CLM-002', 'SOC 2 Type II report available', 'PD-HC-01, PD-HC-02', 'SOC 2 Type II report, period 2025-07-01 to 2026-06-30', 'Approved', 'Renewal report due 2026-12-31'],
        ['CLM-003', 'Average response time under 15 minutes for critical incidents', 'PD-HM-01', 'Q3 2026 service data, average 13 minutes', 'In legal review', 'Legal review LR-001'],
        ['CLM-004', 'Up to 40 percent lower cloud run costs', 'PD-HC-02', 'None', 'Withdrawn', 'Not supported by test data'],
        ['CLM-005', 'Gigabit home connection with 99.9 percent uptime', 'PD-TM-01', 'TST-004 failed at 99.2 percent', 'Blocked', 'Blocked until retest passes'],
        ['CLM-006', 'Blocks 99 percent of threats', 'PD-HS-01', 'TST-002 at 92 percent, and the 2025 report that supported the claim', 'Expired', 'Expired on 2026-09-30. Claim must not appear in assets.'],
      ],
      'Claims: 6, of which 2 approved, 1 in review, 1 blocked, 1 expired, 1 withdrawn.',
    ),
  ],
};

export const legalDepartment: CompanyDepartment = {
  id: 'legal',
  name: 'Legal',
  summary:
    'Legal entities, contract register, trademarks, compliance review status, vendor contract gaps, and disputes with provisions. Contract values use the October 2026 run-rate. Legal review IDs (LR-) referenced in Strategy and Product Development are assigned here.',
  usedIn: [
    { label: 'Rulebook and legal clauses', to: '/rulebook' },
    { label: 'Claims and guardrails', to: '/guardrails' },
    { label: 'Agencies and contracts', to: '/agencies' },
    { label: 'Privacy and consent', to: '/privacy' },
  ],
  tables: [
    table(
      'legal-entities',
      'Legal entities',
      [text('id', 'ID'), text('entity', 'Entity'), text('country', 'Country'), text('registration', 'Registration (synthetic)'), text('currency', 'Currency'), text('serves', 'Role')],
      [
        ['LE-01', 'Halvern Technologies Group GmbH', 'Germany', 'DE-HRB-1001', 'EUR', 'Parent'],
        ['LE-02', 'Halvern Technologies France SAS', 'France', 'FR-SIREN-2001', 'EUR', 'Serves FR customers and distributors'],
        ['LE-03', 'Halvern Technologies Netherlands BV', 'Netherlands', 'NL-KVK-3001', 'EUR', 'Serves NL customers'],
        ['LE-04', 'Halvern Technologies UK Ltd', 'United Kingdom', 'UK-CRN-4001', 'GBP', 'Serves UK retail partner and UK customers'],
      ],
    ),
    table(
      'legal-contracts-suppliers',
      'Contract register: suppliers (October run-rate)',
      [text('id', 'Contract ID'), text('supplier', 'Supplier'), text('supId', 'SUP_ID'), text('soleSource', 'Sole source'), spend('monthly', 'Monthly run-rate'), spend('annual', 'Annual value')],
      [
        ['CTR-2024-011', 'Northwind Hyperscale Cloud', 'SUP-01', 'Yes', 1850, 22200],
        ['CTR-2025-004', 'Kestrel Security Tools', 'SUP-02', 'No', 310, 3720],
        ['CTR-2024-019', 'Corvus Hardware Supply', 'SUP-03', 'No', 420, 5040],
        ['CTR-2023-027', 'Lumen Telecom Services', 'SUP-04', 'Yes', 265, 3180],
        ['CTR-2025-010', 'Brightwater Staffing Partners', 'SUP-05', 'No', 680, 8160],
        ['CTR-2024-031', 'Oakline Facilities Management', 'SUP-06', 'No', 190, 2280],
        ['CTR-2025-002', 'Meridian Training Academy', 'SUP-07', 'No', 45, 540],
        ['CTR-2025-007', 'Pelham Legal Services', 'SUP-08', 'No', 60, 720],
        ['CTR-2024-040', 'Granite Logistics Network', 'SUP-09', 'No', 520, 6240],
        ['CTR-2025-015', 'Silverline Software Licences', 'SUP-10', 'No', 240, 2880],
        ['Total', '', '', '', 4580, 54960],
      ],
      'Annual value is the monthly run-rate multiplied by 12. Run-rates are not signed contract totals.',
    ),
    table(
      'legal-contracts-customers',
      'Contract register: customers and distributors (October run-rate)',
      [text('id', 'Contract ID'), text('party', 'Party'), text('partyId', 'Party ID'), text('market', 'Market'), num('octoberSellIn', 'October sell-in', 'EUR thousands'), num('annual', 'Annual value', 'EUR thousands')],
      [
        ['MSA-RT-01', 'Nordlicht Industrie AG', 'RT-01', 'DE', 8600, 103200],
        ['MSA-RT-02', 'Seine Logistique SAS', 'RT-02', 'FR', 6000, 72000],
        ['MSA-RT-03', 'Zeeland Health NV', 'RT-03', 'NL', 5000, 60000],
        ['MSA-RT-04', 'Thames Retail Group Ltd', 'RT-04', 'UK', 7200, 86400],
        ['DA-DS-01', 'Brightpath Distribution GmbH', 'DS-01', 'DE', 5300, 63600],
        ['DA-DS-02', 'Rivage Channel SARL', 'DS-02', 'FR', 3400, 40800],
        ['Total', '', '', '', 35500, 426000],
      ],
      'Annual value is October sell-in multiplied by 12, matching the Sales & Commercial sell-in table. The total equals October gross sales multiplied by 12.',
    ),
    table(
      'legal-trademarks',
      'Trademarks',
      [text('id', 'ID'), text('mark', 'Mark'), text('type', 'Type'), text('territory', 'Territory'), text('status', 'Status'), text('date', 'Key date')],
      [
        ['TM-01', 'Halvern', 'Word mark', 'European Union', 'Registered', 'Expires 2031-05-14'],
        ['TM-02', 'Halvern Secure', 'Word mark', 'European Union', 'Application', 'Opposition period open until 2026-12-10'],
        ['TM-03', 'Tidemark', 'Word mark', 'United Kingdom', 'Registered', 'Renewal due 2026-12-20; renewal filing in progress'],
        ['TM-04', 'Tidemark Home Connect', 'Word mark', 'Germany', 'Clear search, not yet filed', ''],
      ],
    ),
    table(
      'legal-compliance-reviews',
      'Compliance review status',
      [text('id', 'Review'), text('item', 'Item'), text('subject', 'Subject'), text('status', 'Status'), text('owner', 'Owner'), text('due', 'Due'), text('overdue', 'Overdue')],
      [
        ['LR-001', 'CLM-003', 'Critical incident response time under 15 minutes (PD-HM-01)', 'In review', 'Legal and Compliance', '2026-11-20', 'No'],
        ['LR-002', 'CLM-005', 'Gigabit home connection with 99.9 percent uptime (PD-TM-01)', 'Blocked until retest passes', 'Legal and Compliance', '2026-12-15', 'No'],
        ['LR-003', 'TGT-01', 'Project Larch due diligence', 'Review open', 'Legal and Compliance', '2026-10-15', 'Yes'],
        ['LR-004', 'TGT-02', 'Project Ridge screening', 'Not started', 'Legal and Compliance', '2027-01-31', 'No'],
        ['LR-005', 'MKT-01', 'Public sector entry in France, procurement review', 'Not started', 'Legal and Compliance', '2027-03-31', 'No'],
        ['LR-006', 'TM-03', 'Tidemark trademark renewal', 'In progress', 'Legal and Compliance', '2026-12-20', 'No'],
      ],
    ),
    table(
      'legal-vendor-gaps',
      'Vendor contract gaps',
      [text('id', 'Gap'), text('supplier', 'Supplier'), text('supId', 'SUP_ID'), text('gap', 'Gap'), text('owner', 'Action owner'), text('due', 'Due')],
      [
        ['GAP-01', 'Brightwater Staffing Partners', 'SUP-05', 'No signed data processing agreement on file. Contract staff access personal data.', 'Procurement and Legal', '2026-11-30'],
        ['GAP-02', 'Kestrel Security Tools', 'SUP-02', 'Service level schedule expired on 2026-09-30. Renewal is in negotiation.', 'Procurement', '2026-11-30 (overdue if not signed)'],
        ['GAP-03', 'Granite Logistics Network', 'SUP-09', 'Liability cap not reviewed since 2024.', 'Legal', '2026-12-31'],
      ],
    ),
    table(
      'legal-disputes',
      'Disputes and provisions',
      [text('id', 'Dispute'), text('party', 'Party'), text('partyId', 'Party ID'), text('matter', 'Matter'), num('claim', 'Claim', 'EUR thousands'), text('status', 'Status'), num('provision', 'Provision', 'EUR thousands'), text('basis', 'Provision basis'), text('next', 'Next step')],
      [
        ['DSP-01', 'Zeeland Health NV', 'RT-03', 'Claim for service credits', 420, 'Open', 180, 'Probable', 'Hearing 2026-11-20'],
        ['DSP-02', 'Brightwater Staffing Partners (contract staff supplier)', 'SUP-05', 'Claim for unpaid holiday pay', 95, 'Open', 0, 'Possible outcome only (nil provision)', 'Mediation date to be set'],
        ['DSP-03', 'UK regulator query on email consent for Tidemark Home Connect (PECR)', 'RT-04', 'Email consent', null, 'Open', 25, '', 'Response due 2026-11-28'],
        ['Total', '', '', '', null, '', 205, '', ''],
      ],
      'Provisions are for planning only and are not an accounting assessment.',
    ),
  ],
};
