/**
 * Strategy tab of the Meridian Consumer Group data set (CPG.pdf), as tables.
 *
 * Generated from the extracted text and checked against the totals the tab's own key
 * figures state. Values and labels are the data set's own. Where the extractor scrambled
 * a record, it was reassembled by hand:
 *  - SC-03 name and assumptions reassembled from split lines.
 *  - SI-2026-002 horizon and target reassembled from a split line.
 *  - Glow Pure India brand id and share change reassembled from a split line.
 */

import type { CompanyDepartment } from '../types';

export const strategyDepartment: CompanyDepartment = {
  id: 'strategy',
  name: 'Strategy',
  summary: 'Strategic initiatives with targets and RAG status measured on August to October 2026 data, portfolio roles for all five brands, value share as of October 2026, three scenarios for the next twelve months, and the acquisition and market-entry pipeline. EUR thousands unless stated.',
  usedIn: [
    { label: 'Strategies and KPIs', to: '/strategy' },
    { label: 'Market intelligence', to: '/market' },
    { label: 'Planning', to: '/planning' },
  ],
  tables: [
    {
      id: 'strategy-initiatives',
      title: 'Strategic initiatives',
      description: 'Green = at or better than target; Amber = within 2 points or 5% of target; Red = further off. Targets are illustrative.',
      columns: [
        { key: 'initiativeId', label: 'Initiative ID' },
        { key: 'name', label: 'Initiative' },
        { key: 'businessGroup', label: 'Business group' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'marketCode', label: 'Market' },
        { key: 'horizon', label: 'Horizon' },
        { key: 'metric', label: 'Metric' },
        { key: 'targetValue', label: 'Target', numeric: true },
        { key: 'actualValue', label: 'Actual', numeric: true },
        { key: 'rag', label: 'RAG' },
        { key: 'source', label: 'Source' },
      ],
      rows: [
        { initiativeId: 'SI-2026-001', name: 'Premiumisation of Glow Pure in India', businessGroup: 'Beauty & Personal Care', brandId: 'GP-001', marketCode: 'IN', horizon: '2026-2028', metric: 'Gross margin, Aug-Oct 2026 (%)', targetValue: 72, actualValue: 72.1, rag: 'Green', source: 'Finance P&L rows' },
        { initiativeId: 'SI-2026-002', name: 'Multi-buy reduction in UK grocery', businessGroup: 'Home Care', brandId: 'SD-001', marketCode: 'GB', horizon: '2026', metric: 'Trade spend as % of gross sales, Aug-Oct 2026', targetValue: 20, actualValue: 22.6, rag: 'Red', source: 'Finance P&L rows' },
        { initiativeId: 'SI-2026-003', name: 'Hearth Tea club trade discipline in US', businessGroup: 'Foods & Refreshment', brandId: 'HT-001', marketCode: 'US', horizon: '2026-2027', metric: 'Trade spend as % of gross sales, Aug-Oct 2026', targetValue: 25, actualValue: 26.9, rag: 'Amber', source: 'Finance P&L rows' },
        { initiativeId: 'SI-2026-004', name: 'Silk Hair India growth', businessGroup: 'Beauty & Personal Care', brandId: 'SH-001', marketCode: 'IN', horizon: '2026', metric: 'Net sales vs budget, October 2026 (%)', targetValue: 0, actualValue: 6.8, rag: 'Green', source: 'Finance budget vs actual' },
        { initiativeId: 'SI-2026-005', name: 'Brightwash UK margin recovery', businessGroup: 'Home Care', brandId: 'BW-001', marketCode: 'GB', horizon: '2026-2027', metric: 'Gross margin, Aug-Oct 2026 (%)', targetValue: 43, actualValue: 41.2, rag: 'Red', source: 'Finance P&L rows' },
      ],
    },
    {
      id: 'strategy-portfolio-roles',
      title: 'Portfolio roles',
      description: 'Market growth and relative share are placeholders.',
      columns: [
        { key: 'brandId', label: 'Brand ID' },
        { key: 'brandName', label: 'Brand' },
        { key: 'strategicRole', label: 'Role' },
        { key: 'marketGrowthPct', label: 'Market growth', numeric: true, unit: '%' },
        { key: 'relativeMarketShare', label: 'Relative market share', numeric: true },
      ],
      rows: [
        { brandId: 'SD-001', brandName: 'Sparkle Dish', strategicRole: 'Grow', marketGrowthPct: 6.1, relativeMarketShare: 1.4 },
        { brandId: 'GP-001', brandName: 'Glow Pure', strategicRole: 'Invest', marketGrowthPct: 11.8, relativeMarketShare: 0.9 },
        { brandId: 'HT-001', brandName: 'Hearth Tea', strategicRole: 'Fix', marketGrowthPct: 1.2, relativeMarketShare: 0.7 },
        { brandId: 'BW-001', brandName: 'Brightwash', strategicRole: 'Fix', marketGrowthPct: 2.4, relativeMarketShare: 0.6 },
        { brandId: 'SH-001', brandName: 'Silk Hair', strategicRole: 'Grow', marketGrowthPct: 8.9, relativeMarketShare: 0.8 },
      ],
    },
    {
      id: 'strategy-market-share-oct-2026',
      title: 'Value share, October 2026',
      columns: [
        { key: 'marketCode', label: 'Market' },
        { key: 'brandId', label: 'Brand ID' },
        { key: 'category', label: 'Category' },
        { key: 'valueSharePct', label: 'Value share', numeric: true, unit: '%' },
        { key: 'shareChangePts', label: 'Change', numeric: true, unit: 'points' },
      ],
      rows: [
        { marketCode: 'IN', brandId: 'SD-001', category: 'Dishwash', valueSharePct: 18.4, shareChangePts: 0.2 },
        { marketCode: 'GB', brandId: 'SD-001', category: 'Dishwash', valueSharePct: 21.1, shareChangePts: -0.4 },
        { marketCode: 'IN', brandId: 'GP-001', category: 'Premium Skin Care', valueSharePct: 6.5, shareChangePts: 0.2 },
        { marketCode: 'BR', brandId: 'GP-001', category: 'Premium Skin Care', valueSharePct: 2.8, shareChangePts: 0.1 },
        { marketCode: 'US', brandId: 'HT-001', category: 'Hot Tea', valueSharePct: 3.7, shareChangePts: -0.2 },
        { marketCode: 'IN', brandId: 'BW-001', category: 'Laundry', valueSharePct: 9.6, shareChangePts: 0.1 },
        { marketCode: 'GB', brandId: 'BW-001', category: 'Laundry', valueSharePct: 7.9, shareChangePts: -0.3 },
        { marketCode: 'IN', brandId: 'SH-001', category: 'Hair Care', valueSharePct: 4.2, shareChangePts: 0.3 },
        { marketCode: 'BR', brandId: 'SH-001', category: 'Hair Care', valueSharePct: 3.1, shareChangePts: 0 },
        { marketCode: 'US', brandId: 'SH-001', category: 'Hair Care', valueSharePct: 1.4, shareChangePts: 0.1 },
      ],
    },
    {
      id: 'strategy-scenarios',
      title: 'Scenarios for the next twelve months',
      description: 'Annualised from the October run-rate (EUR 256,740K: October 2026 net sales x 12); illustrative, not from a model.',
      columns: [
        { key: 'scenarioId', label: 'Scenario ID' },
        { key: 'name', label: 'Scenario' },
        { key: 'volumeGrowthPct', label: 'Volume growth', numeric: true, unit: '%' },
        { key: 'inputCostInflationPct', label: 'Input cost inflation', numeric: true, unit: '%' },
        { key: 'inrVsEurPct', label: 'INR vs EUR', numeric: true, unit: '%' },
        { key: 'tradeSpendPctGross', label: 'Trade spend of gross sales', numeric: true, unit: '%' },
        { key: 'netSalesImpactVsBaseEurK', label: 'Net sales impact vs base', numeric: true, unit: 'EUR thousands' },
        { key: 'grossMarginPct', label: 'Gross margin', numeric: true, unit: '%' },
      ],
      rows: [
        { scenarioId: 'SC-01', name: 'Base case', volumeGrowthPct: 3.5, inputCostInflationPct: 3, inrVsEurPct: 0, tradeSpendPctGross: 22.5, netSalesImpactVsBaseEurK: 0, grossMarginPct: 52.6 },
        { scenarioId: 'SC-02', name: 'Downside: INR weakens 8% vs EUR', volumeGrowthPct: 2, inputCostInflationPct: 4.5, inrVsEurPct: -8, tradeSpendPctGross: 23.5, netSalesImpactVsBaseEurK: -9200, grossMarginPct: 49.1 },
        { scenarioId: 'SC-03', name: 'Upside: UK private label growth slows', volumeGrowthPct: 4.2, inputCostInflationPct: 2.5, inrVsEurPct: 0, tradeSpendPctGross: 21.5, netSalesImpactVsBaseEurK: 6400, grossMarginPct: 53.4 },
      ],
    },
    {
      id: 'strategy-mna-pipeline',
      title: 'Acquisition and market-entry pipeline',
      columns: [
        { key: 'opportunityId', label: 'Opportunity ID' },
        { key: 'type', label: 'Type' },
        { key: 'targetCategory', label: 'Target category' },
        { key: 'marketCode', label: 'Market' },
        { key: 'stage', label: 'Stage' },
        { key: 'estimatedValueEurK', label: 'Estimated value', numeric: true, unit: 'EUR thousands' },
        { key: 'probabilityPct', label: 'Probability', numeric: true, unit: '%' },
        { key: 'expectedClose', label: 'Expected close' },
        { key: 'strategicFitScore', label: 'Strategic fit', numeric: true },
        { key: 'linkedContractId', label: 'Contract ID' },
        { key: 'statusNote', label: 'Status' },
      ],
      rows: [
        { opportunityId: 'OP-2026-001', type: 'Bolt-on acquisition', targetCategory: 'Natural personal care', marketCode: 'BR', stage: 'Due diligence', estimatedValueEurK: 42000, probabilityPct: 50, expectedClose: '2026-Q4', strategicFitScore: 8.2, linkedContractId: 'CT-2026-0107', statusNote: 'Open high-risk diligence issues' },
        { opportunityId: 'OP-2026-002', type: 'Market entry', targetCategory: 'Ready-to-drink tea', marketCode: 'BR', stage: 'Business case', estimatedValueEurK: 9500, probabilityPct: 70, expectedClose: '2027-Q1', strategicFitScore: 7.1, linkedContractId: null, statusNote: 'Business case in review' },
      ],
    },
  ],
};
