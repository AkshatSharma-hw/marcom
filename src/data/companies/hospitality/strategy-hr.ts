/** Strategy (Synthetic) and HR (Synthetic). */

import type { CompanyDepartment } from '../types';
import { num, spend, table, text } from './table';

export const strategyDepartment: CompanyDepartment = {
  id: 'strategy',
  name: 'Strategy',
  summary:
    'Five strategic initiatives, each with a metric measured in another tab, a target, a YTD actual and a RAG status; portfolio roles by brand; market share by market; three FY2027 scenarios; and the M&A and market-entry pipeline, linked to Legal. Milestone: the S1 booking engine upgrade planned for 30 June 2026 is overdue.',
  usedIn: [
    { label: 'Strategy (S1 to S5 as strategies and KPIs)', to: '/strategy' },
    { label: 'Market intelligence (market share trends)', to: '/market' },
    { label: 'Planning (FY2027 scenarios in assumptions)', to: '/planning' },
  ],
  tables: [
    table('st-initiatives', 'Strategic initiatives, metrics, targets and RAG status (YTD to 31 October 2026)', 'RAG rule: Green means at or better than target; Amber worse by up to 5% relative; Red worse by more than 5% relative. For S2 and S3 lower is better (as for S4).', [
      text('initiative', 'Initiative'), text('metric', 'Metric'), text('source_tab', 'Source tab'), text('unit', 'Unit'), num('target', 'Target'), num('actual', 'Actual'), text('rag', 'RAG'),
    ], [
      ['S1 Grow direct booking share (BR-LUM, BR-TDW)', 'Direct channel share of sell-out units (RT-DIR)', 'Sales & Commercial', '%', 38.0, 34.6, 'Red'],
      ['S2 Reduce trade intensity', 'Trade spend as % of gross sales', 'Finance', '%', 14.0, 15.2, 'Red'],
      ['S3 Improve guest experience', 'Complaints per 100,000 stays', 'Customer Engagement', 'rate', 120.0, 134.0, 'Red'],
      ['S4 Reduce front-of-house attrition', 'Annualised attrition (leavers x 12 / opening headcount)', 'HR', '%', 18.0, 16.4, 'Green'],
      ['S5 Improve supply reliability', 'On time in full (OTIF), all markets', 'Operations', '%', 95.0, 94.1, 'Amber'],
    ]),
    table('st-portfolio-roles', 'Portfolio roles by brand', 'The role each brand plays in the portfolio.', [
      text('brand_id', 'Brand ID'), text('brand', 'Brand'), text('business_model', 'Business model'), text('portfolio_role', 'Portfolio role'), text('rationale', 'Rationale'),
    ], [
      ['BR-LUM', 'Lumen Hotels', 'B2C', 'Grow (core volume)', 'Largest room-night base; direct channel gap is the main lever'],
      ['BR-TDW', 'Tidewater Resorts', 'B2C', 'Invest (premium seasonal)', 'Highest rate potential; capacity constrained in peak months'],
      ['BR-ASR', 'Aster Residences', 'mixed', 'Harvest (cash)', 'Stable corporate contracts; limited new build'],
      ['BR-MRD', 'Meridian Meetings', 'B2B', 'Build (events growth)', 'Long sales cycle; growing corporate events demand'],
    ]),
    table('st-market-share', 'Market share of hotel room-nights in group segments', 'An illustrative synthetic industry panel, not a published source.', [
      text('market_code', 'Market code'), num('prior_year_2025_pct', 'Prior year 2025', '%'), num('ytd_2026_pct', 'YTD 2026', '%'), num('change_points', 'Change', 'points'),
    ], [
      ['DE', 3.8, 4.0, 0.2],
      ['ES', 2.1, 2.2, 0.1],
      ['NL', 2.9, 3.0, 0.1],
      ['UK', 1.7, 1.6, -0.1],
      ['CH', 0.9, 0.9, 0.0],
    ]),
    table('st-fy2027-scenarios', 'FY2027 scenarios (EUR thousands)', 'Scenario gross sales start from an FY2026 forecast of EUR 412,300 thousand. Gross sales = forecast x (1 + growth); trade spend = gross sales x trade intensity; net sales = gross sales - trade spend.', [
      text('scenario', 'Scenario'), num('gross_sales_growth_pct', 'Gross sales growth', '%'), num('trade_intensity_pct', 'Trade intensity', '%'), num('gross_sales', 'Gross sales', 'EUR thousands'), spend('trade_spend', 'Trade spend'), num('net_sales', 'Net sales', 'EUR thousands'), text('key_assumptions', 'Key assumptions'),
    ], [
      ['Base', 4.0, 14.0, 428792, 60031, 368761, 'Occupancy flat; direct share reaches 36%; complaints fall to 125 per 100,000 stays'],
      ['Downside', -1.5, 15.5, 406116, 62948, 343168, 'Demand softens in ES and UK; GBP weakens to 1.12 EUR; attrition rises to 20%'],
      ['Upside', 7.0, 13.0, 441161, 57351, 383810, 'Direct share reaches 40%; TDW peak-season rate growth; OTIF reaches 96%'],
    ]),
    table('st-pipeline', 'M&A and market-entry pipeline (linked to Legal matters)', 'PT and GR appear only in the pipeline. The NDA for PIPE-01 expired on 2026-09-30 and is labelled expired; a renewal is needed before due diligence continues.', [
      text('pipeline_id', 'Pipeline ID'), text('opportunity', 'Opportunity'), text('type', 'Type'), text('market_code', 'Market code'), text('stage', 'Stage'), text('legal_matter_id', 'Legal matter ID'), text('target_signing', 'Target signing'),
    ], [
      ['PIPE-01', 'Boutique city hotel group, Porto (3 properties)', 'Acquisition', 'PT', 'Due diligence', 'LG-0042', '2027-Q1'],
      ['PIPE-02', 'Two coastal resorts, Greece', 'Franchise agreement', 'GR', 'Negotiation', 'LG-0043', '2027-Q2'],
      ['PIPE-03', 'Conference venue extension, Zurich', 'Management contract', 'CH', 'Screening', 'LG-0044', '2027-Q3'],
    ]),
  ],
};

export const hrDepartment: CompanyDepartment = {
  id: 'hr',
  name: 'HR',
  summary:
    'Org units tied to cost centres, the grade structure and pay bands, the monthly headcount roll-forward and attrition, training and compliance, the engagement survey, and employee records keyed by ID only (no personal data). Headcount 3,912 at 31 October 2026; YTD annualised attrition 16.4%.',
  usedIn: [
    { label: 'People', to: '/people' },
    { label: 'Internal communications', to: '/internal' },
    { label: 'Strategy (S4 attrition)', to: '/strategy' },
  ],
  tables: [
    table('hr-headcount-payroll', 'Org units, headcount and YTD payroll cost by cost centre (31 October 2026)', 'Demo cost centres hold 1,501 people; the other 35 properties are one aggregate line with no cost-centre key (open item). Payroll = closing headcount x annual loaded cost x 10/12 (EUR 62,000 corporate, EUR 31,000 property), a demo assumption.', [
      text('org_unit', 'Org unit'), text('cc_id', 'CC ID'), text('bu_id', 'BU ID'), num('headcount', 'Headcount'), spend('ytd_payroll', 'YTD payroll'),
    ], [
      ['Group Executive and Strategy', 'CC-1000', 'Group', 22, 1137],
      ['Group Finance', 'CC-1100', 'Group', 41, 2118],
      ['Group HR', 'CC-1200', 'Group', 18, 930],
      ['Group Sales and Revenue Management', 'CC-1300', 'Group', 36, 1860],
      ['Group Marketing', 'CC-1400', 'Group', 44, 2273],
      ['Procurement and Supply Chain', 'CC-1500', 'Group', 29, 1498],
      ['Legal and Compliance', 'CC-1600', 'Group', 14, 723],
      ['Product Development', 'CC-1700', 'Group', 27, 1395],
      ['Group Operations', 'CC-1800', 'Group', 58, 2997],
      ['Lumen Berlin Mitte', 'CC-1110', 'BU-LEI', 262, 6768],
      ['Lumen Amsterdam Canal', 'CC-1120', 'BU-LEI', 178, 4598],
      ['Tidewater Malaga Bay', 'CC-1130', 'BU-LEI', 401, 10359],
      ['Aster London Court', 'CC-1210', 'BU-CORP', 152, 3927],
      ['Meridian Zurich Conference Centre', 'CC-1220', 'BU-CORP', 219, 5658],
      ['Other 35 group properties (aggregate, no cost centre key)', 'not keyed', 'mixed', 2411, 62302],
      ['Total group', null, null, 3912, 108543],
    ]),
    table('hr-grades', 'Grade structure and pay bands (base salary, EUR per year)', 'Six grades.', [
      text('grade', 'Grade'), text('title', 'Title'), num('minimum', 'Minimum', 'EUR per year'), num('midpoint', 'Midpoint', 'EUR per year'), num('maximum', 'Maximum', 'EUR per year'),
    ], [
      ['G1', 'Team member', 26000, 29500, 33000],
      ['G2', 'Senior team member', 28500, 32000, 36000],
      ['G3', 'Supervisor', 32000, 36500, 41000],
      ['G4', 'Manager', 40000, 46000, 52000],
      ['G5', 'Senior manager', 50000, 58000, 66000],
      ['G6', 'Director', 64000, 74000, 84000],
    ]),
    table('hr-roll-forward', 'Monthly headcount roll-forward and attrition, January to October 2026', 'Monthly attrition = leavers x 12 / opening headcount. The YTD row\'s attrition is annualised: total leavers x 12 / 10 / opening headcount on 1 January (3,870) = 16.4%, the S4 figure.', [
      text('month', 'Month'), num('opening', 'Opening'), num('hires', 'Hires'), num('leavers', 'Leavers'), num('closing', 'Closing'), num('monthly_attrition_pct', 'Monthly attrition', '%'),
    ], [
      ['2026-01', 3870, 52, 46, 3876, 14.3],
      ['2026-02', 3876, 48, 44, 3880, 13.6],
      ['2026-03', 3880, 55, 47, 3888, 14.5],
      ['2026-04', 3888, 60, 50, 3898, 15.4],
      ['2026-05', 3898, 58, 52, 3904, 16.0],
      ['2026-06', 3904, 62, 55, 3911, 16.9],
      ['2026-07', 3911, 64, 58, 3917, 17.8],
      ['2026-08', 3917, 61, 59, 3919, 18.1],
      ['2026-09', 3919, 58, 57, 3920, 17.5],
      ['2026-10', 3920, 53, 61, 3912, 18.7],
      ['YTD', 3870, 571, 529, 3912, 16.4],
    ]),
    table('hr-training', 'Training and compliance status (at 6 November 2026)', 'Three of six topics are overdue.', [
      text('topic', 'Topic'), text('required_for', 'Required for'), num('completion_pct', 'Completion', '%'), text('due_date', 'Due date'), text('status', 'Status'),
    ], [
      ['Food safety (HACCP)', 'F&B and housekeeping staff', 96.8, '2026-09-30', 'Overdue (3.2% outstanding)'],
      ['Anti-harassment', 'all staff', 97.1, '2026-06-30', 'Overdue (2.9% outstanding)'],
      ['Accessibility awareness', 'customer-facing staff', 81.4, '2026-10-31', 'Overdue (18.6% outstanding)'],
      ['Data protection (GDPR)', 'all staff', 98.2, '2026-12-31', 'On track'],
      ['Fire safety', 'property staff', 94.5, '2026-11-30', 'On track'],
      ['Responsible alcohol service', 'F&B staff', 89.0, '2026-12-15', 'On track'],
    ]),
    table('hr-engagement', 'Engagement survey results (pulse surveys, closed dates passed)', 'Engagement index on a 0 to 100 scale.', [
      text('survey', 'Survey'), text('closed', 'Closed'), num('response_rate_pct', 'Response rate', '%'), num('engagement_index', 'Engagement index', '0 to 100'), num('bu_lei_index', 'BU-LEI index', '0 to 100'), num('bu_corp_index', 'BU-CORP index', '0 to 100'),
    ], [
      ['Pulse survey, April 2026', '2026-04-30', 74.1, 69, 68, 70],
      ['Pulse survey, October 2026', '2026-10-16', 78.2, 71, 70, 73],
    ]),
    table('hr-employees', 'Sample employee records (ID only, no personal data)', 'Keyed by emp_id and cc_id only.', [
      text('emp_id', 'EMP ID'), text('cc_id', 'CC ID'), text('grade', 'Grade'), text('employment_type', 'Employment type'), text('status', 'Status'),
    ], [
      ['EMP-000101', 'CC-1110', 'G2', 'full-time', 'active'],
      ['EMP-000102', 'CC-1130', 'G1', 'part-time', 'active'],
      ['EMP-000103', 'CC-1210', 'G4', 'full-time', 'active'],
      ['EMP-000104', 'CC-1400', 'G3', 'full-time', 'leaver (2026-10-14)'],
      ['EMP-000105', 'CC-1800', 'G5', 'full-time', 'active'],
      ['EMP-000106', 'CC-1220', 'G2', 'fixed-term', 'active (contract ends 2026-12-31)'],
      ['EMP-000107', 'CC-1100', 'G4', 'full-time', 'transferred to CC-1000 (2026-09-01)'],
      ['EMP-000108', 'CC-1120', 'G1', 'full-time', 'leaver (2026-08-20)'],
    ]),
  ],
};
