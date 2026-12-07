/**
 * HR tab of the Meridian Consumer Group data set (CPG.pdf), as tables.
 *
 * Generated from the extracted text and checked against the totals the tab's own key
 * figures state. Values and labels are the data set's own. Where the extractor scrambled
 * a record, it was reassembled by hand:
 *  - Business groups and cost-centre lists reassembled from split lines.
 *  - Role titles, org units and employment types reassembled from split lines.
 *  - G8 maximum (140) reassembled from a split line.
 *  - Seven joiner values printed apart from their rows; placed by order and confirmed by opening + joiners - leavers = closing on every row.
 */

import type { CompanyDepartment } from '../types';

export const hrDepartment: CompanyDepartment = {
  id: 'hr',
  name: 'HR',
  summary: 'Four org units, the grade structure from G2 to G8 with pay bands, monthly headcount movements and attrition, training and mandatory compliance, Q1 and Q3 2026 engagement surveys, and employee records by ID only. No personal data is held.',
  usedIn: [
    { label: 'Marketing team and capacity', to: '/people' },
    { label: 'Internal communications', to: '/internal' },
  ],
  tables: [
    {
      id: 'hr-org-units',
      title: 'Org units',
      columns: [
        { key: 'orgUnitId', label: 'Org unit ID' },
        { key: 'orgUnitName', label: 'Org unit' },
        { key: 'businessGroups', label: 'Business groups' },
        { key: 'marketCode', label: 'Market' },
        { key: 'costCenters', label: 'Cost centres' },
      ],
      rows: [
        { orgUnitId: 'OU-IN-001', orgUnitName: 'India Commercial', businessGroups: 'Home Care, Beauty & Personal Care', marketCode: 'IN', costCenters: 'CC-IN-SALES-01, CC-IN-MFG-01, CC-IN-MKT-01' },
        { orgUnitId: 'OU-GB-001', orgUnitName: 'UK Commercial and Plant', businessGroups: 'Home Care', marketCode: 'GB', costCenters: 'CC-GB-SALES-01, CC-GB-MFG-02, CC-GB-MKT-01' },
        { orgUnitId: 'OU-US-001', orgUnitName: 'US Commercial and Plant', businessGroups: 'Foods & Refreshment, Beauty & Personal Care', marketCode: 'US', costCenters: 'CC-US-SALES-01, CC-US-MFG-01, CC-US-MKT-01' },
        { orgUnitId: 'OU-BR-001', orgUnitName: 'Brazil Corporate Functions', businessGroups: 'Corporate', marketCode: 'BR', costCenters: 'CC-BR-CORP-01, CC-BR-SALES-01' },
      ],
    },
    {
      id: 'hr-grade-structure',
      title: 'Grade structure',
      columns: [
        { key: 'grade', label: 'Grade' },
        { key: 'title', label: 'Title' },
        { key: 'payBandMinEurK', label: 'Pay band minimum', numeric: true, unit: 'EUR thousands, annual' },
        { key: 'payBandMaxEurK', label: 'Pay band maximum', numeric: true, unit: 'EUR thousands, annual' },
      ],
      rows: [
        { grade: 'G2', title: 'Associate', payBandMinEurK: 18, payBandMaxEurK: 26 },
        { grade: 'G3', title: 'Specialist', payBandMinEurK: 26, payBandMaxEurK: 34 },
        { grade: 'G4', title: 'Senior Specialist', payBandMinEurK: 34, payBandMaxEurK: 44 },
        { grade: 'G5', title: 'Manager', payBandMinEurK: 44, payBandMaxEurK: 58 },
        { grade: 'G6', title: 'Senior Manager', payBandMinEurK: 58, payBandMaxEurK: 75 },
        { grade: 'G7', title: 'Director', payBandMinEurK: 75, payBandMaxEurK: 100 },
        { grade: 'G8', title: 'Vice President', payBandMinEurK: 100, payBandMaxEurK: 140 },
      ],
    },
    {
      id: 'hr-headcount-movements',
      title: 'Headcount movements',
      description: 'Attrition is leavers x 12 / opening headcount.',
      columns: [
        { key: 'period', label: 'Period' },
        { key: 'orgUnitId', label: 'Org unit ID' },
        { key: 'openingHeadcount', label: 'Opening', numeric: true },
        { key: 'joiners', label: 'Joiners', numeric: true },
        { key: 'leavers', label: 'Leavers', numeric: true },
        { key: 'closingHeadcount', label: 'Closing', numeric: true },
        { key: 'attritionAnnualizedPct', label: 'Attrition, annualised', numeric: true, unit: '%' },
      ],
      rows: [
        { period: '2026-08', orgUnitId: 'OU-IN-001', openingHeadcount: 1240, joiners: 16, leavers: 13, closingHeadcount: 1243, attritionAnnualizedPct: 12.6 },
        { period: '2026-08', orgUnitId: 'OU-GB-001', openingHeadcount: 850, joiners: 7, leavers: 8, closingHeadcount: 849, attritionAnnualizedPct: 11.3 },
        { period: '2026-08', orgUnitId: 'OU-US-001', openingHeadcount: 1410, joiners: 19, leavers: 22, closingHeadcount: 1407, attritionAnnualizedPct: 18.7 },
        { period: '2026-08', orgUnitId: 'OU-BR-001', openingHeadcount: 245, joiners: 3, leavers: 2, closingHeadcount: 246, attritionAnnualizedPct: 9.8 },
        { period: '2026-09', orgUnitId: 'OU-IN-001', openingHeadcount: 1243, joiners: 14, leavers: 15, closingHeadcount: 1242, attritionAnnualizedPct: 14.5 },
        { period: '2026-09', orgUnitId: 'OU-GB-001', openingHeadcount: 849, joiners: 9, leavers: 6, closingHeadcount: 852, attritionAnnualizedPct: 8.5 },
        { period: '2026-09', orgUnitId: 'OU-US-001', openingHeadcount: 1407, joiners: 15, leavers: 18, closingHeadcount: 1404, attritionAnnualizedPct: 15.4 },
        { period: '2026-09', orgUnitId: 'OU-BR-001', openingHeadcount: 246, joiners: 2, leavers: 2, closingHeadcount: 246, attritionAnnualizedPct: 9.8 },
        { period: '2026-10', orgUnitId: 'OU-IN-001', openingHeadcount: 1242, joiners: 19, leavers: 12, closingHeadcount: 1249, attritionAnnualizedPct: 11.6 },
        { period: '2026-10', orgUnitId: 'OU-GB-001', openingHeadcount: 852, joiners: 8, leavers: 7, closingHeadcount: 853, attritionAnnualizedPct: 9.9 },
        { period: '2026-10', orgUnitId: 'OU-US-001', openingHeadcount: 1404, joiners: 13, leavers: 17, closingHeadcount: 1400, attritionAnnualizedPct: 14.5 },
        { period: '2026-10', orgUnitId: 'OU-BR-001', openingHeadcount: 246, joiners: 4, leavers: 1, closingHeadcount: 249, attritionAnnualizedPct: 4.9 },
      ],
    },
    {
      id: 'hr-training-monthly',
      title: 'Training and mandatory compliance',
      columns: [
        { key: 'period', label: 'Period' },
        { key: 'orgUnitId', label: 'Org unit ID' },
        { key: 'avgTrainingHoursPerEmployee', label: 'Training hours per employee', numeric: true, unit: 'hours' },
        { key: 'mandatoryCompliancePct', label: 'Mandatory compliance', numeric: true, unit: '%' },
      ],
      rows: [
        { period: '2026-08', orgUnitId: 'OU-IN-001', avgTrainingHoursPerEmployee: 5.1, mandatoryCompliancePct: 95.4 },
        { period: '2026-08', orgUnitId: 'OU-GB-001', avgTrainingHoursPerEmployee: 4.8, mandatoryCompliancePct: 97.3 },
        { period: '2026-08', orgUnitId: 'OU-US-001', avgTrainingHoursPerEmployee: 4.6, mandatoryCompliancePct: 92.6 },
        { period: '2026-08', orgUnitId: 'OU-BR-001', avgTrainingHoursPerEmployee: 6.2, mandatoryCompliancePct: 98.4 },
        { period: '2026-09', orgUnitId: 'OU-IN-001', avgTrainingHoursPerEmployee: 4.6, mandatoryCompliancePct: 95.8 },
        { period: '2026-09', orgUnitId: 'OU-GB-001', avgTrainingHoursPerEmployee: 4.4, mandatoryCompliancePct: 97.5 },
        { period: '2026-09', orgUnitId: 'OU-US-001', avgTrainingHoursPerEmployee: 4.9, mandatoryCompliancePct: 93 },
        { period: '2026-09', orgUnitId: 'OU-BR-001', avgTrainingHoursPerEmployee: 6, mandatoryCompliancePct: 98.5 },
        { period: '2026-10', orgUnitId: 'OU-IN-001', avgTrainingHoursPerEmployee: 5.6, mandatoryCompliancePct: 96.4 },
        { period: '2026-10', orgUnitId: 'OU-GB-001', avgTrainingHoursPerEmployee: 5.2, mandatoryCompliancePct: 97.6 },
        { period: '2026-10', orgUnitId: 'OU-US-001', avgTrainingHoursPerEmployee: 5.2, mandatoryCompliancePct: 93.8 },
        { period: '2026-10', orgUnitId: 'OU-BR-001', avgTrainingHoursPerEmployee: 6.8, mandatoryCompliancePct: 98.7 },
      ],
    },
    {
      id: 'hr-engagement-survey',
      title: 'Engagement survey',
      columns: [
        { key: 'surveyId', label: 'Survey ID' },
        { key: 'period', label: 'Period' },
        { key: 'orgUnitId', label: 'Org unit ID' },
        { key: 'engagementScore', label: 'Engagement score', numeric: true },
        { key: 'responseRatePct', label: 'Response rate', numeric: true, unit: '%' },
      ],
      rows: [
        { surveyId: 'ENG-2026-Q1-OU-IN-001', period: '2026-Q1', orgUnitId: 'OU-IN-001', engagementScore: 71, responseRatePct: 88 },
        { surveyId: 'ENG-2026-Q1-OU-GB-001', period: '2026-Q1', orgUnitId: 'OU-GB-001', engagementScore: 74, responseRatePct: 91 },
        { surveyId: 'ENG-2026-Q1-OU-US-001', period: '2026-Q1', orgUnitId: 'OU-US-001', engagementScore: 66, responseRatePct: 81 },
        { surveyId: 'ENG-2026-Q1-OU-BR-001', period: '2026-Q1', orgUnitId: 'OU-BR-001', engagementScore: 78, responseRatePct: 95 },
        { surveyId: 'ENG-2026-Q3-OU-IN-001', period: '2026-Q3', orgUnitId: 'OU-IN-001', engagementScore: 72, responseRatePct: 89 },
        { surveyId: 'ENG-2026-Q3-OU-GB-001', period: '2026-Q3', orgUnitId: 'OU-GB-001', engagementScore: 75, responseRatePct: 92 },
        { surveyId: 'ENG-2026-Q3-OU-US-001', period: '2026-Q3', orgUnitId: 'OU-US-001', engagementScore: 64, responseRatePct: 80 },
        { surveyId: 'ENG-2026-Q3-OU-BR-001', period: '2026-Q3', orgUnitId: 'OU-BR-001', engagementScore: 79, responseRatePct: 95 },
      ],
    },
    {
      id: 'hr-employee-sample',
      title: 'Employee sample (IDs only)',
      columns: [
        { key: 'employeeId', label: 'Employee ID' },
        { key: 'orgUnitId', label: 'Org unit ID' },
        { key: 'roleTitle', label: 'Role' },
        { key: 'grade', label: 'Grade' },
        { key: 'hireDate', label: 'Hire date' },
        { key: 'employmentType', label: 'Employment type' },
        { key: 'contractEnd', label: 'Contract end' },
        { key: 'fte', label: 'FTE', numeric: true },
        { key: 'status', label: 'Status' },
      ],
      rows: [
        { employeeId: 'EMP-IN-00412', orgUnitId: 'OU-IN-001', roleTitle: 'Category Manager', grade: 'G5', hireDate: '2019-07-15', employmentType: 'Permanent', contractEnd: null, fte: 1, status: 'Active' },
        { employeeId: 'EMP-IN-00588', orgUnitId: 'OU-IN-001', roleTitle: 'Brand Manager, Silk Hair', grade: 'G5', hireDate: '2023-02-06', employmentType: 'Permanent', contractEnd: null, fte: 1, status: 'Active' },
        { employeeId: 'EMP-GB-00087', orgUnitId: 'OU-GB-001', roleTitle: 'Supply Planner', grade: 'G3', hireDate: '2022-03-01', employmentType: 'Permanent', contractEnd: null, fte: 1, status: 'Active' },
        { employeeId: 'EMP-GB-00104', orgUnitId: 'OU-GB-001', roleTitle: 'Brand Manager, Brightwash', grade: 'G5', hireDate: '2022-09-12', employmentType: 'Permanent', contractEnd: null, fte: 1, status: 'Active' },
        { employeeId: 'EMP-US-00230', orgUnitId: 'OU-US-001', roleTitle: 'Sustainability Analyst', grade: 'G4', hireDate: '2021-10-04', employmentType: 'Permanent', contractEnd: null, fte: 0.8, status: 'Active' },
        { employeeId: 'EMP-BR-00019', orgUnitId: 'OU-BR-001', roleTitle: 'Data Engineer', grade: 'G4', hireDate: '2026-01-12', employmentType: 'Fixed-term', contractEnd: '2027-01-11', fte: 1, status: 'Active' },
      ],
    },
  ],
};
