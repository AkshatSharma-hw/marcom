/**
 * COMPANY PACK — Meridian Consumer Group (consumer packaged goods).
 *
 * Built from the user's data set (CPG.pdf), within the demo scope it states: five brands
 * (Sparkle Dish, Glow Pure, Hearth Tea, Brightwash, Silk Hair) in three business units,
 * four markets (India, United Kingdom, United States, Brazil), as of 31 October 2026.
 * Every department tab of the data set is also kept whole, as tables, in
 * `src/data/companies/cpg.ts` for the Company data page.
 *
 * ---------------------------------------------------------------------------
 * RULES THIS PACK HOLDS ITSELF TO
 * ---------------------------------------------------------------------------
 *
 * 1. **The data set first.** Company, business units, brands with their business model,
 *    markets with currency, language and consent regime, retailers, distributors,
 *    products, claims, personas, the KPI dictionary, strategic initiatives, trade
 *    promotions, complaint cases and the legal matters are the data set's. Its keys are
 *    mapped onto the app's id prefixes (SD-001 is BRD-001, IN is REG-IN, PS-001 is
 *    PER-001; see `DATASET_*_KEYS` in `./cpg/base.ts`). KPI ids are the data set's own.
 *
 * 2. **Same shapes, same states as the other packs.** Every record is an unmodified type
 *    from `../../types` and the state coverage of `cloud.test.ts` is met, with two stated
 *    exceptions: no brand is a sub-brand (the data set has five standalone brands and no
 *    master brand), so there is no inherited-rule override; and the second-language
 *    thread is Brazilian Portuguese (the data set's fourth market) rather than Arabic.
 *
 * 3. **Dates.** The clock is the data set's as-of date, `PACK_CLOCKS.cpg`. Dates the data
 *    set states are written as stated; every date invented here is an offset from the
 *    clock through `d()` / `at()` in `./cpg/base.ts`. Nothing reads the wall clock.
 *
 * 4. **Money in USD.** The app reads money in USD and the data set reports in EUR; its
 *    Marketing Tool Demo tab asks for USD equivalents at the Finance tab's rates. Data-set
 *    amounts are converted at the October 2026 rate, 1.0710 USD per EUR. Market sizing
 *    keeps EUR, since that record carries its own currency.
 *
 * 5. **No personal names.** The data set holds consumers and employees as IDs only, so
 *    people here carry role-based names ("Head of Brand, Meridian"). Retailers and
 *    distributors carry the fixed names of XC-011 ("Bazaar Square"); suppliers drop the
 *    data set's "Synthetic" prefix ("Surfactant Supplier A").
 *
 * 6. **The showcase is wired, not narrated.** CRI-002 is the Customer Engagement tab's
 *    October spike in Hearth Tea US label complaints (88, 36 on label claim accuracy),
 *    with case CS-2026-0412 linked to matter LT-2026-006 and to the "Zero added sugar"
 *    claim CL-2026-013. CMP-005, whose whole case is that claim, is Paused; its three
 *    activities are Blocked and its sends are Paused; the zero-sugar club email in an
 *    unrelated live campaign is held too; and the audit trail names the incident and
 *    the contradiction, in order.
 *
 * 7. **Graph density.** Every asset but two (AST-016 Uploaded, AST-017 Rejected) is in
 *    at least two content versions, and every content version is on an execution.
 *
 * ---------------------------------------------------------------------------
 * WIRING
 * ---------------------------------------------------------------------------
 * The collections live in `./cpg/*.ts`, one part per concern. This module assembles them
 * into `cpgPack: SeedDB`; `src/data/seed/index.ts` owns pack selection.
 */

import { usdPerUnit } from '@/lib/money';
import type { SeedDB } from '../../types';
import {
  sharedLifecycleStages,
  sharedMarcomAgents,
  sharedPositioningFrameworks,
  sharedWorkflows,
  sharedWorkflowStages,
} from './_shared';
import {
  agencies,
  brands,
  businessUnits,
  channelConstraints,
  channels,
  glossaryTerms,
  jurisdictions,
  legalClauses,
  organization,
  policies,
  regions,
  stakeholders,
} from './cpg/base';
import { audiences, consentSummaries, customerPersonas, segments, suppressionEntries } from './cpg/audience';
import {
  briefs,
  budgetScenarios,
  budgets,
  campaignActivities,
  campaigns,
  events,
  ideas,
  marketSizings,
  messagingHouses,
  strategies,
} from './cpg/plan';
import { assets, contentVersions, contents } from './cpg/content';
import { approvals, channelExecutions, communications, crisisIncidents, journeys } from './cpg/delivery';
import {
  benchmarks,
  competitors,
  coverageItems,
  kpis,
  marketTrends,
  mediaContacts,
  metricResults,
  playbookPatterns,
  shareOfVoice,
} from './cpg/measure';
import { agentRuns, auditRecords, notifications } from './cpg/trail';

export {
  CPG_CLOCK,
  DATASET_BRAND_KEYS,
  DATASET_MARKET_KEYS,
  DATASET_PERSONA_KEYS,
  USD_PER_EUR_OCT_2026,
  usdFromEurK,
} from './cpg/base';

export const cpgPack: SeedDB = {
  org: organization,
  businessUnits,
  brands,
  regions,
  stakeholders,
  agencies,
  ideas,
  strategies,
  campaigns,
  campaignActivities,
  briefs,
  communications,
  channelExecutions,
  channels,
  contents,
  contentVersions,
  assets,
  audiences,
  segments,
  workflows: [...sharedWorkflows],
  /* CONT-005: price-promotion copy passes Claims Counsel before the brand approval (src/lib/contentRoute.ts). */
  workflowStages: [
    ...sharedWorkflowStages,
    {
      id: 'WFS-030', workflowId: 'WF-001', order: 3, name: 'Claims review', mode: 'sequential',
      assigneeRole: 'Legal/Compliance Reviewer', slaHours: 24, automation: null,
      createdAt: '2026-01-10T09:00:00Z', updatedAt: '2026-01-10T09:00:00Z',
    },
  ],
  approvals,
  policies,
  notifications,
  budgets,
  kpis,
  metricResults,
  auditRecords,
  journeys,
  events,
  crisisIncidents,
  mediaContacts,
  coverageItems,
  suppressionEntries,
  consentSummaries,
  customerPersonas,
  competitors,
  marketTrends,
  shareOfVoice,
  // Runtime-only: seeded empty, filled by review runs.
  aiReviews: [],
  lifecycleStages: [...sharedLifecycleStages],
  marcomAgents: [...sharedMarcomAgents],
  agentRuns,
  jurisdictions,
  legalClauses,
  glossaryTerms,
  positioningFrameworks: [...sharedPositioningFrameworks],
  messagingHouses,
  marketSizings,
  budgetScenarios,
  channelConstraints,
  benchmarks,
  playbookPatterns,
};

export default cpgPack;
