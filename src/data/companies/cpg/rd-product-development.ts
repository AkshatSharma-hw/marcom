/**
 * R&D and Product Development tab of the Meridian Consumer Group data set (CPG.pdf), as tables.
 *
 * Generated from the extracted text and checked against the totals the tab's own key
 * figures state. Values and labels are the data set's own. Where the extractor scrambled
 * a record, it was reassembled by hand:
 *  - Brand ids and evidence types reassembled from split lines.
 *  - RD-2026-003 brand id and original launch (none) reassembled from a split line.
 */

import type { CompanyDepartment } from '../types';

export const rdProductDevelopmentDepartment: CompanyDepartment = {
  id: 'rd-product-development',
  name: 'R&D and Product Development',
  summary: 'The innovation pipeline and stage gates, formulations, ingredient specifications, stability tests and claims substantiation for all five brands, as of 31 October 2026. Pipeline net sales in EUR thousands.',
  usedIn: [
    { label: 'Product launches and the claims they depend on', to: '/campaigns' },
    { label: 'Claims rules in the rulebook', to: '/rulebook' },
    { label: 'Ideas from the pipeline', to: '/ideas' },
  ],
  tables: [
    {
      id: 'rd-innovation-pipeline',
      title: 'Innovation pipeline',
      description: 'Stage gates: G1 Idea, G2 Concept, G3 Development, G4 Validation, G5 Launch.',
      columns: [
        { key: 'projectId', label: 'Project ID' },
        { key: 'projectName', label: 'Project' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'marketCode', label: 'Market' },
        { key: 'stageGate', label: 'Stage gate' },
        { key: 'originalTargetLaunch', label: 'Original target launch' },
        { key: 'targetLaunch', label: 'Target launch' },
        { key: 'estNetSalesEurK', label: 'Estimated net sales', numeric: true, unit: 'EUR thousands' },
        { key: 'rag', label: 'RAG' },
        { key: 'formulationId', label: 'Formulation ID' },
        { key: 'dependsOnClaimId', label: 'Depends on claim' },
        { key: 'note', label: 'Note' },
      ],
      rows: [
        { projectId: 'RD-2026-001', projectName: 'Glow Pure lightweight serum', brandId: 'GP-001', marketCode: 'IN', stageGate: 'G3 Development', originalTargetLaunch: '2026-Q3', targetLaunch: '2027-Q1', estNetSalesEurK: 8500, rag: 'Red', formulationId: 'FM-GP-IN-012', dependsOnClaimId: 'CL-2026-012', note: 'Original date missed; reformulation and claim pending' },
        { projectId: 'RD-2026-002', projectName: 'Sparkle Dish refill pouch 500 ml', brandId: 'SD-001', marketCode: 'GB', stageGate: 'G4 Validation', originalTargetLaunch: '2026-Q2', targetLaunch: '2027-Q1', estNetSalesEurK: 6200, rag: 'Amber', formulationId: 'FM-SD-GB-007', dependsOnClaimId: 'CL-2026-011', note: 'Original date missed; validation batches continuing' },
        { projectId: 'RD-2026-003', projectName: 'Hearth Tea cold-brew sachet', brandId: 'HT-001', marketCode: 'US', stageGate: 'G3 Development', originalTargetLaunch: null, targetLaunch: '2027-Q1', estNetSalesEurK: 4100, rag: 'Green', formulationId: 'FM-HT-US-003', dependsOnClaimId: 'CL-2026-013', note: 'Six-month stability passed; advanced from G2' },
        { projectId: 'RD-2026-004', projectName: 'Glow Pure SPF moisturiser', brandId: 'GP-001', marketCode: 'BR', stageGate: 'G1 Idea', originalTargetLaunch: null, targetLaunch: '2027-Q2', estNetSalesEurK: 3000, rag: 'Green', formulationId: null, dependsOnClaimId: null, note: 'Concept screening' },
        { projectId: 'RD-2026-005', projectName: 'Silk Hair scalp-care shampoo', brandId: 'SH-001', marketCode: 'IN', stageGate: 'G2 Concept', originalTargetLaunch: null, targetLaunch: '2027-Q2', estNetSalesEurK: 3200, rag: 'Green', formulationId: null, dependsOnClaimId: 'CL-2026-014', note: 'New project; concept testing with the India team' },
        { projectId: 'RD-2026-006', projectName: 'Brightwash eco concentrate', brandId: 'BW-001', marketCode: 'GB', stageGate: 'G1 Idea', originalTargetLaunch: null, targetLaunch: '2027-Q4', estNetSalesEurK: 2400, rag: 'Green', formulationId: null, dependsOnClaimId: 'CL-2026-015', note: 'New project; concentrate format to cut packaging' },
      ],
    },
    {
      id: 'rd-formulations',
      title: 'Formulations',
      columns: [
        { key: 'formulationId', label: 'Formulation ID' },
        { key: 'version', label: 'Version' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'marketCode', label: 'Market' },
        { key: 'pack', label: 'Pack' },
        { key: 'status', label: 'Status' },
        { key: 'ingredientCount', label: 'Ingredients', numeric: true },
      ],
      rows: [
        { formulationId: 'FM-SD-GB-007', version: 'v3', brandId: 'SD-001', marketCode: 'GB', pack: '500 ml refill pouch', status: 'Approved', ingredientCount: 14 },
        { formulationId: 'FM-SD-IN-001', version: 'v2', brandId: 'SD-001', marketCode: 'IN', pack: '750 ml bottle', status: 'Approved', ingredientCount: 13 },
        { formulationId: 'FM-GP-IN-012', version: 'v2', brandId: 'GP-001', marketCode: 'IN', pack: '30 ml airless pump', status: 'Failed stability; reformulation in progress', ingredientCount: 18 },
        { formulationId: 'FM-GP-IN-020', version: 'v1', brandId: 'GP-001', marketCode: 'IN', pack: '50 g jar', status: 'Approved', ingredientCount: 11 },
        { formulationId: 'FM-BW-IN-001', version: 'v4', brandId: 'BW-001', marketCode: 'IN', pack: '1.5 L bottle', status: 'Approved', ingredientCount: 12 },
        { formulationId: 'FM-BW-GB-001', version: 'v3', brandId: 'BW-001', marketCode: 'GB', pack: '1 L bottle', status: 'Approved', ingredientCount: 12 },
        { formulationId: 'FM-BW-GB-002', version: 'v2', brandId: 'BW-001', marketCode: 'GB', pack: '1 L colour care bottle', status: 'Approved', ingredientCount: 14 },
        { formulationId: 'FM-SH-IN-001', version: 'v2', brandId: 'SH-001', marketCode: 'IN', pack: '250 ml bottle', status: 'Approved', ingredientCount: 16 },
        { formulationId: 'FM-SH-US-001', version: 'v1', brandId: 'SH-001', marketCode: 'US', pack: '355 ml bottle', status: 'Approved', ingredientCount: 16 },
        { formulationId: 'FM-HT-US-001', version: 'v2', brandId: 'HT-001', marketCode: 'US', pack: '25-count tea bag box', status: 'Approved', ingredientCount: 8 },
        { formulationId: 'FM-HT-US-003', version: 'v1', brandId: 'HT-001', marketCode: 'US', pack: 'Cold-brew sachet', status: 'Approved for G4 Validation', ingredientCount: 9 },
      ],
    },
    {
      id: 'rd-ingredient-specifications',
      title: 'Ingredient specifications',
      columns: [
        { key: 'ingredientSpecId', label: 'Spec ID' },
        { key: 'ingredientName', label: 'Ingredient' },
        { key: 'specLimit', label: 'Specification' },
        { key: 'unit', label: 'Unit' },
        { key: 'supplierId', label: 'Supplier ID' },
        { key: 'usedInFormulations', label: 'Used in formulations' },
      ],
      rows: [
        { ingredientSpecId: 'ING-SUR-0412', ingredientName: 'Plant-based anionic surfactant', specLimit: 'Active matter 90% min', unit: 'kg', supplierId: 'SUP-0187', usedInFormulations: 'FM-SD-GB-007, FM-SD-IN-001, FM-BW-IN-001, FM-BW-GB-001, FM-BW-GB-002' },
        { ingredientSpecId: 'ING-ANT-0233', ingredientName: 'Tocopherol antioxidant', specLimit: 'Purity 95% min', unit: 'kg', supplierId: 'SUP-0412', usedInFormulations: 'FM-GP-IN-012, FM-GP-IN-020' },
        { ingredientSpecId: 'ING-SWE-0056', ingredientName: 'Natural sweetener blend', specLimit: 'Sugar content 0% added', unit: 'kg', supplierId: 'SUP-0309', usedInFormulations: 'FM-HT-US-001, FM-HT-US-003' },
        { ingredientSpecId: 'ING-ACT-0310', ingredientName: 'Hair care active complex', specLimit: 'Active content 12% min', unit: 'kg', supplierId: 'SUP-0850', usedInFormulations: 'FM-SH-IN-001, FM-SH-US-001' },
      ],
    },
    {
      id: 'rd-stability-tests',
      title: 'Stability tests',
      columns: [
        { key: 'stabilityTestId', label: 'Test ID' },
        { key: 'formulationId', label: 'Formulation ID' },
        { key: 'condition', label: 'Condition' },
        { key: 'parameters', label: 'Parameters' },
        { key: 'result', label: 'Result' },
        { key: 'projectedShelfLifeMonths', label: 'Projected shelf life', numeric: true, unit: 'months' },
        { key: 'failureDetail', label: 'Failure detail' },
        { key: 'action', label: 'Action' },
        { key: 'testEnd', label: 'Test end' },
        { key: 'plannedEnd', label: 'Planned end' },
      ],
      rows: [
        { stabilityTestId: 'ST-2026-031', formulationId: 'FM-SD-GB-007', condition: '40 C / 75% RH, 12 weeks', parameters: 'pH, viscosity, colour', result: 'Pass', projectedShelfLifeMonths: 24, failureDetail: null, action: null, testEnd: '2026-03-15', plannedEnd: null },
        { stabilityTestId: 'ST-2026-032', formulationId: 'FM-GP-IN-012', condition: '40 C / 75% RH, 12 weeks', parameters: 'pH, colour, active ingredient content', result: 'Fail', projectedShelfLifeMonths: null, failureDetail: 'Colour drift at week 8', action: 'Reformulate antioxidant system', testEnd: '2026-04-10', plannedEnd: null },
        { stabilityTestId: 'ST-2026-033', formulationId: 'FM-HT-US-003', condition: '25 C / 60% RH, 6 months', parameters: 'pH, sugar content, microbial', result: 'Pass', projectedShelfLifeMonths: 18, failureDetail: null, action: null, testEnd: '2026-07-31', plannedEnd: null },
        { stabilityTestId: 'ST-2026-034', formulationId: 'FM-GP-IN-012', condition: '40 C / 75% RH, 12 weeks (reformulated antioxidant, v3)', parameters: 'pH, colour, active ingredient content', result: 'In progress', projectedShelfLifeMonths: null, failureDetail: null, action: null, testEnd: null, plannedEnd: '2026-12-18' },
        { stabilityTestId: 'ST-2026-035', formulationId: 'FM-BW-GB-002', condition: '40 C / 75% RH, 12 weeks', parameters: 'pH, viscosity, colour', result: 'Pass', projectedShelfLifeMonths: 24, failureDetail: null, action: null, testEnd: '2026-09-30', plannedEnd: null },
        { stabilityTestId: 'ST-2026-036', formulationId: 'FM-SH-IN-001', condition: '40 C / 75% RH, 12 weeks', parameters: 'pH, viscosity, colour, fragrance', result: 'In progress', projectedShelfLifeMonths: null, failureDetail: null, action: null, testEnd: null, plannedEnd: '2026-11-30' },
      ],
    },
    {
      id: 'rd-claims-substantiation',
      title: 'Claims substantiation',
      columns: [
        { key: 'claimId', label: 'Claim ID' },
        { key: 'claimText', label: 'Claim' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'marketCode', label: 'Market' },
        { key: 'evidenceType', label: 'Evidence' },
        { key: 'status', label: 'Status' },
        { key: 'validUntil', label: 'Valid until' },
      ],
      rows: [
        { claimId: 'CL-2026-011', claimText: 'Plant-based surfactants', brandId: 'SD-001', marketCode: 'GB', evidenceType: 'Supplier certificate and analytical test', status: 'Substantiated', validUntil: '2027-06-30' },
        { claimId: 'CL-2026-012', claimText: 'Dermatologist tested', brandId: 'GP-001', marketCode: 'IN', evidenceType: 'Clinical study, 60 participants', status: 'Pending; study report due 2026-12-31', validUntil: null },
        { claimId: 'CL-2026-013', claimText: 'Zero added sugar', brandId: 'HT-001', marketCode: 'US', evidenceType: 'Laboratory analysis', status: 'Substantiated', validUntil: '2027-09-30' },
        { claimId: 'CL-2026-014', claimText: 'Scalp-safe formula', brandId: 'SH-001', marketCode: 'IN', evidenceType: 'Dermatological panel study (planned)', status: 'Evidence not yet started', validUntil: null },
        { claimId: 'CL-2026-015', claimText: 'Concentrated formula, less packaging', brandId: 'BW-001', marketCode: 'GB', evidenceType: 'Packaging weight and dosing study (planned)', status: 'Evidence not yet started', validUntil: null },
      ],
    },
  ],
};
