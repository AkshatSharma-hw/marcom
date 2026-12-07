/**
 * Master Data tab of the Meridian Consumer Group data set (CPG.pdf), as tables.
 *
 * Generated from the extracted text and checked against the totals the tab's own key
 * figures state. Values and labels are the data set's own. Where the extractor scrambled
 * a record, it was reassembled by hand:
 *  - BU-BPC brand list reassembled (GP-001, SH-001) from split lines.
 *  - DC names and market codes reassembled by order (ids, names and codes were printed in separate runs).
 */

import type { CompanyDepartment } from '../types';

export const masterDataDepartment: CompanyDepartment = {
  id: 'master-data',
  name: 'Master Data',
  summary: 'The single source of master keys for the whole demo: business units and brands, markets, retailers and distributors, plants and distribution centres, suppliers, cost centres and monthly FX rates. Every other tab draws its keys from here.',
  usedIn: [
    { label: 'Brands and business units', to: '/strategy' },
    { label: 'Markets in the scope switcher', to: '/campaigns' },
    { label: 'Retailer and distributor accounts', to: '/accounts' },
  ],
  tables: [
    {
      id: 'master-period',
      title: 'Period and reporting conventions',
      description: 'The as-of date is 31 October 2026, the latest closed month.',
      columns: [
        { key: 'item', label: 'Item' },
        { key: 'value', label: 'Value' },
      ],
      rows: [
        { item: 'As-of date', value: '2026-10-31' },
        { item: 'Current period', value: '2026-10' },
        { item: 'Monthly window', value: '2026-08, 2026-09, 2026-10' },
        { item: 'Year to date', value: '2026-01 to 2026-10' },
        { item: 'Reporting currency', value: 'EUR' },
      ],
    },
    {
      id: 'master-business-units',
      title: 'Business units',
      columns: [
        { key: 'buId', label: 'BU ID' },
        { key: 'name', label: 'Name' },
        { key: 'brands', label: 'Brands' },
      ],
      rows: [
        { buId: 'BU-HC', name: 'Home Care', brands: 'SD-001, BW-001' },
        { buId: 'BU-BPC', name: 'Beauty & Personal Care', brands: 'GP-001, SH-001' },
        { buId: 'BU-FR', name: 'Foods & Refreshment', brands: 'HT-001' },
      ],
    },
    {
      id: 'master-brands',
      title: 'Brands',
      description: 'Sparkle Dish is tagged mixed; Brightwash and Silk Hair are B2C.',
      columns: [
        { key: 'brandId', label: 'Brand ID' },
        { key: 'brandName', label: 'Brand' },
        { key: 'buId', label: 'BU ID' },
        { key: 'category', label: 'Category' },
        { key: 'tier', label: 'Tier' },
        { key: 'scope', label: 'Scope' },
        { key: 'businessModel', label: 'Business model' },
        { key: 'markets', label: 'Markets' },
      ],
      rows: [
        { brandId: 'SD-001', brandName: 'Sparkle Dish', buId: 'BU-HC', category: 'Dishwash', tier: 'Mass', scope: 'Global', businessModel: 'mixed', markets: 'IN, GB' },
        { brandId: 'GP-001', brandName: 'Glow Pure', buId: 'BU-BPC', category: 'Premium Skin Care', tier: 'Premium', scope: 'Regional', businessModel: 'B2C', markets: 'IN, BR' },
        { brandId: 'HT-001', brandName: 'Hearth Tea', buId: 'BU-FR', category: 'Hot Tea', tier: 'Mid', scope: 'Regional', businessModel: 'B2C', markets: 'US' },
        { brandId: 'BW-001', brandName: 'Brightwash', buId: 'BU-HC', category: 'Laundry', tier: 'Mass', scope: 'Regional', businessModel: 'B2C', markets: 'IN, GB' },
        { brandId: 'SH-001', brandName: 'Silk Hair', buId: 'BU-BPC', category: 'Hair Care', tier: 'Mid', scope: 'Global', businessModel: 'B2C', markets: 'IN, BR, US' },
      ],
    },
    {
      id: 'master-markets',
      title: 'Markets',
      columns: [
        { key: 'marketCode', label: 'Market' },
        { key: 'marketName', label: 'Name' },
        { key: 'region', label: 'Region' },
        { key: 'currency', label: 'Currency' },
        { key: 'language', label: 'Language' },
      ],
      rows: [
        { marketCode: 'IN', marketName: 'India', region: 'South Asia', currency: 'INR', language: 'en-IN' },
        { marketCode: 'GB', marketName: 'United Kingdom', region: 'Europe', currency: 'GBP', language: 'en-GB' },
        { marketCode: 'US', marketName: 'United States', region: 'North America', currency: 'USD', language: 'en-US' },
        { marketCode: 'BR', marketName: 'Brazil', region: 'Latin America', currency: 'BRL', language: 'pt-BR' },
      ],
    },
    {
      id: 'master-fx-rates',
      title: 'Monthly FX rates',
      description: 'Illustrative rates for August to October 2026; no live rate source is connected.',
      columns: [
        { key: 'period', label: 'Period' },
        { key: 'currency', label: 'Currency' },
        { key: 'rate', label: 'Rate', numeric: true, unit: 'local currency per 1 EUR' },
      ],
      rows: [
        { period: '2026-08', currency: 'INR', rate: 94.1 },
        { period: '2026-08', currency: 'GBP', rate: 0.847 },
        { period: '2026-08', currency: 'USD', rate: 1.069 },
        { period: '2026-08', currency: 'BRL', rate: 5.72 },
        { period: '2026-09', currency: 'INR', rate: 94.6 },
        { period: '2026-09', currency: 'GBP', rate: 0.851 },
        { period: '2026-09', currency: 'USD', rate: 1.063 },
        { period: '2026-09', currency: 'BRL', rate: 5.765 },
        { period: '2026-10', currency: 'INR', rate: 95.2 },
        { period: '2026-10', currency: 'GBP', rate: 0.8545 },
        { period: '2026-10', currency: 'USD', rate: 1.071 },
        { period: '2026-10', currency: 'BRL', rate: 5.81 },
      ],
    },
    {
      id: 'master-retailers',
      title: 'Retailers',
      columns: [
        { key: 'retailerId', label: 'Retailer ID' },
        { key: 'retailerName', label: 'Retailer' },
        { key: 'channel', label: 'Channel' },
        { key: 'marketCode', label: 'Market' },
        { key: 'brandsListed', label: 'Brands listed' },
      ],
      rows: [
        { retailerId: 'RT-IN-001', retailerName: 'Bazaar Square', channel: 'Modern Trade', marketCode: 'IN', brandsListed: 'SD-001, GP-001, BW-001, SH-001' },
        { retailerId: 'RT-GB-001', retailerName: 'Daily Fresh Grocers', channel: 'Modern Trade', marketCode: 'GB', brandsListed: 'SD-001, BW-001' },
        { retailerId: 'RT-GB-002', retailerName: 'ValuePoint Discount', channel: 'Discount', marketCode: 'GB', brandsListed: 'SD-001, BW-001' },
        { retailerId: 'RT-US-001', retailerName: 'Costwise Club', channel: 'Club', marketCode: 'US', brandsListed: 'HT-001, SH-001' },
        { retailerId: 'RT-BR-001', retailerName: 'Mercado Ipê', channel: 'Modern Trade', marketCode: 'BR', brandsListed: 'GP-001, SH-001' },
      ],
    },
    {
      id: 'master-distributors',
      title: 'Distributors',
      columns: [
        { key: 'distributorId', label: 'Distributor ID' },
        { key: 'distributorName', label: 'Distributor' },
        { key: 'marketCode', label: 'Market' },
        { key: 'coveredOutlets', label: 'Covered outlets', numeric: true },
        { key: 'brandsListed', label: 'Brands listed' },
      ],
      rows: [
        { distributorId: 'DS-IN-001', distributorName: 'Shree Ganesh Distributors', marketCode: 'IN', coveredOutlets: 4200, brandsListed: 'SD-001, BW-001' },
        { distributorId: 'DS-BR-001', distributorName: 'Distribuidora Serra Azul', marketCode: 'BR', coveredOutlets: 2600, brandsListed: 'GP-001, SH-001' },
      ],
    },
    {
      id: 'master-plants',
      title: 'Plants',
      columns: [
        { key: 'plantId', label: 'Plant ID' },
        { key: 'plantName', label: 'Plant' },
        { key: 'marketCode', label: 'Market' },
        { key: 'buId', label: 'BU ID' },
        { key: 'costCenter', label: 'Cost centre' },
        { key: 'capacityUnitsPerMonth', label: 'Capacity', numeric: true, unit: 'units per month' },
      ],
      rows: [
        { plantId: 'PL-GB-001', plantName: 'UK Home Care Plant', marketCode: 'GB', buId: 'BU-HC', costCenter: 'CC-GB-MFG-02', capacityUnitsPerMonth: 340000 },
        { plantId: 'PL-IN-001', plantName: 'India Beauty Plant', marketCode: 'IN', buId: 'BU-BPC', costCenter: 'CC-IN-MFG-01', capacityUnitsPerMonth: 420000 },
        { plantId: 'PL-US-001', plantName: 'US Foods Plant', marketCode: 'US', buId: 'BU-FR', costCenter: 'CC-US-MFG-01', capacityUnitsPerMonth: 330000 },
      ],
    },
    {
      id: 'master-distribution-centres',
      title: 'Distribution centres',
      columns: [
        { key: 'dcId', label: 'DC ID' },
        { key: 'dcName', label: 'Distribution centre' },
        { key: 'marketCode', label: 'Market' },
      ],
      rows: [
        { dcId: 'DC-IN-001', dcName: 'India Central DC', marketCode: 'IN' },
        { dcId: 'DC-GB-001', dcName: 'UK North DC', marketCode: 'GB' },
        { dcId: 'DC-US-001', dcName: 'US East DC', marketCode: 'US' },
        { dcId: 'DC-BR-001', dcName: 'Brazil South DC', marketCode: 'BR' },
      ],
    },
    {
      id: 'master-suppliers',
      title: 'Suppliers',
      columns: [
        { key: 'vendorId', label: 'Vendor ID' },
        { key: 'vendorName', label: 'Vendor' },
        { key: 'category', label: 'Category' },
        { key: 'country', label: 'Country' },
        { key: 'contractId', label: 'Contract ID' },
      ],
      rows: [
        { vendorId: 'SUP-0187', vendorName: 'Surfactant Supplier A', category: 'Raw materials', country: 'GB', contractId: 'CT-2026-0103' },
        { vendorId: 'SUP-0412', vendorName: 'Antioxidant Supplier B', category: 'Raw materials', country: 'IN', contractId: 'CT-2026-0104' },
        { vendorId: 'SUP-0309', vendorName: 'Sweetener Supplier C', category: 'Raw materials', country: 'US', contractId: null },
        { vendorId: 'SUP-0520', vendorName: 'Pouch Converter D', category: 'Packaging', country: 'GB', contractId: null },
        { vendorId: 'SUP-0611', vendorName: 'Carton Supplier E', category: 'Packaging', country: 'US', contractId: null },
        { vendorId: 'SUP-0730', vendorName: 'Carrier F', category: 'Logistics services', country: 'BR', contractId: null },
        { vendorId: 'SUP-0850', vendorName: 'Hair Actives Supplier G', category: 'Raw materials', country: 'IN', contractId: 'CT-2026-0108' },
        { vendorId: 'SUP-0960', vendorName: 'Bottle and Closure Supplier H', category: 'Packaging', country: 'IN', contractId: 'CT-2026-0109' },
        { vendorId: 'SUP-0970', vendorName: 'Jar and Tube Supplier I', category: 'Packaging', country: 'BR', contractId: null },
        { vendorId: 'SUP-0740', vendorName: 'Carrier GB', category: 'Logistics services', country: 'GB', contractId: null },
        { vendorId: 'SUP-0750', vendorName: 'Carrier IN', category: 'Logistics services', country: 'IN', contractId: null },
        { vendorId: 'SUP-0760', vendorName: 'Carrier US', category: 'Logistics services', country: 'US', contractId: null },
      ],
    },
    {
      id: 'master-cost-centres',
      title: 'Cost centres',
      columns: [
        { key: 'costCenter', label: 'Cost centre' },
        { key: 'name', label: 'Name' },
        { key: 'marketCode', label: 'Market' },
        { key: 'orgUnitId', label: 'Org unit ID' },
      ],
      rows: [
        { costCenter: 'CC-IN-SALES-01', name: 'India Home Care Commercial', marketCode: 'IN', orgUnitId: 'OU-IN-001' },
        { costCenter: 'CC-IN-MFG-01', name: 'India Beauty Plant', marketCode: 'IN', orgUnitId: 'OU-IN-001' },
        { costCenter: 'CC-IN-MKT-01', name: 'India Marketing', marketCode: 'IN', orgUnitId: 'OU-IN-001' },
        { costCenter: 'CC-GB-MFG-02', name: 'UK Beauty & Personal Care Manufacturing', marketCode: 'GB', orgUnitId: 'OU-GB-001' },
        { costCenter: 'CC-GB-SALES-01', name: 'UK Sales', marketCode: 'GB', orgUnitId: 'OU-GB-001' },
        { costCenter: 'CC-GB-MKT-01', name: 'UK Marketing', marketCode: 'GB', orgUnitId: 'OU-GB-001' },
        { costCenter: 'CC-US-SALES-01', name: 'US Foods & Refreshment Sales', marketCode: 'US', orgUnitId: 'OU-US-001' },
        { costCenter: 'CC-US-MFG-01', name: 'US Foods Plant', marketCode: 'US', orgUnitId: 'OU-US-001' },
        { costCenter: 'CC-US-MKT-01', name: 'US Marketing', marketCode: 'US', orgUnitId: 'OU-US-001' },
        { costCenter: 'CC-BR-CORP-01', name: 'Brazil Corporate Functions', marketCode: 'BR', orgUnitId: 'OU-BR-001' },
        { costCenter: 'CC-BR-SALES-01', name: 'Brazil Sales', marketCode: 'BR', orgUnitId: 'OU-BR-001' },
        { costCenter: 'CC-HQ-MKT-01', name: 'Enterprise Marketing', marketCode: null, orgUnitId: null },
        { costCenter: 'CC-HQ-RD-01', name: 'Enterprise R&D', marketCode: null, orgUnitId: null },
        { costCenter: 'CC-HQ-LEG-01', name: 'Enterprise Legal', marketCode: null, orgUnitId: null },
        { costCenter: 'CC-HQ-PRC-01', name: 'Procurement', marketCode: null, orgUnitId: null },
      ],
    },
  ],
};
