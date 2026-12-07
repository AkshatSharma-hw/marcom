/**
 * APPR-001. What an approver is told before deciding, beyond the subject's title: the
 * facts that stand in the way of a go-live, and the sign-off that blocks it outright.
 *
 * Pure. Every fact is read from a record the app already keeps: the campaign's content
 * and its approvals, the campaign's briefs and their sign-offs, and the company data set's
 * R&D tables for a product launch. Nothing is inferred or generated. `decide()` reads the
 * block, so the dialog and the mutation cannot disagree.
 */

import { getCompanyDataset } from '@/data/companies';
import { DATASET_BRAND_KEYS, DATASET_MARKET_KEYS } from '@/data/seed/packs/cpg/base';
import type { Approval, ApprovalStatus, Brief, Campaign, Content, ContentStatus, ContentVersion } from '@/data/types';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';

/** An approval still waiting on someone. */
const OPEN: readonly ApprovalStatus[] = ['Requested', 'In Review', 'Escalated'];

/** Content past these has cleared review, whatever its earlier decisions said. */
const CLEARED: readonly ContentStatus[] = ['Approved', 'Published', 'Retired', 'Archived', 'Discarded'];

export interface FactSources {
  campaigns: readonly Pick<Campaign, 'id' | 'brandId' | 'regionIds' | 'campaignType'>[];
  contents: readonly Pick<Content, 'id' | 'title' | 'campaignId' | 'status'>[];
  contentVersions: readonly Pick<ContentVersion, 'id' | 'contentId'>[];
  briefs: readonly Pick<Brief, 'id' | 'campaignId'>[];
  approvals: readonly Pick<Approval, 'id' | 'subjectEntity' | 'subjectId' | 'status' | 'createdAt'>[];
}

export interface DecisionFacts {
  /** What stands in the way, one line each, in the order an approver reads them. */
  facts: string[];
  /** Why Approve is refused now, or null. Reject and Request changes stay open. */
  approveBlock: string | null;
}

const NO_FACTS: DecisionFacts = { facts: [], approveBlock: null };

/** The data set's own keys for an app brand and region, where the company has a data set. */
const DATASET_KEYS: Partial<Record<DemoPackId, { brands: Readonly<Record<string, string>>; markets: Readonly<Record<string, string>> }>> = {
  cpg: { brands: DATASET_BRAND_KEYS, markets: DATASET_MARKET_KEYS },
};

type Row = Record<string, string | number | boolean | null>;

function tableRows(pack: DemoPackId, tableId: string): readonly Row[] {
  for (const department of getCompanyDataset(pack)?.departments ?? []) {
    const table = department.tables.find((t) => t.id === tableId);
    if (table) return table.rows;
  }
  return [];
}

/**
 * A product launch whose product is still in stability testing, from the data set's R&D
 * pipeline (brand and market) and its stability tests (formulation, result In progress).
 */
export function stabilityFacts(campaign: FactSources['campaigns'][number], pack: DemoPackId): string[] {
  const keys = DATASET_KEYS[pack];
  if (!keys || campaign.campaignType !== 'product-launch') return [];
  const brand = keys.brands[campaign.brandId];
  const markets = new Set(campaign.regionIds.map((id) => keys.markets[id]).filter(Boolean));
  const tests = tableRows(pack, 'rd-stability-tests');
  return tableRows(pack, 'rd-innovation-pipeline')
    .filter((p) => p.brandId === brand && markets.has(String(p.marketCode)) && p.formulationId)
    .flatMap((project) =>
      tests
        .filter((t) => t.formulationId === project.formulationId && t.result === 'In progress')
        .map((t) => `${project.projectName} in stability testing: ${t.stabilityTestId} runs to ${t.plannedEnd ? fmtDate(String(t.plannedEnd)) : 'no planned end'}`),
    );
}

/** Content on the campaign whose last word from review was a rejection, and that has not cleared since. */
function rejectedContentFacts(campaignId: string, src: FactSources): string[] {
  return src.contents
    .filter((c) => c.campaignId === campaignId && !CLEARED.includes(c.status))
    .flatMap((content) => {
      const versionIds = new Set(src.contentVersions.filter((v) => v.contentId === content.id).map((v) => v.id));
      const decisions = src.approvals
        .filter((a) => (a.subjectEntity === 'Content' && a.subjectId === content.id) || (a.subjectEntity === 'ContentVersion' && versionIds.has(a.subjectId)))
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt, DEFAULT_LOCALE));
      const lastRejection = [...decisions].reverse().find((a) => a.status === 'Rejected');
      if (!lastRejection) return [];
      const approvedSince = decisions.some((a) => a.status === 'Approved' && a.createdAt > lastRejection.createdAt);
      return approvedSince ? [] : [`${content.title} ${content.id} rejected (${lastRejection.id})`];
    });
}

/** Sign-offs on the campaign's briefs that are still open. CAMP-005 reads it before a go-live is asked for. */
export function openBriefSignOffs(
  campaignId: string,
  src: Pick<FactSources, 'briefs' | 'approvals'>,
): Pick<Approval, 'id' | 'subjectId'>[] {
  const briefIds = new Set(src.briefs.filter((b) => b.campaignId === campaignId).map((b) => b.id));
  return src.approvals.filter((a) => a.subjectEntity === 'Brief' && briefIds.has(a.subjectId) && OPEN.includes(a.status));
}

/**
 * The facts for a decision on this approval. A campaign approval is the go-live sign-off:
 * it lists rejected content, a product still in stability testing and open brief
 * sign-offs, and Approve waits until the brief is signed. Other subjects have none.
 */
export function decisionFacts(
  approval: Pick<Approval, 'subjectEntity' | 'subjectId'>,
  src: FactSources,
  pack: DemoPackId,
): DecisionFacts {
  if (approval.subjectEntity !== 'Campaign') return NO_FACTS;
  const campaign = src.campaigns.find((c) => c.id === approval.subjectId);
  if (!campaign) return NO_FACTS;
  const briefs = openBriefSignOffs(campaign.id, src);
  return {
    facts: [
      ...rejectedContentFacts(campaign.id, src),
      ...stabilityFacts(campaign, pack),
      ...briefs.map((a) => `Brief ${a.subjectId} sign-off ${a.id} still open`),
    ],
    approveBlock: briefs[0] ? `Blocked: the brief sign-off ${briefs[0].id} is still open` : null,
  };
}
