/** Product Development (Synthetic) and Legal (Synthetic). */

import type { CompanyDepartment } from '../types';
import { num, spend, spendText, table, text } from './table';

export const productDevelopmentDepartment: CompanyDepartment = {
  id: 'product-development',
  name: 'Product Development',
  summary:
    'Replaces R&D in this industry: service and product design. The nine products behind the marketing SKUs with their stage and gate history, the stage-gated design pipeline (ten projects, budget EUR 2,650k), the digital check-in pilot, the team and the cost of the function.',
  usedIn: [
    { label: 'Products and SKUs (STP, SC-03 hierarchy)', to: '/stp' },
    { label: 'Campaigns (product launches)', to: '/campaigns' },
    { label: 'Internal communications (digital check-in rollout)', to: '/internal' },
  ],
  tables: [
    table('pd-catalogue', 'Product catalogue linked to SKUs and stage gates', 'Five products are live, two in redesign, one in pilot and one at concept. Gates run G0 idea, G1 concept, G2 design, G3 pilot, G4 launch, G5 live review.', [
      text('product_id', 'Product ID'), text('brand_id', 'Brand ID'), text('sku_id', 'SKU ID'), text('product', 'Product'), text('stage', 'Stage'), text('last_gate', 'Last gate'), text('next_gate', 'Next gate'),
    ], [
      ['PD-LUM-ROOM-STD', 'BR-LUM', 'SKU-LUM-STD', 'Standard room', 'Live', 'G5 (2026-06-30)', 'G5 review (2027-06)'],
      ['PD-LUM-ROOM-BIZ', 'BR-LUM', 'SKU-LUM-BIZ', 'Business room', 'In redesign', 'G2 (2026-09-15)', 'G3 pilot (2026-12)'],
      ['PD-LUM-PKG-BRK', 'BR-LUM', 'SKU-LUM-BRK', 'Breakfast add-on', 'Live', 'G4 (2026-03-31)', 'G5 review (2027-03)'],
      ['PD-TDW-ROOM-SEA', 'BR-TDW', 'SKU-TDW-SEA', 'Sea-view room', 'Live', 'G5 (2026-05-31)', 'G5 review (2027-05)'],
      ['PD-TDW-PKG-SPA', 'BR-TDW', 'SKU-TDW-SPA', 'Spa package, three nights', 'Pilot', 'G3 (2026-08-31)', 'G4 launch (2026-12)'],
      ['PD-ASR-APT-1BR', 'BR-ASR', 'SKU-ASR-1BR', 'One-bedroom apartment', 'Live', 'G5 (2026-04-30)', 'G5 review (2027-04)'],
      ['PD-ASR-CORP-RATE', 'BR-ASR', 'SKU-ASR-CORP', 'Corporate monthly rate', 'Concept', 'G1 (2026-10-15)', 'G2 design (2027-01)'],
      ['PD-MRD-MEET-DAY', 'BR-MRD', 'SKU-MRD-DAY', 'Meeting room day rate', 'Live', 'G5 (2026-07-31)', 'G5 review (2027-07)'],
      ['PD-MRD-FB-GALA', 'BR-MRD', 'SKU-MRD-GALA', 'Gala dinner, per guest', 'In redesign', 'G2 (2026-10-02)', 'G3 pilot (2027-01)'],
    ]),
    table('pd-pipeline', 'Design pipeline, year to date (EUR thousands; forecast at completion, EAC)', 'YTD spend is 68.2% of budget; EAC is EUR 2,733k (+3.1%). One project is Red (PRJ-2026-003), three are Amber.', [
      text('project_id', 'Project ID'), text('project', 'Project'), text('brand_id', 'Brand ID'), text('gate', 'Gate'), spend('budget', 'Budget'), spend('spend_ytd', 'Spend YTD'), spend('eac', 'EAC'), num('eac_vs_budget_pct', 'EAC vs budget', '%'), text('rag', 'RAG'),
    ], [
      ['PRJ-2026-001', 'Business room refresh', 'BR-LUM', 'G2', 620, 388, 640, 3.2, 'Amber'],
      ['PRJ-2026-002', 'Breakfast offer redesign', 'BR-LUM', 'G4', 140, 136, 140, 0.0, 'Green'],
      ['PRJ-2026-003', 'Spa three-night package pilot', 'BR-TDW', 'G3', 410, 297, 452, 10.2, 'Red'],
      ['PRJ-2026-004', 'Sea-view upgrade review', 'BR-TDW', 'G5', 180, 168, 180, 0.0, 'Green'],
      ['PRJ-2026-005', 'Corporate rate design', 'BR-ASR', 'G1', 90, 41, 90, 0.0, 'Green'],
      ['PRJ-2026-006', 'Apartment service blueprint', 'BR-ASR', 'G2', 260, 174, 265, 1.9, 'Green'],
      ['PRJ-2026-007', 'Gala dinner menu redesign', 'BR-MRD', 'G2', 150, 112, 150, 0.0, 'Green'],
      ['PRJ-2026-008', 'Meeting-day package', 'BR-MRD', 'G4', 120, 118, 124, 3.3, 'Amber'],
      ['PRJ-2026-009', 'Guest-journey service blueprint', 'Group', 'G1', 300, 152, 300, 0.0, 'Green'],
      ['PRJ-2026-010', 'Digital check-in service design', 'Group', 'G3', 380, 221, 392, 3.2, 'Amber'],
      ['Total', null, null, null, 2650, 1807, 2733, 3.1, null],
    ]),
    table('pd-stage-gates', 'Stage-gate summary, year to date', 'Projects, budget and YTD spend by gate.', [
      text('gate', 'Gate'), text('meaning', 'Meaning'), num('projects', 'Projects'), spend('budget', 'Budget'), spend('spend_ytd', 'Spend YTD'),
    ], [
      ['G0', 'Idea logged', 0, 0, 0],
      ['G1', 'Concept approved', 2, 390, 193],
      ['G2', 'Design approved', 3, 1030, 674],
      ['G3', 'Pilot running', 2, 790, 518],
      ['G4', 'Launch in progress', 2, 260, 254],
      ['G5', 'Live review', 1, 180, 168],
      ['Total', null, 10, 2650, 1807],
    ]),
    table('pd-pilot', 'Guest-journey pilot, digital check-in (PRJ-2026-010)', 'One property and one two-month window, so the result is indicative only.', [
      text('property', 'Property'), text('pilot_window', 'Pilot window'), num('arrivals_observed', 'Arrivals observed'), text('metric', 'Metric'), num('baseline', 'Baseline'), num('pilot', 'Pilot'), text('change', 'Change'),
    ], [
      ['Lumen Berlin Mitte', 'Sep to Oct 2026', 412, 'Arrival-to-key time, median (min)', 9.4, 5.8, '-38.3%'],
      ['Lumen Berlin Mitte', 'Sep to Oct 2026', 412, 'Front-desk queue, share over 3 min (%)', 31, 12, '-19 pts'],
    ]),
    table('pd-team', 'Team by role, cost centre CC-1700 (headcount at 31 October 2026)', 'Payroll matches the HR tab for CC-1700.', [
      text('role', 'Role'), num('headcount', 'Headcount'), spend('payroll_ytd', 'Payroll YTD'), num('share_of_payroll_pct', 'Share of payroll', '%'),
    ], [
      ['Head of Product Development', 1, 179, 12.8],
      ['Product managers', 6, 301, 21.6],
      ['Service designers', 9, 375, 26.9],
      ['Product designers', 7, 320, 22.9],
      ['Researchers', 3, 135, 9.7],
      ['Prototyping and pilot analysts', 1, 85, 6.1],
      ['Total', 27, 1395, 100.0],
    ]),
    table('pd-cost', 'Year-to-date cost of the function (EUR thousands)', 'Payroll counted once plus external spend only, so there is no double count.', [
      text('cost_line', 'Cost line'), spend('amount', 'EUR k'), text('note', 'Note'),
    ], [
      ['Payroll, CC-1700', 1395, 'Ties to HR tab (ytd_payroll_eur_k)'],
      ['of which allocated to projects', 1061, 'Internal time, included in payroll'],
      ['of which unallocated overhead', 334, 'Included in payroll'],
      ['External design agencies', 412, 'Project spend, external'],
      ['Prototyping and pilot costs', 238, 'Project spend, external'],
      ['Software and design tools', 96, 'Share of group software line'],
      ['Total cost of the function', 2141, 'Payroll plus external spend, no double count'],
    ]),
  ],
};

export const legalDepartment: CompanyDepartment = {
  id: 'legal',
  name: 'Legal',
  summary:
    'The legal register as at 31 October 2026: six legal entities, ten contracts (three commission run-rates totalling EUR 31,180k), five matters including the M&A pipeline, five trademarks, four claim reviews, four vendor contract gaps (one High) and two disputes. The Porto NDA (LG-0042) expired on 2026-09-30.',
  usedIn: [
    { label: 'Governance and policies (claims, consent, processors)', to: '/governance' },
    { label: 'Approvals (claim reviews as approval decisions)', to: '/approvals' },
    { label: 'Brand rulebook (trademarks, clause library)', to: '/rulebook' },
  ],
  tables: [
    table('lg-entities', 'Legal entities', 'One parent and five operating companies, each wholly owned.', [
      text('le_id', 'LE ID'), text('legal_name', 'Legal name'), text('country', 'Country'), text('role', 'Role'), text('ownership', 'Ownership'), text('brands', 'Brand(s)'), text('cost_centre', 'Cost centre'), text('status', 'Status'),
    ], [
      ['LE-001', 'Harbourline Hospitality Group SE', 'DE', 'Parent and holding company', 'n/a', 'All', 'CC-1000', 'Active'],
      ['LE-002', 'Harbourline Hotels GmbH', 'DE', 'Operating company', '100%', 'BR-LUM', 'CC-1110', 'Active'],
      ['LE-003', 'Harbourline Nederland BV', 'NL', 'Operating company', '100%', 'BR-LUM', 'CC-1120', 'Active'],
      ['LE-004', 'Harbourline Espana SL', 'ES', 'Operating company', '100%', 'BR-TDW', 'CC-1130', 'Active'],
      ['LE-005', 'Harbourline UK Ltd', 'UK', 'Operating company', '100%', 'BR-ASR', 'CC-1210', 'Active'],
      ['LE-006', 'Harbourline Schweiz AG', 'CH', 'Operating company', '100%', 'BR-MRD', 'CC-1220', 'Active'],
    ]),
    table('lg-contracts', 'Contract register (supplier and commission contracts)', 'Supplier contract values are held in Procurement, so there is one source for those figures; commission contracts carry the October run-rate x 12.', [
      text('contract_id', 'Contract ID'), text('type', 'Type'), text('counterparty', 'Counterparty'), text('master_id', 'Master ID'), spendText('annual_value', 'Annual value'), text('term_end', 'Term end'), text('status', 'Status'),
    ], [
      ['CT-2026-0101', 'Supply, F&B', 'Harvest Fresh Foods Ltd', 'SUP-001', 'See Procurement', '2027-06-30', 'Active'],
      ['CT-2026-0102', 'Supply, laundry, sole source', 'Coastal Linen Services', 'SUP-002', 'See Procurement', '2027-03-31', 'Active'],
      ['CT-2026-0103', 'Supply, guest amenities', 'Alpine Amenities GmbH', 'SUP-003', 'See Procurement', '2027-01-31', 'Active'],
      ['CT-2026-0104', 'Supply, housekeeping chemicals', 'Brightwater Cleaning Supplies', 'SUP-004', 'See Procurement', '2026-12-31', 'Active, renewal notice due 2026-11-30'],
      ['CT-2026-0105', 'Supply, utilities', 'Northstar Energy Supply', 'SUP-005', 'See Procurement', '2027-09-30', 'Active'],
      ['CT-2026-0106', 'Supply, inbound freight', 'Relay Freight Partners', 'SUP-006', 'See Procurement', '2027-02-28', 'Active'],
      ['CT-2026-0107', 'Software, property and booking, sole source', 'Vantage Booking Tech', 'SUP-007', 'See Procurement', '2028-03-31', 'Active'],
      ['CT-2026-0201', 'Commission, OTA', 'Stellar Booking Hub (RT-OTA1)', 'RT-OTA1', '18,374', '2027-12-31', 'Active'],
      ['CT-2026-0202', 'Commission, OTA', 'Wayfinder Travel (RT-OTA2)', 'RT-OTA2', '9,598', '2027-12-31', 'Active'],
      ['CT-2026-0203', 'Commission, GDS', 'Meridian GDS Connect (RT-GDS)', 'RT-GDS', '3,208', '2027-06-30', 'Active'],
    ]),
    table('lg-matters', 'Matter register, including M&A pipeline matters', 'LG-0042 to LG-0044 link to the Strategy M&A pipeline. The Porto NDA expired on 2026-09-30 and must be renewed before due diligence continues.', [
      text('matter_id', 'Matter ID'), text('matter', 'Matter'), text('entity', 'Entity'), text('linked_record', 'Linked record'), text('status', 'Status'), text('next_action', 'Next action'), text('due', 'Due'),
    ], [
      ['LG-0037', 'EU trademark renewal, Lumen', 'LE-002', 'TM-001', 'Active', 'Filing of renewal documents', '2027-02-28'],
      ['LG-0040', 'Data processing addendum review', 'LE-001', 'CT-2026-0107', 'Open, high priority', 'Sign addendum with Vantage Booking Tech', '2026-11-30'],
      ['LG-0042', 'Acquisition, Porto boutique group (PIPE-01)', 'LE-001', 'PIPE-01', 'NDA expired 2026-09-30; renewal open', 'Sign NDA renewal before due diligence continues', '2026-11-13'],
      ['LG-0043', 'Franchise agreement, Greece (PIPE-02)', 'LE-001', 'PIPE-02', 'Heads of terms in negotiation', 'Agree exclusivity clause', '2026-12-15'],
      ['LG-0044', 'Management contract, Zurich extension (PIPE-03)', 'LE-006', 'PIPE-03', 'Screening, no term sheet', 'Complete screening memo', '2027-01-31'],
    ]),
    table('lg-trademarks', 'Trademark register', 'Trademark numbers are placeholders, not registry references. TM-002 is in renewal, due 2026-12-15.', [
      text('tm_id', 'TM ID'), text('mark', 'Mark'), text('jurisdiction', 'Jurisdiction'), text('brand_id', 'Brand ID'), text('status', 'Status'), text('renewal_due', 'Renewal due'),
    ], [
      ['TM-001', 'Lumen', 'EU', 'BR-LUM', 'Active', '2027-02-28'],
      ['TM-002', 'Tidewater', 'ES (national)', 'BR-TDW', 'Renewal in progress', '2026-12-15'],
      ['TM-003', 'Aster', 'UK', 'BR-ASR', 'Active', '2029-08-31'],
      ['TM-004', 'Meridian', 'CH', 'BR-MRD', 'Active', '2028-05-31'],
      ['TM-005', 'Harbourline', 'EU', 'Group', 'Active', '2031-03-31'],
    ]),
    table('lg-claims', 'Claim reviews on product and marketing wording', 'Claim IDs link to Customer Engagement complaint cases. In the app these are approval decisions and policies (POL-002, POL-003, POL-004).', [
      text('claim_id', 'Claim ID'), text('product_id', 'Product ID'), text('claim_wording', 'Claim wording (summary)'), text('review_outcome', 'Review outcome'), text('reviewed', 'Reviewed'), text('action', 'Action'),
    ], [
      ['CLM-2026-001', 'PD-TDW-PKG-SPA', 'Thermal spa circuit included in package', 'Approved with changes', '2026-10-12', 'Add opening hours and the age limit'],
      ['CLM-2026-002', 'PD-LUM-ROOM-STD', 'Carbon-neutral stays', 'Rejected', '2026-09-28', 'Withdraw wording from all channels'],
      ['CLM-2026-003', 'PD-LUM-PKG-BRK', 'Organic breakfast', 'Under review', '2026-10-30', 'Supplier certificate requested from Harvest Fresh Foods Ltd'],
      ['CLM-2026-004', 'PD-MRD-FB-GALA', 'Locally sourced menu', 'Approved', '2026-10-02', 'None'],
    ]),
    table('lg-vendor-gaps', 'Vendor contract gaps (linked to Procurement and the supplier master)', 'Four gaps, one High: the booking-software contract has no signed data processing addendum (GAP-01).', [
      text('gap_id', 'Gap ID'), text('master_id', 'Master ID'), text('contract', 'Contract'), text('gap', 'Gap'), text('severity', 'Severity'), text('owner', 'Owner'), text('due', 'Due'),
    ], [
      ['GAP-01', 'SUP-007', 'CT-2026-0107', 'No signed data processing addendum for guest data', 'High', 'Legal', '2026-11-30'],
      ['GAP-02', 'SUP-002', 'CT-2026-0102', 'Sole source with no step-in clause', 'Medium', 'Legal and Procurement', '2026-12-31'],
      ['GAP-03', 'SUP-005', 'CT-2026-0105', 'No service-level schedule attached', 'Medium', 'Procurement', '2027-03-31'],
      ['GAP-04', 'SUP-004', 'CT-2026-0104', 'Renewal notice window closes 2026-11-30', 'Low', 'Procurement', '2026-11-30'],
    ]),
    table('lg-disputes', 'Disputes and settlements', 'One open for EUR 84k, one settled for EUR 14k. References are placeholders, not court references.', [
      text('dispute_id', 'Dispute ID'), text('counterparty', 'Counterparty'), text('type', 'Type'), text('linked_record', 'Linked record'), spend('amount', 'Amount'), text('status', 'Status'), text('next_step', 'Next step'),
    ], [
      ['DSP-2026-01', 'Stellar Booking Hub (RT-OTA1)', 'Commission audit adjustment, July', 'CT-2026-0201', 84, 'Open', 'Respond to audit findings by 2026-11-20'],
      ['DSP-2026-02', 'Employment matter, Lumen Amsterdam Canal', 'Settled without admission', 'LE-003', 14, 'Settled 2026-10-09', 'Close file'],
    ]),
    table('lg-team-cost', 'Legal team cost, cost centre CC-1600 (year to date)', 'External counsel sits within Finance other operating costs.', [
      text('item', 'Item'), spend('value', 'Value', 'as stated'), text('note', 'Note'),
    ], [
      ['Headcount at 31 October 2026', 14, 'HR tab'],
      ['Payroll, year-to-date (EUR k)', 723, 'Ties to HR tab'],
      ['External counsel, year-to-date (EUR k)', 212, 'Within Finance other operating costs'],
    ]),
  ],
};
