/**
 * Master Data, Identity and Data Guide tabs of the Halvern Technologies Group data set
 * (IT Services), as tables. Values and labels are the data set's own; where the
 * extractor split a JSON record across lines it was reassembled and checked against the
 * tab's printed tables.
 */

import type { CompanyDepartment } from '../types';
import { facts, num, table, text } from './table';

export const masterDataDepartment: CompanyDepartment = {
  id: 'master-data',
  name: 'Master Data',
  summary:
    'Single source of keys for every other tab: business units, brands, markets, customers and distributors, delivery centres, distribution centres, suppliers, cost centres, and monthly FX rates for January to October 2026. Amounts are in thousands EUR unless stated.',
  usedIn: [
    { label: 'Brands and business units', to: '/strategy' },
    { label: 'Markets in the scope switcher', to: '/campaigns' },
    { label: 'Customer and distributor accounts', to: '/accounts' },
    { label: 'Agencies', to: '/agencies' },
  ],
  tables: [
    facts('master-company', 'Company', [
      ['Company', 'Halvern Technologies Group GmbH (fictional)'],
      ['Label', 'Synthetic'],
      ['Reporting currency', 'EUR'],
      ['Units', 'thousands'],
      ['Business units', 4],
      ['Brands', '4 (3 B2B, 1 mixed)'],
      ['Markets', 4],
      ['Customers', 4],
      ['Distributors', 2],
      ['Delivery centres', 5],
      ['Distribution centres', 2],
      ['Suppliers', '10 (2 sole-source)'],
      ['Cost centres', 12],
      ['FX', 'GBP to EUR, 10 months'],
    ]),
    table(
      'master-business-units',
      'Business units',
      [text('buId', 'BU_ID'), text('name', 'Business unit'), text('brand', 'Brand'), text('model', 'Business model'), text('head', 'Head role')],
      [
        ['BU-01', 'Managed Services', 'Halvern Managed', 'B2B', 'VP Managed Services'],
        ['BU-02', 'Cloud and Platforms', 'Halvern Cloud', 'B2B', 'VP Cloud and Platforms'],
        ['BU-03', 'Cybersecurity', 'Halvern Secure', 'B2B', 'VP Cybersecurity'],
        ['BU-04', 'Consumer Digital', 'Tidemark Home Connect', 'Mixed', 'VP Consumer Digital'],
      ],
    ),
    table(
      'master-brands',
      'Brands',
      [text('brandId', 'brand_id'), text('brand', 'Brand'), text('buId', 'BU_ID'), text('model', 'Business model'), text('scope', 'Scope')],
      [
        ['BR-01', 'Halvern Managed', 'BU-01', 'B2B', 'Enterprise managed IT operations'],
        ['BR-02', 'Halvern Cloud', 'BU-02', 'B2B', 'Cloud migration and platform services'],
        ['BR-03', 'Halvern Secure', 'BU-03', 'B2B', 'Security operations and compliance'],
        ['BR-04', 'Tidemark Home Connect', 'BU-04', 'Mixed', 'Home connectivity and digital services for consumers and small businesses'],
      ],
      'Business model tags follow requirement SC-01: BR-01, BR-02 and BR-03 are B2B; BR-04 is mixed.',
    ),
    table(
      'master-markets',
      'Markets',
      [text('code', 'market_code'), text('market', 'Market'), text('currency', 'Currency'), text('language', 'Language'), text('languageCode', 'Language code'), text('consent', 'Consent regime')],
      [
        ['DE', 'Germany', 'EUR', 'German', 'de', 'GDPR'],
        ['FR', 'France', 'EUR', 'French', 'fr', 'GDPR'],
        ['NL', 'Netherlands', 'EUR', 'Dutch', 'nl', 'GDPR'],
        ['UK', 'United Kingdom', 'GBP', 'English', 'en', 'UK GDPR and PECR'],
      ],
    ),
    table(
      'master-customers-distributors',
      'Customers and distributors',
      [text('id', 'ID'), text('name', 'Name'), text('type', 'Type'), text('market', 'Market'), text('model', 'Business model'), text('brands', 'Brands served')],
      [
        ['RT-01', 'Nordlicht Industrie AG', 'Customer', 'DE', 'B2B', 'BR-01, BR-02, BR-03'],
        ['RT-02', 'Seine Logistique SAS', 'Customer', 'FR', 'B2B', 'BR-01, BR-02'],
        ['RT-03', 'Zeeland Health NV', 'Customer', 'NL', 'B2B', 'BR-01, BR-03'],
        ['RT-04', 'Thames Retail Group Ltd', 'Retail partner', 'UK', 'Mixed', 'BR-04'],
        ['DS-01', 'Brightpath Distribution GmbH', 'Distributor', 'DE', 'B2B', 'BR-02, BR-03'],
        ['DS-02', 'Rivage Channel SARL', 'Distributor', 'FR', 'B2B', 'BR-01, BR-03'],
      ],
    ),
    table(
      'master-centres',
      'Delivery centres and distribution centres',
      [text('id', 'ID'), text('name', 'Name'), text('market', 'Market'), text('services', 'Services')],
      [
        ['PL-01', 'Hamburg Delivery Centre', 'DE', 'BR-01, BR-03'],
        ['PL-02', 'Berlin Cloud Platform Centre', 'DE', 'BR-02'],
        ['PL-03', 'Lyon Delivery Centre', 'FR', 'BR-01, BR-02'],
        ['PL-04', 'Utrecht Delivery Centre', 'NL', 'BR-01, BR-03'],
        ['PL-05', 'Manchester Delivery Centre', 'UK', 'BR-01, BR-04'],
        ['DC-01', 'Hamburg Stock Hub', 'DE', 'Hardware and licence stock for DE and FR'],
        ['DC-02', 'Rotterdam Hardware Hub', 'NL', 'Hardware and licence stock for NL and UK'],
      ],
      'Delivery centres (PL-) replace plants. They hold service delivery and security operations. Distribution centres (DC-) hold hardware and licence stock. The Operations tab names PL-02 to PL-05 differently; this tab is the source of keys.',
    ),
    table(
      'master-suppliers',
      'Suppliers',
      [text('supId', 'SUP_ID'), text('supplier', 'Supplier'), text('category', 'Category'), text('contract', 'Contract ID'), text('soleSource', 'Sole source')],
      [
        ['SUP-01', 'Northwind Hyperscale Cloud', 'Cloud infrastructure', 'CTR-2024-011', 'Yes'],
        ['SUP-02', 'Kestrel Security Tools', 'Security software', 'CTR-2025-004', 'No'],
        ['SUP-03', 'Corvus Hardware Supply', 'Hardware', 'CTR-2024-019', 'No'],
        ['SUP-04', 'Lumen Telecom Services', 'Connectivity', 'CTR-2023-027', 'Yes'],
        ['SUP-05', 'Brightwater Staffing Partners', 'Contract staff', 'CTR-2025-010', 'No'],
        ['SUP-06', 'Oakline Facilities Management', 'Facilities', 'CTR-2024-031', 'No'],
        ['SUP-07', 'Meridian Training Academy', 'Training', 'CTR-2025-002', 'No'],
        ['SUP-08', 'Pelham Legal Services', 'Legal services', 'CTR-2025-007', 'No'],
        ['SUP-09', 'Granite Logistics Network', 'Freight', 'CTR-2024-040', 'No'],
        ['SUP-10', 'Silverline Software Licences', 'Software licences', 'CTR-2025-015', 'No'],
      ],
    ),
    table(
      'master-cost-centres',
      'Cost centres',
      [text('ccId', 'CC_ID'), text('name', 'Cost centre'), text('buId', 'BU_ID'), text('usedIn', 'Used in')],
      [
        ['CC-101', 'Managed Services Delivery', 'BU-01', 'Finance, HR, Operations'],
        ['CC-102', 'Managed Services Sales', 'BU-01', 'Sales, Finance'],
        ['CC-201', 'Cloud Platform Engineering', 'BU-02', 'Finance, HR, Operations'],
        ['CC-202', 'Cloud Solution Sales', 'BU-02', 'Sales, Finance'],
        ['CC-301', 'Security Operations', 'BU-03', 'Operations, Finance, Procurement'],
        ['CC-302', 'Security Consulting', 'BU-03', 'Sales, Finance'],
        ['CC-401', 'Consumer Digital Product', 'BU-04', 'Product Development, Finance'],
        ['CC-402', 'Consumer Customer Care', 'BU-04', 'Customer Engagement, Finance'],
        ['CC-901', 'Corporate Finance', 'Shared', 'Finance, Procurement'],
        ['CC-902', 'Human Resources', 'Shared', 'HR, Finance'],
        ['CC-903', 'Marketing', 'Shared', 'Marketing Tool Demo, Finance'],
        ['CC-904', 'Legal and Compliance', 'Shared', 'Legal, Procurement'],
      ],
    ),
    table(
      'master-fx-rates',
      'Monthly FX rates (EUR per 1 GBP)',
      [text('month', 'Month'), text('from', 'From'), text('to', 'To'), num('rate', 'Rate')],
      [
        ['2026-01', 'GBP', 'EUR', 1.142],
        ['2026-02', 'GBP', 'EUR', 1.148],
        ['2026-03', 'GBP', 'EUR', 1.151],
        ['2026-04', 'GBP', 'EUR', 1.139],
        ['2026-05', 'GBP', 'EUR', 1.146],
        ['2026-06', 'GBP', 'EUR', 1.153],
        ['2026-07', 'GBP', 'EUR', 1.149],
        ['2026-08', 'GBP', 'EUR', 1.157],
        ['2026-09', 'GBP', 'EUR', 1.162],
        ['2026-10', 'GBP', 'EUR', 1.158],
      ],
      'FX rates are synthetic. Each rate is EUR per 1 GBP, monthly average.',
    ),
  ],
};

export const identityDepartment: CompanyDepartment = {
  id: 'identity',
  name: 'Identity',
  summary:
    'Company profile, leadership, departments, data standards, and demo scope for Halvern Technologies Group GmbH. People appear by role or ID only, with no personal data.',
  usedIn: [
    { label: 'Organisation and roles', to: '/people' },
    { label: 'Access by role and scope', to: '/access' },
  ],
  tables: [
    facts('identity-profile', 'Company profile', [
      ['Name', 'Halvern Technologies Group GmbH (fictional)'],
      ['Industry', 'IT services'],
      ['Headquarters', 'Hamburg, Germany'],
      ['Markets', 'Germany (DE), France (FR), Netherlands (NL), United Kingdom (UK)'],
      ['Business units', 'Four (BU-01 to BU-04), listed in Master Data'],
      ['Fiscal year', 'Calendar year, January to December'],
      ['Employees', 'About 2,400'],
      ['Annual revenue', 'About EUR 410m'],
      ['Departments', '12 tabs'],
    ]),
    table(
      'identity-leadership',
      'Leadership',
      [text('role', 'Role'), text('responsibility', 'Responsibility')],
      [
        ['CEO', 'Sets strategy and approves investment levels and the markets the company commits to.'],
        ['CFO', 'Validates budgets, sets the budget envelope, and tests the economics of each segment.'],
        ['CMO', 'Owns the marketing plan and presents it to the executive team.'],
        ['CSO', 'Provides revenue targets and confirms sales capacity for target segments.'],
        ['CPO', 'Owns the service catalogue and roadmap, and confirms that products deliver the claimed benefits.'],
      ],
    ),
    facts('identity-standards', 'Data standards and demo scope', [
      ['IDs', 'One format across tabs: BU-, BR-, RT-, DS-, PL-, DC-, SUP-, CC-, and market codes (DE, FR, NL, UK)'],
      ['Amounts', 'Thousands EUR unless stated. Local currency is shown for list prices, with FX rates by month.'],
      ['Dates', 'ISO format (YYYY-MM-DD). Any date that has passed is labelled expired or overdue.'],
      ['Labelling', 'Every dataset is labelled Synthetic. People appear by role or ID only, with no personal data.'],
      ['As of', '2026-11-05'],
      ['Monthly tabs', 'August, September, October 2026'],
      ['Year to date', 'January to October 2026'],
      ['Scope', 'Four brands, four markets, one enterprise. No real company data, real people, or live system connections.'],
      ['IT services adaptations', 'Product Development replaces R&D; Operations / Service Delivery replaces Supply Chain. Channel partners and distributors replace retailers for enterprise sales. Tickets per 100,000 active customers replace units for complaint rates.'],
    ]),
  ],
};

export const dataGuideDepartment: CompanyDepartment = {
  id: 'data-guide',
  name: 'Data Guide',
  summary:
    'Explains every tab in the Halvern demo, how the tabs connect, the period conventions, and where open items are listed.',
  usedIn: [{ label: 'Company data', to: '/company-data' }],
  tables: [
    table(
      'guide-tab-map',
      'Tab map',
      [text('tab', 'Tab'), text('contents', 'Contents')],
      [
        ['Master Data', 'Keys for every ID (business units, brands, markets, customers, distributors, delivery and distribution centres, suppliers, cost centres, FX). Built first.'],
        ['Identity', 'Company profile, leadership roles, departments, data standards, demo scope.'],
        ['Data Guide', 'This tab.'],
        ['Strategy', 'Five initiatives with measured results, portfolio roles by brand, market share, three scenarios, and an M&A or market-entry pipeline linked to Legal.'],
        ['HR', 'Org units tied to cost centres, grades and pay bands, monthly headcount roll-forward, attrition, training, engagement, and employee records by ID only.'],
        ['Sales & Commercial', 'Price list matched to SKUs, sell-out by channel partner, brand and month, sell-in by distributor, trade promotions, channel mix.'],
        ['Finance', 'FX, P&L by brand and market, budget versus actuals, intercompany charges, and a balanced general ledger sample.'],
        ['Product Development', 'Pipeline with stage gates, service and architecture designs, specifications, tests, and certifications with evidence.'],
        ['Legal', 'Legal entities, contract register, trademarks, compliance review status, vendor contract gaps, disputes and provisions.'],
        ['Customer Engagement', 'Contacts and complaints by brand and market, tickets per 100,000 active customers, categories, cases, NPS.'],
        ['Operations / Service Delivery', 'Delivery centres and service queues, capacity utilisation, SLA attainment, inventory and days of cover, forecast accuracy, OTIF and freight, supply risks.'],
        ['Procurement', 'Vendor master, purchase orders by vendor and month reconciled to Finance cost of sales, freight shown separately, supplier scorecard.'],
        ['Marketing Tool Demo', 'Business units, brands and business model tags, products and SKUs linked to Product Development, personas, channels with PESO class, KPI dictionary.'],
      ],
      'Tabs: 13 (Master Data plus 12 departments).',
    ),
    table(
      'guide-connections',
      'How the tabs connect',
      [text('rule', 'Rule')],
      [
        ['Every ID is defined once in Master Data. Other tabs reference it and do not redefine it.'],
        ['Sales sell-out totals feed Finance gross sales. Finance cost of sales reconciles to Procurement purchase orders through a stated materials share.'],
        ['Operations freight must match Procurement freight. Legal contract values use the October run-rate so they match Sales and Procurement.'],
        ['Customer Engagement complaint rates use unit counts from Sales & Commercial. Marketing Tool Demo product links point to Product Development.'],
        ['Consent is recorded per brand and per market in the Marketing Tool Demo, following requirement SC-12.'],
      ],
    ),
    facts('guide-periods', 'Period conventions', [
      ['As of date', '2026-11-05'],
      ['Monthly tabs', 'The three most recent closed months: 2026-08, 2026-09, 2026-10'],
      ['Year to date', '2026-01 to 2026-10. The fiscal year is the calendar year.'],
      ['Currency', 'EUR, in thousands unless stated. Local currency (GBP for the UK) is shown for list prices, with monthly FX rates from Master Data.'],
      ['Dates', 'ISO format (YYYY-MM-DD). Any date that has passed is labelled expired or overdue.'],
    ]),
    table(
      'guide-open-items',
      'Open items',
      [text('item', 'Open item')],
      [
        ['CC-101 to CC-904 references in Operations and Procurement'],
        ['Consent per brand and market in Legal and Marketing Tool Demo'],
        ['Functional Requirements scenario coverage check in Marketing Tool Demo'],
      ],
    ),
  ],
};
