/**
 * Legal tab of the Meridian Consumer Group data set (CPG.pdf), as tables.
 *
 * Generated from the extracted text and checked against the totals the tab's own key
 * figures state. Values and labels are the data set's own. Where the extractor scrambled
 * a record, it was reassembled by hand:
 *  - LT-2026-006 provision, stage and counsel flag reassembled across the page break.
 *  - TM-SH-US-001 status and renewal date reassembled from a split line.
 *  - CL-2026-014 brand id and review date reassembled from a split line.
 */

import type { CompanyDepartment } from '../types';

export const legalDepartment: CompanyDepartment = {
  id: 'legal',
  name: 'Legal',
  summary: 'Legal entities, the contract register, vendor contract gaps, trademark records, legal review of the product claims, and disputes with provisions, as of 31 October 2026. Synthetic planning data, not legal advice. EUR thousands unless stated.',
  usedIn: [
    { label: 'Rulebook: claims, trademarks and consent', to: '/rulebook' },
    { label: 'Governance', to: '/governance' },
    { label: 'The labelling complaint in the crisis room', to: '/communications' },
  ],
  tables: [
    {
      id: 'legal-entities',
      title: 'Legal entities',
      columns: [
        { key: 'legalEntityId', label: 'Entity ID' },
        { key: 'entityName', label: 'Entity' },
        { key: 'marketCode', label: 'Market' },
        { key: 'costCenter', label: 'Cost centre' },
        { key: 'status', label: 'Status' },
      ],
      rows: [
        { legalEntityId: 'LE-GB-001', entityName: 'Meridian Consumer Group UK Ltd', marketCode: 'GB', costCenter: 'CC-GB-MFG-02', status: 'Active' },
        { legalEntityId: 'LE-IN-001', entityName: 'Meridian Home and Personal Care India Pvt Ltd', marketCode: 'IN', costCenter: 'CC-IN-SALES-01', status: 'Active' },
        { legalEntityId: 'LE-US-001', entityName: 'Meridian Foods US Inc', marketCode: 'US', costCenter: 'CC-US-SALES-01', status: 'Active' },
        { legalEntityId: 'LE-BR-001', entityName: 'Meridian Brasil Ltda', marketCode: 'BR', costCenter: 'CC-BR-CORP-01', status: 'Active' },
      ],
    },
    {
      id: 'legal-contract-register',
      title: 'Contract register',
      description: 'Annual values are October 2026 run-rates (sell-in or procurement spend x 12), a planning estimate.',
      columns: [
        { key: 'contractId', label: 'Contract ID' },
        { key: 'counterpartyType', label: 'Counterparty type' },
        { key: 'counterpartyId', label: 'Counterparty ID' },
        { key: 'contractType', label: 'Contract type' },
        { key: 'marketCode', label: 'Market' },
        { key: 'annualValueEurK', label: 'Annual value', numeric: true, unit: 'EUR thousands' },
        { key: 'expiryDate', label: 'Expiry' },
        { key: 'status', label: 'Status' },
        { key: 'riskRating', label: 'Risk' },
      ],
      rows: [
        { contractId: 'CT-2026-0101', counterpartyType: 'Retailer', counterpartyId: 'RT-GB-001', contractType: 'Customer supply and promotion terms', marketCode: 'GB', annualValueEurK: 12400, expiryDate: '2027-03-31', status: 'Active', riskRating: 'Medium' },
        { contractId: 'CT-2026-0102', counterpartyType: 'Retailer', counterpartyId: 'RT-IN-001', contractType: 'Customer supply and promotion terms', marketCode: 'IN', annualValueEurK: 11500, expiryDate: '2026-12-31', status: 'Renewal in progress', riskRating: 'Medium' },
        { contractId: 'CT-2026-0103', counterpartyType: 'Supplier', counterpartyId: 'SUP-0187', contractType: 'Raw material supply', marketCode: 'GB', annualValueEurK: 33100, expiryDate: '2027-06-30', status: 'Active', riskRating: 'Low' },
        { contractId: 'CT-2026-0104', counterpartyType: 'Supplier', counterpartyId: 'SUP-0412', contractType: 'Raw material supply (sole source, Glow Pure antioxidant)', marketCode: 'IN', annualValueEurK: 5400, expiryDate: '2026-05-31', status: 'Expired 2026-05-31; renewal not signed', riskRating: 'High' },
        { contractId: 'CT-2026-0105', counterpartyType: 'Distributor', counterpartyId: 'DS-IN-001', contractType: 'Distribution agreement', marketCode: 'IN', annualValueEurK: 2400, expiryDate: '2026-03-31', status: 'Expired 2026-03-31; operating without signed contract', riskRating: 'High' },
        { contractId: 'CT-2026-0106', counterpartyType: 'Distributor', counterpartyId: 'DS-BR-001', contractType: 'Distribution agreement', marketCode: 'BR', annualValueEurK: 3500, expiryDate: '2027-01-31', status: 'Active', riskRating: 'Low' },
        { contractId: 'CT-2026-0107', counterpartyType: 'Acquisition target', counterpartyId: 'OP-2026-001', contractType: 'Share purchase agreement (draft)', marketCode: 'BR', annualValueEurK: null, expiryDate: null, status: 'Due diligence, open issues', riskRating: 'High' },
        { contractId: 'CT-2026-0108', counterpartyType: 'Supplier', counterpartyId: 'SUP-0850', contractType: 'Raw material supply (hair actives)', marketCode: 'IN', annualValueEurK: 6100, expiryDate: '2028-03-31', status: 'Active, signed 2026-10-15', riskRating: 'Medium' },
        { contractId: 'CT-2026-0109', counterpartyType: 'Supplier', counterpartyId: 'SUP-0960', contractType: 'Packaging supply (bottles and closures)', marketCode: 'IN', annualValueEurK: 9600, expiryDate: '2028-06-30', status: 'Active, signed 2026-10-15', riskRating: 'Low' },
        { contractId: 'CT-2026-0110', counterpartyType: 'Retailer', counterpartyId: 'RT-US-001', contractType: 'Club supply and promotion terms', marketCode: 'US', annualValueEurK: 27200, expiryDate: '2027-08-31', status: 'Active', riskRating: 'Medium' },
        { contractId: 'CT-2026-0111', counterpartyType: 'Retailer', counterpartyId: 'RT-BR-001', contractType: 'Customer supply and promotion terms', marketCode: 'BR', annualValueEurK: 3600, expiryDate: '2027-05-31', status: 'Active', riskRating: 'Low' },
        { contractId: 'CT-2026-0112', counterpartyType: 'Retailer', counterpartyId: 'RT-GB-002', contractType: 'Customer supply and promotion terms', marketCode: 'GB', annualValueEurK: 9100, expiryDate: '2027-10-31', status: 'Active', riskRating: 'Low' },
      ],
    },
    {
      id: 'legal-vendor-contract-gaps',
      title: 'Vendor contract gaps',
      columns: [
        { key: 'vendorId', label: 'Vendor ID' },
        { key: 'category', label: 'Category' },
        { key: 'marketCode', label: 'Market' },
        { key: 'annualSpendRunRateEurK', label: 'Annual spend run-rate', numeric: true, unit: 'EUR thousands', restricted: 'budget' },
        { key: 'action', label: 'Action' },
        { key: 'riskRating', label: 'Risk' },
      ],
      rows: [
        { vendorId: 'SUP-0309', category: 'Raw materials', marketCode: 'US', annualSpendRunRateEurK: 8100, action: 'Draft contract by 2026-12-31', riskRating: 'Medium' },
        { vendorId: 'SUP-0520', category: 'Packaging', marketCode: 'GB', annualSpendRunRateEurK: 7100, action: 'Draft contract by 2026-12-31', riskRating: 'Low' },
        { vendorId: 'SUP-0611', category: 'Packaging', marketCode: 'US', annualSpendRunRateEurK: 4400, action: 'Draft contract by 2026-12-31', riskRating: 'Low' },
        { vendorId: 'SUP-0970', category: 'Packaging', marketCode: 'BR', annualSpendRunRateEurK: 1500, action: 'Draft contract by 2026-12-31', riskRating: 'Medium' },
        { vendorId: 'SUP-0740', category: 'Logistics services', marketCode: 'GB', annualSpendRunRateEurK: 2300, action: 'Draft contract by 2026-12-31', riskRating: 'Low' },
        { vendorId: 'SUP-0750', category: 'Logistics services', marketCode: 'IN', annualSpendRunRateEurK: 1000, action: 'Draft contract by 2026-12-31', riskRating: 'Medium' },
        { vendorId: 'SUP-0760', category: 'Logistics services', marketCode: 'US', annualSpendRunRateEurK: 3100, action: 'Draft contract by 2026-12-31', riskRating: 'Low' },
        { vendorId: 'SUP-0730', category: 'Logistics services', marketCode: 'BR', annualSpendRunRateEurK: 500, action: 'Draft contract by 2026-12-31', riskRating: 'Medium' },
      ],
    },
    {
      id: 'legal-trademarks',
      title: 'Trademarks',
      columns: [
        { key: 'trademarkId', label: 'Trademark ID' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'marketCode', label: 'Market' },
        { key: 'status', label: 'Status' },
        { key: 'renewalDate', label: 'Renewal' },
      ],
      rows: [
        { trademarkId: 'TM-SD-IN-001', brandId: 'SD-001', marketCode: 'IN', status: 'Registered', renewalDate: '2028-04-02' },
        { trademarkId: 'TM-SD-GB-001', brandId: 'SD-001', marketCode: 'GB', status: 'Registered', renewalDate: '2027-08-14' },
        { trademarkId: 'TM-GP-IN-001', brandId: 'GP-001', marketCode: 'IN', status: 'Registered after opposition; appeal window open to 2026-12-31', renewalDate: '2030-09-19' },
        { trademarkId: 'TM-GP-BR-001', brandId: 'GP-001', marketCode: 'BR', status: 'Application filed, under examination', renewalDate: null },
        { trademarkId: 'TM-HT-US-001', brandId: 'HT-001', marketCode: 'US', status: 'Registered', renewalDate: '2029-05-10' },
        { trademarkId: 'TM-BW-GB-001', brandId: 'BW-001', marketCode: 'GB', status: 'Registered', renewalDate: '2028-03-20' },
        { trademarkId: 'TM-BW-IN-001', brandId: 'BW-001', marketCode: 'IN', status: 'Application filed 2026-06, under examination', renewalDate: null },
        { trademarkId: 'TM-SH-IN-001', brandId: 'SH-001', marketCode: 'IN', status: 'Registered', renewalDate: '2029-01-15' },
        { trademarkId: 'TM-SH-US-001', brandId: 'SH-001', marketCode: 'US', status: 'Clearance review open; conflict search flagged', renewalDate: null },
      ],
    },
    {
      id: 'legal-claims-review',
      title: 'Claims review',
      columns: [
        { key: 'claimId', label: 'Claim ID' },
        { key: 'claimText', label: 'Claim' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'marketCode', label: 'Market' },
        { key: 'legalReviewStatus', label: 'Legal review' },
        { key: 'reviewedOn', label: 'Reviewed on' },
        { key: 'conditions', label: 'Conditions' },
      ],
      rows: [
        { claimId: 'CL-2026-011', claimText: 'Plant-based surfactants', brandId: 'SD-001', marketCode: 'GB', legalReviewStatus: 'Approved for pack', reviewedOn: '2026-01-20', conditions: 'Supplier certificate renewal due 2027-01-20' },
        { claimId: 'CL-2026-012', claimText: 'Dermatologist tested', brandId: 'GP-001', marketCode: 'IN', legalReviewStatus: 'Pending', reviewedOn: null, conditions: 'Clinical study report due 2026-12-31 before review' },
        { claimId: 'CL-2026-013', claimText: 'Zero added sugar', brandId: 'HT-001', marketCode: 'US', legalReviewStatus: 'Approved for pack', reviewedOn: '2026-02-10', conditions: 'State-by-state labelling review before launch' },
        { claimId: 'CL-2026-014', claimText: 'Scalp-safe formula', brandId: 'SH-001', marketCode: 'IN', legalReviewStatus: 'Not yet submitted', reviewedOn: null, conditions: 'Dermatological panel study required first' },
        { claimId: 'CL-2026-015', claimText: 'Concentrated formula, less packaging', brandId: 'BW-001', marketCode: 'GB', legalReviewStatus: 'Not yet submitted', reviewedOn: null, conditions: 'Packaging weight study and environmental claim review required' },
      ],
    },
    {
      id: 'legal-disputes',
      title: 'Disputes and provisions',
      columns: [
        { key: 'matterId', label: 'Matter ID' },
        { key: 'matterType', label: 'Matter' },
        { key: 'counterpartyId', label: 'Counterparty ID' },
        { key: 'marketCode', label: 'Market' },
        { key: 'linkedBrandId', label: 'Brand ID' },
        { key: 'linkedPromoId', label: 'Promotion ID' },
        { key: 'linkedCaseId', label: 'Case ID' },
        { key: 'amountClaimedEurK', label: 'Amount claimed', numeric: true, unit: 'EUR thousands' },
        { key: 'provisionEurK', label: 'Provision', numeric: true, unit: 'EUR thousands' },
        { key: 'stage', label: 'Stage' },
        { key: 'externalCounsel', label: 'External counsel' },
      ],
      rows: [
        { matterId: 'LT-2026-004', matterType: 'Commercial dispute (retailer deductions)', counterpartyId: 'RT-GB-001', marketCode: 'GB', linkedBrandId: null, linkedPromoId: 'PR-GB-2026-007', linkedCaseId: null, amountClaimedEurK: 320, provisionEurK: 180, stage: 'Settlement offer under review', externalCounsel: 'Yes' },
        { matterId: 'LT-2026-006', matterType: 'Consumer labelling complaint', counterpartyId: null, marketCode: 'US', linkedBrandId: 'HT-001', linkedPromoId: null, linkedCaseId: 'CS-2026-0412', amountClaimedEurK: 950, provisionEurK: 45, stage: 'Claim particularised 2026-09; defence in preparation', externalCounsel: 'Yes' },
      ],
    },
  ],
};
