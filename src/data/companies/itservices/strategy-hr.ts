/**
 * Strategy and HR tabs of the Halvern data set, as tables. Values and labels are the
 * data set's own. Percentages are written as numbers (8.0 for 8.0 percent).
 */

import type { CompanyDepartment } from '../types';
import { facts, num, table, text } from './table';

export const strategyDepartment: CompanyDepartment = {
  id: 'strategy',
  name: 'Strategy',
  summary:
    'Strategic initiatives, portfolio roles by brand, market share, FY2027 scenarios, and the M&A pipeline. Actuals are year to date, January to October 2026. Status rule: green at or above target, amber within 5 percent of target, red beyond that.',
  usedIn: [
    { label: 'Strategies and focus areas', to: '/strategy' },
    { label: 'Goals and planning', to: '/planning' },
    { label: 'Scorecard', to: '/scorecard' },
    { label: 'Market intelligence', to: '/market' },
  ],
  tables: [
    table(
      'strategy-initiatives',
      'Five strategic initiatives',
      [
        text('id', 'ID'),
        text('initiative', 'Initiative'),
        text('owner', 'Owner'),
        text('ownerBu', 'Owner BU'),
        text('source', 'Metric source'),
        text('brand', 'Brand'),
        num('target', 'Target'),
        num('actual', 'Actual'),
        text('unit', 'Unit'),
        text('rag', 'Status'),
      ],
      [
        ['INI-01', 'Managed Services recurring revenue growth', 'VP Managed Services', 'BU-01', 'Finance P&L, BR-01 net sales', 'BR-01', 8.0, 6.1, '% growth', 'Amber'],
        ['INI-02', 'Cloud migration pipeline', 'VP Cloud and Platforms', 'BU-02', 'Sales & Commercial, BR-02 pipeline', 'BR-02', 120000, 96400, 'EUR thousands', 'Amber'],
        ['INI-03', 'Security attach rate on managed contracts', 'VP Cybersecurity', 'BU-03', 'Sales & Commercial, BR-03 attach', 'BR-03', 35.0, 37.2, '%', 'Green'],
        ['INI-04', 'Delivery SLA attainment', 'Head of Service Delivery', 'BU-01', 'Operations / Service Delivery, SLA tab', 'BR-01', 98.5, 97.6, '%', 'Amber'],
        ['INI-05', 'Consumer subscriber churn reduction', 'VP Consumer Digital', 'BU-04', 'Customer Engagement, BR-04 churn', 'BR-04', 2.5, 2.9, '% per month (target 2.5 or lower)', 'Red'],
      ],
      'Initiatives: 5 (1 green, 3 amber, 1 red).',
    ),
    table(
      'strategy-portfolio-roles',
      'Portfolio roles by brand',
      [text('brandId', 'Brand ID'), text('brand', 'Brand'), text('role', 'Role'), text('direction', 'Direction'), text('investment', 'Investment')],
      [
        ['BR-01', 'Halvern Managed', 'Cash engine', 'Protect margin, grow through retention and attach.', 'Maintain'],
        ['BR-02', 'Halvern Cloud', 'Growth bet', 'Invest in migration capacity and partner channel.', 'Increase'],
        ['BR-03', 'Halvern Secure', 'Growth with high margin', 'Expand compliance offers into regulated sectors.', 'Increase in DE and NL'],
        ['BR-04', 'Tidemark Home Connect', 'Fix before scaling', 'Reduce churn in UK first.', 'Hold until churn target is met'],
      ],
    ),
    table(
      'strategy-market-share',
      'Market share',
      [text('market', 'Market'), num('fy2025', 'FY2025', '%'), num('ytd2026', 'YTD 2026', '%')],
      [
        ['DE', 1.9, 2.0],
        ['FR', 1.1, 1.1],
        ['NL', 1.4, 1.5],
        ['UK', 0.8, 0.8],
      ],
      'Halvern share of addressable IT services spend, by market. Market size basis: synthetic estimate, not drawn from any external report.',
    ),
    table(
      'strategy-scenarios',
      'FY2027 scenarios',
      [text('scenario', 'Scenario'), num('revenue', 'Revenue', 'EUR thousands'), num('change', 'Change on FY2026 forecast', '%'), text('assumptions', 'Assumptions')],
      [
        ['Base', 428000, 4.4, 'Cloud pipeline converts at 22 percent; Managed Services renewals at 94 percent; no change in FX from October 2026 levels (GBP to EUR 1.158).'],
        ['Downside', 392000, -4.4, 'Two sole-source suppliers (SUP-01, SUP-04) raise prices by 6 percent; UK churn stays above 2.9 percent; GBP to EUR falls to 1.120.'],
        ['Upside', 452000, 10.2, 'Security attach reaches 40 percent; one enterprise customer in DE expands to all four brands; GBP to EUR holds at 1.180.'],
      ],
      'FY2026 forecast revenue: EUR 410,000k.',
    ),
    table(
      'strategy-pipeline',
      'M&A and market-entry pipeline',
      [
        text('id', 'ID'),
        text('name', 'Name'),
        text('type', 'Type'),
        text('description', 'Description'),
        text('market', 'Market'),
        text('stage', 'Stage'),
        text('owner', 'Owner'),
        text('legalReview', 'Legal link'),
        text('decisionDate', 'Decision date'),
        text('status', 'Status'),
      ],
      [
        ['TGT-01', 'Project Larch', 'M&A', 'Cloud security consultancy in DE', 'DE', 'Due diligence', 'Corporate Development', 'LR-003', '2026-10-15', 'Overdue'],
        ['TGT-02', 'Project Ridge', 'M&A', 'Managed network operations provider in NL', 'NL', 'Screening', 'Corporate Development', 'LR-004', '2027-02-28', 'On track'],
        ['MKT-01', 'Public sector IT services entry', 'Market entry', 'Public sector IT services in FR', 'FR', 'Feasibility', 'VP Managed Services', 'LR-005', '2027-04-30', 'On track'],
      ],
      'TGT-01 decision date (2026-10-15) has passed; it is marked overdue and a decision is needed. Target names are fictional.',
    ),
  ],
};

export const hrDepartment: CompanyDepartment = {
  id: 'hr',
  name: 'HR',
  summary:
    'Headcount, org units, grades and pay bands, monthly movements, attrition, training and compliance, engagement, and employee records by ID. No personal data is held: employees appear by ID only.',
  usedIn: [
    { label: 'People and capability', to: '/people' },
    { label: 'Internal communications', to: '/internal' },
  ],
  tables: [
    table(
      'hr-headcount-cost-centre',
      'Headcount by cost centre, 31 October 2026',
      [text('ccId', 'CC_ID'), text('name', 'Cost centre'), text('bu', 'BU'), num('headcount', 'Headcount')],
      [
        ['CC-101', 'Managed Services Delivery', 'BU-01', 820],
        ['CC-102', 'Managed Services Sales', 'BU-01', 95],
        ['CC-201', 'Cloud Platform Engineering', 'BU-02', 580],
        ['CC-202', 'Cloud Solution Sales', 'BU-02', 70],
        ['CC-301', 'Security Operations', 'BU-03', 400],
        ['CC-302', 'Security Consulting', 'BU-03', 55],
        ['CC-401', 'Consumer Digital Product', 'BU-04', 60],
        ['CC-402', 'Consumer Customer Care', 'BU-04', 90],
        ['CC-901', 'Corporate Finance', 'Shared', 100],
        ['CC-902', 'Human Resources', 'Shared', 45],
        ['CC-903', 'Marketing', 'Shared', 40],
        ['CC-904', 'Legal and Compliance', 'Shared', 25],
        ['Total', '', '', 2380],
      ],
      'Total equals closing headcount in the roll-forward.',
    ),
    table(
      'hr-grades',
      'Grade structure and pay bands',
      [text('grade', 'Grade'), text('name', 'Name'), num('payMin', 'Pay band from', 'EUR'), num('payMax', 'Pay band to', 'EUR'), num('headcount', 'Headcount')],
      [
        ['G1', 'Associate', 38000, 48000, 520],
        ['G2', 'Consultant', 48000, 62000, 780],
        ['G3', 'Senior', 62000, 80000, 610],
        ['G4', 'Lead', 80000, 102000, 300],
        ['G5', 'Principal', 102000, 130000, 120],
        ['G6', 'Director', 130000, 165000, 50],
        ['Total', '', null, null, 2380],
      ],
      'Annual base pay bands in EUR, gross, for planning only. Individual pay is not held.',
    ),
    table(
      'hr-rollforward',
      'Monthly headcount roll-forward',
      [text('period', 'Period'), num('opening', 'Opening'), num('hires', 'Hires'), num('leavers', 'Leavers'), num('closing', 'Closing'), num('attrition', 'Attrition, annualised', '%')],
      [
        ['2026-08', 2366, 22, 15, 2373, 7.6],
        ['2026-09', 2373, 19, 17, 2375, 8.6],
        ['2026-10', 2375, 24, 19, 2380, 9.6],
        ['YTD 2026-01 to 2026-10', 2298, 312, 230, 2380, 12.0],
      ],
      'Attrition is leavers multiplied by 12, divided by opening headcount (12/10 for the year to date).',
    ),
    table(
      'hr-training',
      'Training and compliance, 31 October 2026',
      [text('id', 'ID'), text('training', 'Training'), num('completion', 'Completion', '%'), num('target', 'Target', '%'), text('status', 'Status'), text('due', 'Due'), text('overdue', 'Overdue')],
      [
        ['TRN-01', 'Information security annual training', 97.4, 95, 'Green', '2026-12-31', 'No'],
        ['TRN-02', 'Code of conduct', 98.9, 98, 'Green', '2026-12-31', 'No'],
        ['TRN-03', 'GDPR refresher for marketing and customer staff', 96.8, 98, 'Amber', '2026-10-31', 'Yes'],
        ['TRN-04', 'ISO 27001 role-based training for delivery staff', 91.0, 95, 'Amber', '2026-11-30', 'No'],
      ],
    ),
    facts('hr-engagement', 'Engagement survey, October 2026', [
      ['Response rate', '81%'],
      ['Engagement index', '74 (target 76)'],
      ['Employee net promoter score', '+22 (up from +18 in April 2026)'],
      ['Lowest-scoring theme', 'Career progression for grades G2 and G3'],
      ['Action owner', 'HR business partner, Managed Services'],
      ['Review date', '2027-01-31'],
    ]),
    table(
      'hr-employee-records',
      'Employee records (IDs only)',
      [text('id', 'Employee ID'), text('bu', 'BU'), text('cc', 'Cost centre'), text('grade', 'Grade'), text('market', 'Market'), text('status', 'Status'), text('leaveMonth', 'Leave month')],
      [
        ['EMP-000101', 'BU-01', 'CC-101', 'G3', 'DE', 'Active', null],
        ['EMP-000214', 'BU-02', 'CC-201', 'G4', 'FR', 'Active', null],
        ['EMP-000388', 'BU-03', 'CC-301', 'G2', 'NL', 'Active', null],
        ['EMP-001207', 'BU-04', 'CC-402', 'G1', 'UK', 'Leaver', '2026-10'],
        ['EMP-002045', 'BU-02', 'CC-202', 'G5', 'DE', 'Active', null],
      ],
      'Sample of five records. No names, contact details, or personal identifiers are held.',
    ),
  ],
};
