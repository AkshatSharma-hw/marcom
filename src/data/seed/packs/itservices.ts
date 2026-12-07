/**
 * COMPANY PACK: Halvern Technologies Group GmbH (IT services).
 *
 * Built from the user's data set "IT Services" (53 pages, Synthetic, as of 5 November
 * 2026): Master Data, Identity, Data Guide, Strategy, HR, Sales & Commercial, Finance,
 * Product Development, Legal, Customer Engagement, Operations / Service Delivery,
 * Procurement and the Marketing Tool Demo tab written to this app's functional
 * requirements. The department tables themselves are in `src/data/companies/itservices`.
 *
 * Four business units, four brands (three B2B, one mixed), four markets (DE, FR, NL,
 * UK). Products are services and platforms released through stage gates G0 to G5; they
 * live in `PACK_PROFILES` (`src/data/enterprise/packProfiles.ts`), where G5 maps to
 * Active and G0 to G4 to In development, and each product name keeps its gate.
 *
 * ---------------------------------------------------------------------------
 * RULES THIS PACK HOLDS ITSELF TO
 * ---------------------------------------------------------------------------
 *
 * 1. **The data set first.** Where it states something (names, ids, figures, dates,
 *    states), it is used as given. What the app needs and the data set does not give
 *    is written in Halvern's language and listed in each part's header as invented.
 *
 * 2. **No names of people.** The data set names people by role only. Every stakeholder,
 *    media contact and sample person is a role.
 *
 * 3. **Its own clock.** Invented dates are offsets from 2026-11-05 through the helpers
 *    in `./itservices/clock`, never the first four packs' anchor and never the wall
 *    clock.
 *
 * 4. **Same shapes and states as the other packs.** Every record is an unmodified type
 *    from `../../types` with the same id prefixes, and the state coverage checked in
 *    `cloud.test.ts` is met, with two stated exceptions: no brand has a parent (the data
 *    set states four stand-alone brands, so there is no inherited-rule override) and no
 *    Arabic content (the data set's languages are German, French, Dutch and English).
 *
 * 5. **The showcase is wired.** CRI-002 is the UK regulator's query on Tidemark email
 *    consent (DSP-03). It freezes CMP-005, whose send list the consent records
 *    contradict, and holds the UK retention email in CMP-003, which stays live.
 *
 * This module assembles the parts. It does not register itself:
 * `src/data/seed/index.ts` owns pack selection.
 */

import type { SeedDB } from '../../types';
import {
  sharedLifecycleStages,
  sharedMarcomAgents,
  sharedPositioningFrameworks,
  sharedWorkflowStages,
  sharedWorkflows,
} from './_shared';
import { consentSummaries, customerPersonas, audiences, segments, suppressionEntries } from './itservices/audience';
import { briefs, budgetScenarios, budgets, campaignActivities, campaigns, events } from './itservices/campaigns';
import { approvals, channelExecutions, communications, crisisIncidents, journeys } from './itservices/comms';
import { assets, contentVersions, contents } from './itservices/content';
import { glossaryTerms, jurisdictions, legalClauses } from './itservices/legal';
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
} from './itservices/measure';
import {
  agencies,
  brands,
  businessUnits,
  channelConstraints,
  channels,
  organization,
  policies,
  regions,
  stakeholders,
} from './itservices/org';
import { ideas, marketSizings, messagingHouses, strategies } from './itservices/strategy';
import { agentRuns, auditRecords, notifications } from './itservices/trail';

export { HALVERN_CLOCK } from './itservices/clock';

export const itservicesPack: SeedDB = {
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
  workflowStages: [...sharedWorkflowStages],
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
  /** Runtime-only: seeded empty, filled by review runs. */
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

export default itservicesPack;
