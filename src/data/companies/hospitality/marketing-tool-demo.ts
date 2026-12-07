/** Marketing Tool Demo (Synthetic): reference data written to the app's requirements (SC-01 to SC-16, FR-8.1.06, FR-8.3.01, FR-8.3.02). */

import type { CompanyDepartment } from '../types';
import { num, table, text } from './table';

export const marketingToolDemoDepartment: CompanyDepartment = {
  id: 'marketing-tool-demo',
  name: 'Marketing Tool Demo',
  summary:
    'Reference data for the marketing tool: brands with business model tags and record types, the product hierarchy, personas defined once and reused, the channel register, consent by market, the KPI dictionary (v1.0), the scorecard with confidence labels, PESO funnels and the acceptance checks. It holds no new operating data.',
  usedIn: [
    { label: 'Brand business models and products (STP)', to: '/stp' },
    { label: 'Personas', to: '/personas' },
    { label: 'Channels', to: '/channels' },
    { label: 'Scorecard', to: '/scorecard' },
    { label: 'Privacy and consent by market', to: '/privacy' },
  ],
  tables: [
    table('mt-brands', 'Brands, business model tags and record types (SC-01, SC-02)', 'Two B2C brands, one mixed and one B2B.', [
      text('brand_id', 'Brand ID'), text('brand', 'Brand'), text('business_unit', 'Business unit'), text('business_model', 'Business model'), text('record_types', 'Record types shown'),
    ], [
      ['BR-LUM', 'Lumen Hotels', 'BU-LEI', 'B2C', 'Individuals and households'],
      ['BR-TDW', 'Tidewater Resorts', 'BU-LEI', 'B2C', 'Individuals and households'],
      ['BR-ASR', 'Aster Residences', 'BU-CORP', 'mixed', 'Accounts and buying committees; individuals and households'],
      ['BR-MRD', 'Meridian Meetings', 'BU-CORP', 'B2B', 'Accounts and buying committees'],
    ]),
    table('mt-product-hierarchy', 'Product hierarchy, brand to product line to product to SKU (SC-03)', 'Nine products in four product lines, linked to nine SKUs. In the app a product line belongs to one brand, so "Rooms and apartments" and "Packages and add-ons" appear once per brand.', [
      text('brand_id', 'Brand ID'), text('product_line', 'Product line'), text('product_id', 'Product ID'), text('sku_id', 'SKU ID'),
    ], [
      ['BR-LUM', 'Rooms and apartments', 'PD-LUM-ROOM-STD', 'SKU-LUM-STD'],
      ['BR-LUM', 'Rooms and apartments', 'PD-LUM-ROOM-BIZ', 'SKU-LUM-BIZ'],
      ['BR-LUM', 'Packages and add-ons', 'PD-LUM-PKG-BRK', 'SKU-LUM-BRK'],
      ['BR-TDW', 'Rooms and apartments', 'PD-TDW-ROOM-SEA', 'SKU-TDW-SEA'],
      ['BR-TDW', 'Packages and add-ons', 'PD-TDW-PKG-SPA', 'SKU-TDW-SPA'],
      ['BR-ASR', 'Rooms and apartments', 'PD-ASR-APT-1BR', 'SKU-ASR-1BR'],
      ['BR-ASR', 'Corporate rates', 'PD-ASR-CORP-RATE', 'SKU-ASR-CORP'],
      ['BR-MRD', 'Meetings and events', 'PD-MRD-MEET-DAY', 'SKU-MRD-DAY'],
      ['BR-MRD', 'Meetings and events', 'PD-MRD-FB-GALA', 'SKU-MRD-GALA'],
    ]),
    table('mt-personas', 'Personas, defined once and used by many brands (SC-06)', 'In the app PS-B2C-01 is PER-001, PS-B2C-02 PER-002, PS-B2B-01 PER-003, PS-B2B-02 PER-004 and PS-B2B-03 PER-005.', [
      text('persona_id', 'Persona ID'), text('persona', 'Persona'), text('business_model', 'Business model'), text('role_type', 'Role type'), text('brands', 'Brands'),
    ], [
      ['PS-B2C-01', 'Leisure shopper', 'B2C', 'Shopper', 'BR-LUM, BR-TDW'],
      ['PS-B2C-02', 'Household member', 'B2C', 'Household member', 'BR-LUM, BR-TDW, BR-ASR'],
      ['PS-B2B-01', 'Corporate travel buyer', 'B2B', 'Buyer', 'BR-ASR, BR-MRD'],
      ['PS-B2B-02', 'Event champion', 'B2B', 'Champion', 'BR-MRD'],
      ['PS-B2B-03', 'Conference delegate', 'B2B', 'End user', 'BR-MRD'],
    ]),
    table('mt-channels', 'Channel register with business model applicability (SC-09)', 'Three B2C-only and two B2B-only channels; the B2B-only GDS is hidden from both B2C brands.', [
      text('channel_id', 'Channel ID'), text('channel', 'Channel'), text('type', 'Type'), text('business_model', 'Business model'), text('visible_to_brands', 'Visible to brands'),
    ], [
      ['RT-DIR', 'Harbourline direct web and app', 'Direct', 'B2C', 'BR-LUM, BR-TDW, BR-ASR'],
      ['RT-OTA1', 'Stellar Booking Hub', 'Online travel agency', 'B2C', 'BR-LUM, BR-TDW, BR-ASR'],
      ['RT-OTA2', 'Wayfinder Travel', 'Online travel agency', 'B2C', 'BR-LUM, BR-TDW, BR-ASR'],
      ['RT-CRP', 'Corporate direct accounts', 'Direct, account-based', 'B2B', 'BR-ASR, BR-MRD'],
      ['RT-GDS', 'Meridian GDS Connect', 'Global distribution system', 'B2B', 'BR-MRD'],
    ]),
    table('mt-consent', 'Consent by market (SC-11, SC-12)', 'Switzerland is open pending legal review.', [
      text('market', 'Market'), text('country', 'Country'), text('consent_regime', 'Consent regime'), text('marketing_email_rule', 'Marketing e-mail rule'), text('status', 'Status'),
    ], [
      ['DE', 'Germany', 'GDPR', 'Opt-in', 'Active'],
      ['ES', 'Spain', 'GDPR', 'Opt-in', 'Active'],
      ['NL', 'Netherlands', 'GDPR', 'Opt-in', 'Active'],
      ['UK', 'United Kingdom', 'UK GDPR and PECR', 'Opt-in', 'Active'],
      ['CH', 'Switzerland', 'Swiss FADP', 'Opt-in', 'Legal review open'],
    ]),
    table('mt-kpi-dictionary', 'KPI dictionary, version 1.0 (FR-8.3.01)', 'KPI-05 to KPI-08 are defined but no demo data is loaded for them. In the app KPI-01 is KPI-001 and KPI-02 is KPI-002.', [
      text('kpi_id', 'KPI ID'), text('name', 'Name'), text('business_model', 'Business model'), text('unit', 'Unit'), text('formula', 'Formula'), text('owner_role', 'Owner (role)'), text('refresh', 'Refresh'), text('demo_data', 'Demo data'),
    ], [
      ['KPI-01', 'Direct share of stays', 'B2C and mixed', 'individual', 'RT-DIR stays / total stays', 'Revenue management lead', 'Monthly', 'Yes'],
      ['KPI-02', 'Complaints per 100,000 stays', 'B2C, mixed, and B2B', 'individual', 'complaints / stays x 100,000', 'Customer engagement lead', 'Monthly', 'Yes'],
      ['KPI-03', 'Net Promoter Score', 'B2C, mixed, and B2B', 'individual', '% promoters minus % detractors', 'Customer engagement lead', 'Monthly', 'Yes'],
      ['KPI-04', 'Net revenue per stay', 'B2C', 'individual', 'net sales / stays, EUR', 'Finance lead', 'Monthly', 'Yes'],
      ['KPI-05', 'Pipeline generated', 'B2B', 'account', 'opportunity value from target accounts, EUR', 'Sales lead', 'Weekly', 'No'],
      ['KPI-06', 'Win rate', 'B2B', 'account', 'won accounts / closed accounts', 'Sales lead', 'Weekly', 'No'],
      ['KPI-07', 'Repeat purchase rate', 'B2C', 'household', 'households with 2 or more stays in 12 months / households with 1 or more stay', 'CRM lead', 'Monthly', 'No'],
      ['KPI-08', 'Share of voice', 'B2C, mixed, and B2B', 'brand', 'brand mentions / all category mentions', 'Brand lead', 'Monthly', 'No'],
    ]),
    table('mt-scorecard', 'Scorecard by brand and group, year to date, KPI v1.0 (FR-8.3.02, FR-8.1.06)', 'Seventeen rows, each with a unit and a confidence label. A cell with no target shows Neutral. The group direct share (34.6) is on a different basis from the brand target (open item 14).', [
      text('scope', 'Scope'), text('kpi', 'KPI'), num('value', 'Value'), text('value_unit', 'Value unit'), text('unit', 'Unit'), text('target', 'Target'), text('status', 'Status'), text('confidence_label', 'Confidence label'),
    ], [
      ['BR-LUM', 'KPI-01 Direct share of stays', 42.5, '%', 'individual', '38.0', 'Green', 'judgement'],
      ['BR-LUM', 'KPI-02 Complaints per 100,000 stays', 120.8, '', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-LUM', 'KPI-03 Net Promoter Score', 42.0, '', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-LUM', 'KPI-04 Net revenue per stay', 112.7, 'EUR', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-TDW', 'KPI-01 Direct share of stays', 40.0, '%', 'individual', '38.0', 'Green', 'judgement'],
      ['BR-TDW', 'KPI-02 Complaints per 100,000 stays', 183.0, '', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-TDW', 'KPI-03 Net Promoter Score', 36.0, '', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-TDW', 'KPI-04 Net revenue per stay', 199.2, 'EUR', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-ASR', 'KPI-01 Direct share of stays', 26.0, '%', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-ASR', 'KPI-02 Complaints per 100,000 stays', 84.8, '', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-ASR', 'KPI-03 Net Promoter Score', 48.0, '', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-MRD', 'KPI-02 Complaints per 100,000 stays', 180.4, '', 'individual', 'none', 'Neutral', 'judgement'],
      ['BR-MRD', 'KPI-03 Net Promoter Score', 32.0, '', 'individual', 'none', 'Neutral', 'judgement'],
      ['Group', 'KPI-01 Direct share of stays', 34.6, '%', 'individual', 'none (S1 target applies to BR-LUM and BR-TDW)', 'Neutral', 'judgement'],
      ['Group', 'KPI-02 Complaints per 100,000 stays', 134.0, '', 'individual', '120.0', 'Red', 'judgement'],
      ['Group', 'KPI-03 Net Promoter Score', 40.1, '', 'individual', 'none', 'Neutral', 'judgement'],
      ['Group', 'KPI-04 Net revenue per stay', 153.9, 'EUR', 'individual', 'none', 'Neutral', 'judgement'],
    ]),
    table('mt-funnel-lum', 'Funnel by PESO for BR-LUM, B2C (Part 3 of the requirements document)', 'Describes the demo brand only.', [
      text('stage', 'Stage'), text('paid', 'Paid'), text('earned', 'Earned'), text('shared', 'Shared'), text('owned', 'Owned'),
    ], [
      ['Awareness', 'Search and social reach in DE and NL', 'Travel press features', 'Guest photo sharing', 'City guides on the brand site'],
      ['Consideration', 'Retargeting with room photos', 'Independent reviews', 'Guest reviews and questions', 'Room comparison pages'],
      ['Conversion', 'Search capture for city stays', 'Partner recommendations', 'Review scores on booking pages', 'Direct booking page and loyalty sign-up'],
      ['Loyalty and advocacy', 'Renewal offers to loyalty members', 'Guest stories in press', 'Loyalty community', 'Loyalty e-mail and app rewards'],
    ]),
    table('mt-funnel-mrd', 'Funnel by PESO for BR-MRD, B2B (Part 3 of the requirements document)', 'Describes the demo brand only.', [
      text('stage', 'Stage'), text('paid', 'Paid'), text('earned', 'Earned'), text('shared', 'Shared'), text('owned', 'Owned'),
    ], [
      ['Awareness', 'LinkedIn account campaigns', 'Meetings-industry press', 'Planner community posts', 'Venue capability content'],
      ['Consideration', 'Retargeting to buying committee with case studies', 'Venue reviews by planners', 'Planner peer forums', 'Site visit and virtual tour request'],
      ['Conversion', 'Search for conference venues in Zurich', 'Agency referrals', 'Client references shared with buyers', 'Quote request form'],
      ['Loyalty and advocacy', 'Rebooking campaigns for repeat clients', 'Client event coverage', 'Client forum', 'Quarterly client newsletter'],
    ]),
    table('mt-peso-classes', 'PESO classes (Part 2 of the requirements document)', 'Definitions, examples and limitations.', [
      text('peso_class', 'PESO class'), text('definition', 'Definition'), text('example', 'Example in this demo'), text('limitation', 'Limitation'),
    ], [
      ['Paid', 'Brand pays for placement and controls the message', 'Search ads, LinkedIn campaigns, retail media', 'Trust is lower'],
      ['Earned', 'Third parties talk about the brand without direct payment', 'Press features, reviews, awards', 'Brand cannot control message or timing'],
      ['Shared', "Audiences spread and interact with the brand's content", 'Guest photos, creator posts, community forums', 'Hard to predict; needs community management'],
      ['Owned', 'Channels the brand controls completely', 'Website, app, e-mail, newsletters', 'Reaches only people who already come to it'],
    ]),
    table('mt-acceptance', 'Acceptance checks against the requirements', 'Confidence labels allow only tested, modelled and judgement; agreeing a source-type label is an open item.', [
      text('requirement', 'Requirement'), text('check', 'Check'), text('result', 'Result'),
    ], [
      ['SC-01', 'Each brand carries a business model tag', 'Pass (4 of 4)'],
      ['SC-03', 'Each product links to a brand and a SKU', 'Pass (9 of 9)'],
      ['SC-06', 'Personas are defined once and used by more than one brand', 'Pass (PS-B2C-02 used by 3 brands)'],
      ['SC-07', 'Every scorecard row carries a unit', 'Pass (17 of 17)'],
      ['SC-09', 'B2B-only channel hidden for B2C-only brands', 'Pass (RT-GDS hidden for BR-LUM and BR-TDW)'],
      ['SC-10', 'KPI shown only for matching business models', 'Pass (3 brand and KPI cells not applicable, not shown)'],
      ['SC-12', 'Consent status is shown per market', 'Open (CH legal review)'],
      ['SC-13', 'Brand comparison uses one KPI version', 'Pass (all v1.0)'],
      ['SC-16', 'Scoped roles', 'Not tested (no user data in this tab)'],
      ['FR-8.1.06', 'Every scorecard number has a confidence label', 'Pass, with an open item on label set'],
      ['FR-8.3.01', 'Every scorecard KPI is in the dictionary', 'Pass (8 of 8)'],
      ['FR-8.3.02', 'A cell with no target shows neutral status', 'Pass'],
    ]),
  ],
};
