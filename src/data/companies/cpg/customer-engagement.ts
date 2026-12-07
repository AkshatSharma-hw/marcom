/**
 * Customer Engagement tab of the Meridian Consumer Group data set (CPG.pdf), as tables.
 *
 * Generated from the extracted text and checked against the totals the tab's own key
 * figures state. Values and labels are the data set's own. Where the extractor scrambled
 * a record, it was reassembled by hand:
 *  - none in this tab.
 */

import type { CompanyDepartment } from '../types';

export const customerEngagementDepartment: CompanyDepartment = {
  id: 'customer-engagement',
  name: 'Customer Engagement',
  summary: 'Consumer contacts and complaints for all ten brand-market pairs, complaint rates per 100,000 units, complaint categories, sample cases linked to Legal, R&D and Procurement, and Net Promoter Score surveys, August to October 2026. Consumers appear only as case IDs and summaries.',
  usedIn: [
    { label: 'The Hearth Tea complaint spike in the crisis room', to: '/communications' },
    { label: 'Social listening', to: '/listening' },
    { label: 'Customers', to: '/customers' },
  ],
  tables: [
    {
      id: 'ce-monthly-contacts',
      title: 'Contacts and complaints by month',
      description: 'Complaint rate = complaints / units sold x 100,000; units sold are Sales tab sell-out units.',
      columns: [
        { key: 'period', label: 'Period' },
        { key: 'marketCode', label: 'Market' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'consumerContacts', label: 'Consumer contacts', numeric: true },
        { key: 'complaints', label: 'Complaints', numeric: true },
        { key: 'unitsSold', label: 'Units sold', numeric: true },
        { key: 'complaintRatePer100kUnits', label: 'Complaint rate', numeric: true, unit: 'per 100,000 units' },
      ],
      rows: [
        { period: '2026-08', marketCode: 'IN', brandId: 'SD-001', consumerContacts: 398, complaints: 44, unitsSold: 210000, complaintRatePer100kUnits: 21 },
        { period: '2026-09', marketCode: 'IN', brandId: 'SD-001', consumerContacts: 371, complaints: 41, unitsSold: 205000, complaintRatePer100kUnits: 20 },
        { period: '2026-10', marketCode: 'IN', brandId: 'SD-001', consumerContacts: 420, complaints: 46, unitsSold: 221000, complaintRatePer100kUnits: 20.8 },
        { period: '2026-08', marketCode: 'GB', brandId: 'SD-001', consumerContacts: 302, complaints: 26, unitsSold: 214000, complaintRatePer100kUnits: 12.1 },
        { period: '2026-09', marketCode: 'GB', brandId: 'SD-001', consumerContacts: 288, complaints: 23, unitsSold: 207000, complaintRatePer100kUnits: 11.1 },
        { period: '2026-10', marketCode: 'GB', brandId: 'SD-001', consumerContacts: 311, complaints: 27, unitsSold: 223000, complaintRatePer100kUnits: 12.1 },
        { period: '2026-08', marketCode: 'IN', brandId: 'GP-001', consumerContacts: 205, complaints: 8, unitsSold: 9800, complaintRatePer100kUnits: 81.6 },
        { period: '2026-09', marketCode: 'IN', brandId: 'GP-001', consumerContacts: 190, complaints: 7, unitsSold: 9500, complaintRatePer100kUnits: 73.7 },
        { period: '2026-10', marketCode: 'IN', brandId: 'GP-001', consumerContacts: 214, complaints: 9, unitsSold: 10900, complaintRatePer100kUnits: 82.6 },
        { period: '2026-08', marketCode: 'BR', brandId: 'GP-001', consumerContacts: 96, complaints: 3, unitsSold: 9000, complaintRatePer100kUnits: 33.3 },
        { period: '2026-09', marketCode: 'BR', brandId: 'GP-001', consumerContacts: 118, complaints: 4, unitsSold: 8800, complaintRatePer100kUnits: 45.5 },
        { period: '2026-10', marketCode: 'BR', brandId: 'GP-001', consumerContacts: 92, complaints: 3, unitsSold: 9600, complaintRatePer100kUnits: 31.3 },
        { period: '2026-08', marketCode: 'US', brandId: 'HT-001', consumerContacts: 640, complaints: 79, unitsSold: 175000, complaintRatePer100kUnits: 45.1 },
        { period: '2026-09', marketCode: 'US', brandId: 'HT-001', consumerContacts: 611, complaints: 74, unitsSold: 166000, complaintRatePer100kUnits: 44.6 },
        { period: '2026-10', marketCode: 'US', brandId: 'HT-001', consumerContacts: 662, complaints: 88, unitsSold: 181000, complaintRatePer100kUnits: 48.6 },
        { period: '2026-08', marketCode: 'IN', brandId: 'BW-001', consumerContacts: 176, complaints: 14, unitsSold: 41000, complaintRatePer100kUnits: 34.1 },
        { period: '2026-09', marketCode: 'IN', brandId: 'BW-001', consumerContacts: 169, complaints: 13, unitsSold: 39500, complaintRatePer100kUnits: 32.9 },
        { period: '2026-10', marketCode: 'IN', brandId: 'BW-001', consumerContacts: 183, complaints: 15, unitsSold: 43500, complaintRatePer100kUnits: 34.5 },
        { period: '2026-08', marketCode: 'GB', brandId: 'BW-001', consumerContacts: 214, complaints: 19, unitsSold: 93000, complaintRatePer100kUnits: 20.4 },
        { period: '2026-09', marketCode: 'GB', brandId: 'BW-001', consumerContacts: 207, complaints: 18, unitsSold: 89500, complaintRatePer100kUnits: 20.1 },
        { period: '2026-10', marketCode: 'GB', brandId: 'BW-001', consumerContacts: 233, complaints: 22, unitsSold: 97500, complaintRatePer100kUnits: 22.6 },
        { period: '2026-08', marketCode: 'IN', brandId: 'SH-001', consumerContacts: 131, complaints: 9, unitsSold: 28000, complaintRatePer100kUnits: 32.1 },
        { period: '2026-09', marketCode: 'IN', brandId: 'SH-001', consumerContacts: 124, complaints: 8, unitsSold: 27000, complaintRatePer100kUnits: 29.6 },
        { period: '2026-10', marketCode: 'IN', brandId: 'SH-001', consumerContacts: 146, complaints: 10, unitsSold: 31000, complaintRatePer100kUnits: 32.3 },
        { period: '2026-08', marketCode: 'BR', brandId: 'SH-001', consumerContacts: 84, complaints: 7, unitsSold: 34000, complaintRatePer100kUnits: 20.6 },
        { period: '2026-09', marketCode: 'BR', brandId: 'SH-001', consumerContacts: 79, complaints: 6, unitsSold: 33000, complaintRatePer100kUnits: 18.2 },
        { period: '2026-10', marketCode: 'BR', brandId: 'SH-001', consumerContacts: 88, complaints: 7, unitsSold: 36000, complaintRatePer100kUnits: 19.4 },
        { period: '2026-08', marketCode: 'US', brandId: 'SH-001', consumerContacts: 287, complaints: 21, unitsSold: 60000, complaintRatePer100kUnits: 35 },
        { period: '2026-09', marketCode: 'US', brandId: 'SH-001', consumerContacts: 262, complaints: 19, unitsSold: 56000, complaintRatePer100kUnits: 33.9 },
        { period: '2026-10', marketCode: 'US', brandId: 'SH-001', consumerContacts: 301, complaints: 24, unitsSold: 64000, complaintRatePer100kUnits: 37.5 },
      ],
    },
    {
      id: 'ce-complaint-categories-oct-2026',
      title: 'Complaint categories, Hearth Tea US, October 2026',
      columns: [
        { key: 'marketCode', label: 'Market' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'category', label: 'Category' },
        { key: 'complaints', label: 'Complaints', numeric: true },
      ],
      rows: [
        { marketCode: 'US', brandId: 'HT-001', category: 'Label claim accuracy', complaints: 36 },
        { marketCode: 'US', brandId: 'HT-001', category: 'Taste or quality', complaints: 24 },
        { marketCode: 'US', brandId: 'HT-001', category: 'Packaging', complaints: 28 },
      ],
    },
    {
      id: 'ce-complaint-cases',
      title: 'Complaint cases',
      description: 'No consumer names, contact details or identifiers; case IDs and summaries only.',
      columns: [
        { key: 'caseId', label: 'Case ID' },
        { key: 'receivedDate', label: 'Received' },
        { key: 'marketCode', label: 'Market' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'category', label: 'Category' },
        { key: 'summary', label: 'Summary', restricted: 'personal' },
        { key: 'status', label: 'Status' },
        { key: 'linkedMatterId', label: 'Matter ID' },
        { key: 'linkedClaimId', label: 'Claim ID' },
        { key: 'linkedFormulationId', label: 'Formulation ID' },
        { key: 'linkedVendorId', label: 'Vendor ID' },
      ],
      rows: [
        { caseId: 'CS-2026-0412', receivedDate: '2026-02-03', marketCode: 'US', brandId: 'HT-001', category: 'Label claim accuracy', summary: 'Consumer reports that the label wording does not match the product content', status: 'Open', linkedMatterId: 'LT-2026-006', linkedClaimId: 'CL-2026-013', linkedFormulationId: null, linkedVendorId: null },
        { caseId: 'CS-2026-0431', receivedDate: '2026-02-19', marketCode: 'GB', brandId: 'SD-001', category: 'Packaging', summary: 'Consumer reports a leaking pump closure', status: 'Closed', linkedMatterId: null, linkedClaimId: null, linkedFormulationId: null, linkedVendorId: null },
        { caseId: 'CS-2026-0528', receivedDate: '2026-10-06', marketCode: 'IN', brandId: 'BW-001', category: 'Packaging', summary: 'Consumer reports a cracked lid on the 1.5 L bottle', status: 'Open', linkedMatterId: null, linkedClaimId: null, linkedFormulationId: null, linkedVendorId: 'SUP-0960' },
        { caseId: 'CS-2026-0533', receivedDate: '2026-10-14', marketCode: 'US', brandId: 'SH-001', category: 'Packaging', summary: 'Consumer reports a stiff cap on the 355 ml bottle', status: 'Open', linkedMatterId: null, linkedClaimId: null, linkedFormulationId: null, linkedVendorId: 'SUP-0960' },
        { caseId: 'CS-2026-0540', receivedDate: '2026-10-22', marketCode: 'IN', brandId: 'GP-001', category: 'Product performance', summary: 'Consumer reports the cream texture changed on arrival', status: 'Under review', linkedMatterId: null, linkedClaimId: null, linkedFormulationId: 'FM-GP-IN-020', linkedVendorId: null },
        { caseId: 'CS-2026-0551', receivedDate: '2026-10-29', marketCode: 'BR', brandId: 'GP-001', category: 'Taste or quality', summary: 'Consumer reports an unexpected scent in the cream', status: 'Open', linkedMatterId: null, linkedClaimId: null, linkedFormulationId: 'FM-GP-IN-020', linkedVendorId: null },
      ],
    },
    {
      id: 'ce-nps-q3-2026',
      title: 'Net Promoter Score, Q3 2026',
      description: 'Scale -100 to +100.',
      columns: [
        { key: 'surveyId', label: 'Survey ID' },
        { key: 'marketCode', label: 'Market' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'nps', label: 'NPS', numeric: true },
        { key: 'priorQ1Nps', label: 'Q1 NPS', numeric: true },
        { key: 'respondents', label: 'Respondents', numeric: true },
      ],
      rows: [
        { surveyId: 'NPS-2026-Q3-IN-GP-001', marketCode: 'IN', brandId: 'GP-001', nps: 47, priorQ1Nps: 46, respondents: 540 },
        { surveyId: 'NPS-2026-Q3-GB-SD-001', marketCode: 'GB', brandId: 'SD-001', nps: 42, priorQ1Nps: 41, respondents: 620 },
        { surveyId: 'NPS-2026-Q3-IN-SD-001', marketCode: 'IN', brandId: 'SD-001', nps: 36, priorQ1Nps: 34, respondents: 710 },
        { surveyId: 'NPS-2026-Q3-US-HT-001', marketCode: 'US', brandId: 'HT-001', nps: 17, priorQ1Nps: 19, respondents: 480 },
        { surveyId: 'NPS-2026-Q3-BR-GP-001', marketCode: 'BR', brandId: 'GP-001', nps: 44, priorQ1Nps: null, respondents: 390 },
        { surveyId: 'NPS-2026-Q3-IN-BW-001', marketCode: 'IN', brandId: 'BW-001', nps: 31, priorQ1Nps: null, respondents: 520 },
        { surveyId: 'NPS-2026-Q3-GB-BW-001', marketCode: 'GB', brandId: 'BW-001', nps: 29, priorQ1Nps: null, respondents: 480 },
        { surveyId: 'NPS-2026-Q3-IN-SH-001', marketCode: 'IN', brandId: 'SH-001', nps: 33, priorQ1Nps: null, respondents: 430 },
        { surveyId: 'NPS-2026-Q3-BR-SH-001', marketCode: 'BR', brandId: 'SH-001', nps: 35, priorQ1Nps: null, respondents: 300 },
        { surveyId: 'NPS-2026-Q3-US-SH-001', marketCode: 'US', brandId: 'SH-001', nps: 28, priorQ1Nps: null, respondents: 360 },
      ],
    },
  ],
};
