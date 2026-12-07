/** Master Data (Synthetic): the single source of keys for the Harbourline data set. */

import type { CompanyDepartment } from '../types';
import { num, table, text } from './table';

export const masterDataDepartment: CompanyDepartment = {
  id: 'master-data',
  name: 'Master Data',
  summary:
    'The single source of keys: 4 brands in 2 business units, 5 markets (plus 2 pipeline markets), 5 booking channels, 2 distributors, 5 demo properties out of about 40, 3 supply hubs, 7 suppliers, 14 cost centres and monthly FX rates for January to October 2026. As of 6 November 2026.',
  usedIn: [
    { label: 'Brand rulebook (brands and business models)', to: '/rulebook' },
    { label: 'Privacy and consent by market', to: '/privacy' },
    { label: 'Connectors (booking channels as retailers)', to: '/connectors' },
    { label: 'Products and SKUs (STP)', to: '/stp' },
  ],
  tables: [
    table('md-business-units', 'Business units (BU-)', 'Two business units, each led by a managing director.', [text('bu_id', 'BU ID'), text('name', 'Name'), text('leader_role', 'Leader role')], [
      ['BU-LEI', 'Leisure Hotels', 'Managing Director, Leisure'],
      ['BU-CORP', 'Corporate and Events', 'Managing Director, Corporate'],
    ]),
    table('md-brands', 'Brands (BR-), business model tags and scope', 'Two B2C brands, one mixed and one B2B. In the app the brand keys carry the BRD- prefix (BR-LUM is BRD-LUM).', [
      text('brand_id', 'Brand ID'), text('brand', 'Brand'), text('bu_id', 'BU ID'), text('business_model', 'Business model'), text('scope', 'Scope'), text('default_persona_types', 'Default persona types'),
    ], [
      ['BR-LUM', 'Lumen Hotels', 'BU-LEI', 'B2C', 'City hotels; direct and loyalty bookings', 'Shopper; Household member'],
      ['BR-TDW', 'Tidewater Resorts', 'BU-LEI', 'B2C', 'Coastal resorts; stay packages', 'Shopper; Household member'],
      ['BR-ASR', 'Aster Residences', 'BU-CORP', 'mixed', 'Serviced apartments for individuals and corporate accounts', 'Household member; Buyer'],
      ['BR-MRD', 'Meridian Meetings', 'BU-CORP', 'B2B', 'Conference venues; MICE accounts', 'Buyer; Champion; End user'],
    ]),
    table('md-markets', 'Markets, currency, language and consent regime', 'Five trading markets and two pipeline markets (PT, GR) with no sales in the demo. The Swiss consent row needs legal confirmation (open item 2).', [
      text('market_code', 'Market code'), text('country', 'Country'), text('currency', 'Currency'), text('language', 'Language'), text('consent_regime', 'Consent regime'),
    ], [
      ['DE', 'Germany', 'EUR', 'de-DE', 'GDPR; opt-in for marketing e-mail'],
      ['ES', 'Spain', 'EUR', 'es-ES', 'GDPR; opt-in for marketing e-mail'],
      ['NL', 'Netherlands', 'EUR', 'nl-NL', 'GDPR; opt-in for marketing e-mail'],
      ['UK', 'United Kingdom', 'GBP', 'en-GB', 'UK GDPR and PECR; opt-in for marketing e-mail'],
      ['CH', 'Switzerland', 'CHF', 'de-CH', 'Swiss FADP; opt-in for marketing e-mail (legal review open)'],
      ['PT', 'Portugal', 'EUR', 'pt-PT', 'GDPR; opt-in for marketing e-mail (pipeline market; no sales in demo)'],
      ['GR', 'Greece', 'EUR', 'el-GR', 'GDPR; opt-in for marketing e-mail (pipeline market; no sales in demo)'],
    ]),
    table('md-booking-channels', 'Booking channels and customers (RT-)', 'The five booking channels. In the app, the three third-party channels are the connectors module\'s retailers.', [
      text('rt_id', 'RT ID'), text('name', 'Name'), text('type', 'Type'), text('markets', 'Markets'), text('business_model', 'Business model'),
    ], [
      ['RT-DIR', 'Harbourline direct web and app', 'Direct', 'DE, ES, NL, UK, CH', 'B2C'],
      ['RT-CRP', 'Corporate direct accounts', 'Direct, account-based', 'DE, NL, UK, CH', 'B2B'],
      ['RT-OTA1', 'Stellar Booking Hub', 'Online travel agency', 'DE, ES, NL, UK', 'B2C'],
      ['RT-OTA2', 'Wayfinder Travel', 'Online travel agency', 'ES, UK', 'B2C'],
      ['RT-GDS', 'Meridian GDS Connect', 'Global distribution system', 'DE, UK, CH', 'B2B'],
    ]),
    table('md-distributors', 'Distributors and wholesale partners (DS-)', 'Two wholesale partners.', [text('ds_id', 'DS ID'), text('name', 'Name'), text('type', 'Type'), text('market', 'Market')], [
      ['DS-TOP', 'Compass Tour Operators', 'Tour operator, wholesale', 'DE'],
      ['DS-NWT', 'Northfield Wholesale Travel', 'Package wholesaler', 'UK'],
    ]),
    table('md-properties', 'Demo properties (PL-)', 'Five demo properties out of about 40 group properties.', [
      text('pl_id', 'PL ID'), text('property', 'Property'), text('brand_id', 'Brand ID'), text('market', 'Market'), text('bu_id', 'BU ID'), text('capacity', 'Capacity'), text('cost_centre', 'Cost centre'),
    ], [
      ['PL-LUM-BER', 'Lumen Berlin Mitte', 'BR-LUM', 'DE', 'BU-LEI', '210 rooms', 'CC-1110'],
      ['PL-LUM-AMS', 'Lumen Amsterdam Canal', 'BR-LUM', 'NL', 'BU-LEI', '140 rooms', 'CC-1120'],
      ['PL-TDW-MAL', 'Tidewater Malaga Bay', 'BR-TDW', 'ES', 'BU-LEI', '320 rooms', 'CC-1130'],
      ['PL-ASR-LON', 'Aster London Court', 'BR-ASR', 'UK', 'BU-CORP', '120 apartments', 'CC-1210'],
      ['PL-MRD-ZRH', 'Meridian Zurich Conference Centre', 'BR-MRD', 'CH', 'BU-CORP', '180 rooms; 14 meeting rooms', 'CC-1220'],
    ]),
    table('md-supply-hubs', 'Supply hubs (DC-)', 'Three supply hubs.', [text('dc_id', 'DC ID'), text('name', 'Name'), text('markets_served', 'Markets served'), text('type', 'Type')], [
      ['DC-BER', 'Berlin Central Supply Hub', 'DE, NL', 'Central supply hub'],
      ['DC-MAD', 'Madrid Iberian Supply Hub', 'ES', 'Central supply hub'],
      ['DC-LON', 'London Supply Store', 'UK, CH', 'Regional stock point'],
    ]),
    table('md-suppliers', 'Suppliers (SUP-), category, contract ID and sole-source flag', 'Seven suppliers, two of them sole-source (the only qualified source for that category).', [
      text('sup_id', 'SUP ID'), text('supplier', 'Supplier'), text('category', 'Category'), text('contract_id', 'Contract ID'), text('sole_source', 'Sole source'),
    ], [
      ['SUP-001', 'Harvest Fresh Foods Ltd', 'F&B food and beverage', 'CT-2026-0101', 'N'],
      ['SUP-002', 'Coastal Linen Services', 'Laundry', 'CT-2026-0102', 'Y'],
      ['SUP-003', 'Alpine Amenities GmbH', 'Guest amenities', 'CT-2026-0103', 'N'],
      ['SUP-004', 'Brightwater Cleaning Supplies', 'Housekeeping chemicals', 'CT-2026-0104', 'N'],
      ['SUP-005', 'Northstar Energy Supply', 'Utilities', 'CT-2026-0105', 'N'],
      ['SUP-006', 'Relay Freight Partners', 'Inbound freight', 'CT-2026-0106', 'N'],
      ['SUP-007', 'Vantage Booking Tech', 'Property and booking software', 'CT-2026-0107', 'Y'],
    ]),
    table('md-cost-centres', 'Cost centres (CC-)', 'Fourteen cost centres: nine corporate (bu_id Group) and five property cost centres.', [
      text('cc_id', 'CC ID'), text('name', 'Name'), text('type', 'Type'), text('bu_id', 'BU ID'),
    ], [
      ['CC-1000', 'Group Executive and Strategy', 'Corporate', 'Group'],
      ['CC-1100', 'Group Finance', 'Corporate', 'Group'],
      ['CC-1200', 'Group HR', 'Corporate', 'Group'],
      ['CC-1300', 'Group Sales and Revenue Management', 'Corporate', 'Group'],
      ['CC-1400', 'Group Marketing', 'Corporate', 'Group'],
      ['CC-1500', 'Procurement and Supply Chain', 'Corporate', 'Group'],
      ['CC-1600', 'Legal and Compliance', 'Corporate', 'Group'],
      ['CC-1700', 'Product Development (service and product design)', 'Corporate', 'Group'],
      ['CC-1800', 'Group Operations', 'Corporate', 'Group'],
      ['CC-1110', 'Lumen Berlin Mitte', 'Property', 'BU-LEI'],
      ['CC-1120', 'Lumen Amsterdam Canal', 'Property', 'BU-LEI'],
      ['CC-1130', 'Tidewater Malaga Bay', 'Property', 'BU-LEI'],
      ['CC-1210', 'Aster London Court', 'Property', 'BU-CORP'],
      ['CC-1220', 'Meridian Zurich Conference Centre', 'Property', 'BU-CORP'],
    ]),
    table('md-fx-rates', 'Monthly FX rates (EUR per one unit of local currency)', 'Synthetic rates, not market data. Reporting currency is EUR.', [
      text('fx_id', 'FX ID'), text('month', 'Month'), num('gbp_eur', 'GBP EUR', 'EUR per GBP'), num('chf_eur', 'CHF EUR', 'EUR per CHF'),
    ], [
      ['FX-202601', '2026-01', 1.171, 1.0462],
      ['FX-202602', '2026-02', 1.1694, 1.0455],
      ['FX-202603', '2026-03', 1.1678, 1.0448],
      ['FX-202604', '2026-04', 1.1664, 1.044],
      ['FX-202605', '2026-05', 1.1652, 1.0436],
      ['FX-202606', '2026-06', 1.164, 1.0428],
      ['FX-202607', '2026-07', 1.1631, 1.042],
      ['FX-202608', '2026-08', 1.165, 1.0412],
      ['FX-202609', '2026-09', 1.1602, 1.0431],
      ['FX-202610', '2026-10', 1.1588, 1.0449],
    ]),
  ],
};
