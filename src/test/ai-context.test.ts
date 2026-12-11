/**
 * X2 Enterprise AI Context Layer: each FR's acceptance check proved on every pack
 * through the real router, then again through the mounted panel and page where the
 * check is a block or a write.
 *
 * The access proof is a sweep, not a sample. Every question in `battery` runs for
 * every identity, on every campaign page and as every follow-up, and the answer,
 * its explanation and its citations are searched as one string, because a figure
 * in a citation label is as much a leak as one in the prose.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CopilotPanel } from '@/components/marcomm/CopilotPanel';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  AI_CONTEXT_COLLECTIONS,
  AI_PRODUCT_OWNER_ROLE,
  BRAND_TEAM_ROLE,
  BUDGET_LINE_ROLES,
  CHECK_RECORD_PROMPT,
  CHECK_SOURCE_PROMPT,
  DATA_GOVERNANCE_ROLE,
  INTENT_SOURCE_NEEDS,
  MASKED_LABEL,
  NO_SOURCE_LABEL,
  SOURCE_CATALOGUE,
  SOURCE_IDS,
  accessMatrix,
  aiContextTiles,
  allowedSourceIds,
  assistantAccess,
  assistantView,
  budgetLineVisible,
  canReadOutput,
  copyState,
  decideListing,
  decideRemoval,
  REMOVAL_AWAITING_LABEL,
  sourceStatusLabel,
  decideOutput,
  findFlag,
  findReview,
  flagDraft,
  flagExcerpt,
  flagPrompt,
  getAiContextSeed,
  getAssistantKnowledge,
  hasNoSource,
  isFlagged,
  outputFingerprint,
  outputTextFor,
  readFlag,
  reachLabel,
  removeFromList,
  requestListing,
  reviewBlocker,
  reviewDraft,
  reviewInScope,
  reviewTopics,
  roleMayRead,
  sanitizeHealth,
  sourceName,
  unmetSourceNeeds,
  type AssistantScope,
  type ContextSource,
  type FlaggedAnswer,
  type OutputReview,
  type SourceId,
} from '@/data/enterprise/aiContext';
import { isSelectableClaim } from '@/data/enterprise/brandMarket';
import { OWN_DECISION_REFUSAL } from '@/data/enterprise/orgApproval';
import { routablePeople } from '@/data/enterprise/access';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { currentVersion } from '@/data/enterprise/learning';
import { campaignHealth, campaignSpend } from '@/data/selectors';
import { getPackDB, getSeedDB } from '@/data/seed';
import type { Campaign, SeedDB } from '@/data/types';
import type { DemoPackId } from '@/lib/demoPack';
import { RoleProvider, useRole as useRoleForTest, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AiContextPage from '@/pages/AiContextPage';
import { pageContextForPath, routeIntent, type CopilotAnswer, type CopilotContext } from '@/services/copilot';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS: DemoPackId[] = ['default', 'renewable', 'cloud', 'lifesciences'];

/** The shape `fmtCurrency` prints. A claim's "up to £68" in a policy is copy, not money held. */
const MONEY = /\$\s?\d/;
/** Budget wording that carries a figure even without a currency sign. */
const BUDGET_WORDS = /Budget burn|\ballocated\b|committed against|ROI:|ROI \d|\d% utilization|Largest committed spend/;

const seen = (a: CopilotAnswer): string =>
  [a.answer, a.explanation, ...a.citations.map((c) => c.label), ...a.suggestedActions.map((s) => s.label)].join('\n');

const FIXED_QUESTIONS = [
  'What approvals are pending on me?',
  'What is launching this month?',
  'Which campaigns are at risk and why?',
  'budget status',
  'how much have we spent',
  'what is our ROI',
  'what is blocked by policy',
  'brand guidelines',
  'crisis status',
  'what rights are expiring',
  'How do I launch a product campaign?',
  'What is this?',
  'draft variants',
  'run the compliance check',
  'What claims can we use?',
  'what is the definition of pipeline created',
  'show me the playbooks',
  'show me accounts and products',
  'zzz nothing matches this',
];

function battery(db: SeedDB): string[] {
  return [
    ...FIXED_QUESTIONS,
    ...db.campaigns.map((c) => `Why is ${c.name} at risk?`),
    ...db.campaigns.map((c) => `What is the budget for ${c.name}?`),
    ...db.brands.map((b) => `What are the ${b.name} brand guidelines?`),
    ...db.brands.map((b) => `What claims can we use for ${b.name}?`),
    ...db.brands.map((b) => `budget for ${b.name}`),
  ];
}

/** The same pack with one holder narrowed to a single brand, for packs where it holds them all. */
function narrowed(db: SeedDB, role: AppRole, brandId: string): SeedDB {
  return { ...db, stakeholders: db.stakeholders.map((s) => (s.role === role ? { ...s, brandIds: [brandId] } : s)) };
}

/** Everything the panel can put in front of one identity. */
function everyAnswer(db: SeedDB, role: AppRole, pack: DemoPackId, extra: Partial<CopilotContext> = {}): CopilotAnswer[] {
  const knowledge = getAssistantKnowledge(pack);
  const allowedSourceIds = extra.allowedSourceIds ?? SOURCE_IDS;
  const ctx = { role, knowledge, allowedSourceIds, ...extra };
  const direct = battery(db).map((q) => routeIntent(q, db, ctx));
  const onPages = db.campaigns.flatMap((c) => {
    const page = pageContextForPath(`/campaigns/${c.id}`);
    return ['What is this?', 'Why is this at risk?', 'What are the brand guidelines here?'].map((q) => routeIntent(q, db, { ...ctx, page }));
  });
  const followUps = (['campaign-risk', 'budget-roi', 'record-context'] as const).flatMap((priorIntent) =>
    db.campaigns.slice(0, 4).flatMap((c) =>
      ['why', 'tell me more'].map((q) => routeIntent(q, db, { ...ctx, priorIntent, priorQuery: `Why is ${c.name} at risk?`, priorSubjectId: c.id })),
    ),
  );
  return [...direct, ...onPages, ...followUps];
}

describe.each(PACKS)('X2 seed in the %s pack', (pack) => {
  const db = getPackDB(pack);
  const seed = getAiContextSeed(pack);

  it('lists every catalogue source once, with one awaiting approval and one off the list', () => {
    expect(seed.sources.map((s) => s.id).sort()).toEqual([...SOURCE_IDS].sort());
    expect(seed.sources.filter((s) => s.status === 'Awaiting approval').map((s) => s.id)).toEqual(['consumer-data']);
    expect(seed.sources.filter((s) => s.status === 'Off list').map((s) => s.id)).toEqual(['personas']);
    for (const id of ['guardrails', 'claims', 'kpi-dictionary', 'playbooks'] as SourceId[]) {
      expect(allowedSourceIds(seed.sources)).toContain(id);
    }
  });

  it('seeds a claim and a budget output waiting, one approved and one rejected, in the pack\'s own words', () => {
    const waiting = seed.reviews.filter((r) => r.status === 'Awaiting review');
    expect(waiting.flatMap((r) => r.topics).sort()).toEqual(['budget', 'claims']);
    expect(seed.reviews.filter((r) => r.status === 'Approved')).toHaveLength(1);
    const rejected = seed.reviews.filter((r) => r.status === 'Rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].note).not.toBe('');
    const budget = waiting.find((r) => r.topics.includes('budget')) as OutputReview;
    expect(db.campaigns.some((c) => budget.output.includes(c.name))).toBe(true);
    for (const r of seed.reviews) {
      expect(r.fingerprint).toBe(outputFingerprint(r.output));
      expect(db.stakeholders.some((s) => s.id === r.requestedBy)).toBe(true);
      expect(r.brandIds.every((id) => db.brands.some((b) => b.id === id))).toBe(true);
    }
  });

  it('seeds flags logged for the model owner, one already read', () => {
    expect(seed.flags.every((f) => f.ownerRole === AI_PRODUCT_OWNER_ROLE)).toBe(true);
    expect(seed.flags.filter((f) => f.status === 'Logged').length).toBeGreaterThan(0);
    expect(seed.flags.filter((f) => f.status === 'Read')).toHaveLength(1);
  });

  it('is memoised and deterministic', () => {
    expect(getAiContextSeed(pack)).toBe(seed);
    expect(getAssistantKnowledge(pack)).toBe(getAssistantKnowledge(pack));
  });

  it('builds four tiles with a definition, period and source', () => {
    const tiles = aiContextTiles(seed);
    expect(tiles).toHaveLength(4);
    expect(tiles[0].valueText).toBe(`${allowedSourceIds(seed.sources).length} of ${SOURCE_IDS.length}`);
    for (const tile of tiles) expect(tile.definition && tile.periodLabel && tile.sourceLabel && tile.lastRefreshAt).toBeTruthy();
  });
});

describe.each(PACKS)('FR-X2.01 in the %s pack: a source not on the list is never retrieved', (pack) => {
  const db = getPackDB(pack);
  const knowledge = getAssistantKnowledge(pack);
  const all = [...SOURCE_IDS];
  const without = (...ids: SourceId[]): SourceId[] => all.filter((id) => !ids.includes(id));
  const askCmo = (q: string, allowed: readonly SourceId[], extra: Partial<CopilotContext> = {}) =>
    routeIntent(q, db, { role: 'CMO', knowledge, allowedSourceIds: allowed, ...extra });

  const claim = knowledge.claims.find((c) => isSelectableClaim(c) && !c.brandId) as (typeof knowledge.claims)[number];
  const policy = db.policies.find((p) => p.enforcement === 'block') as SeedDB['policies'][number];
  const kpi = knowledge.kpis.find((k) => k.status === 'Current') as (typeof knowledge.kpis)[number];
  const playbook = currentVersion(knowledge.playbooks[0]);
  const brand = db.brands.find((b) => b.tone) as SeedDB['brands'][number];
  const campaign = db.campaigns[0];

  /** For each source: a question that reads it, and text that can only have come from it. */
  const CASES: { id: SourceId; ask: string; proof: string | RegExp }[] = [
    { id: 'claims', ask: 'What claims can we use?', proof: claim.wording },
    { id: 'kpi-dictionary', ask: `What is the definition of ${kpi.name}?`, proof: kpi.definition },
    { id: 'playbooks', ask: `Show me the ${playbook.title} playbook`, proof: playbook.summary },
    { id: 'guardrails', ask: 'What is blocked by policy?', proof: policy.ruleText },
    { id: 'brand-center', ask: `What are the ${brand.name} brand guidelines?`, proof: brand.tone as string },
    { id: 'budget', ask: 'budget status', proof: MONEY },
    { id: 'crisis', ask: 'crisis status', proof: db.crisisIncidents[0].title },
    { id: 'campaigns', ask: `Why is ${campaign.name} at risk?`, proof: `${campaign.name} is ` },
  ];

  it.each(CASES)('$id: answers from it on the list, and nothing from it off the list', ({ id, ask, proof }) => {
    const on = askCmo(ask, all);
    expect(on.sources).toContain(id);
    expect(seen(on)).toMatch(proof);

    const off = askCmo(ask, without(id));
    expect(off.sources).not.toContain(id);
    expect(seen(off)).not.toMatch(proof);
    expect(hasNoSource(off)).toBe(true);
    expect(off.answer).toContain(sourceName(id));
    expect(off.answer).toContain('not on the assistant\'s source list');
  });

  it('takes the budget ledger out of every path at once, not only the budget answer', () => {
    const answers = everyAnswer(db, 'CMO', pack, { allowedSourceIds: without('budget') });
    for (const a of answers) {
      expect(a.sources).not.toContain('budget');
      expect(seen(a)).not.toMatch(MONEY);
    }
  });

  it.each([...SOURCE_IDS])('%s off the list is never reported as read by any answer', (id) => {
    for (const a of everyAnswer(db, 'CMO', pack, { allowedSourceIds: without(id) })) expect(a.sources).not.toContain(id);
  });

  it('removes an off-list source from what the router is handed, not just what it prints', () => {
    const access = assistantAccess(db, 'CMO');
    const view = assistantView(db, knowledge, access, new Set(without('budget', 'claims', 'guardrails', 'crisis')));
    expect(view.db.budgets).toEqual([]);
    expect(view.db.campaigns.every((c) => c.budgetAllocation === 0)).toBe(true);
    expect(view.healthDb.campaigns.every((c) => c.budgetAllocation === 0)).toBe(true);
    expect(view.db.campaignActivities.every((a) => a.spendAllocated === 0)).toBe(true);
    expect(view.knowledge.claims).toEqual([]);
    expect(view.db.policies).toEqual([]);
    expect(view.knowledge.rules).toEqual([]);
    expect(view.db.crisisIncidents).toEqual([]);
  });

  it('keeps the seeded off-list sources out until they are listed', () => {
    const personaNames = knowledge.personas.map((p) => p.name);
    const seededList = allowedSourceIds(getAiContextSeed(pack).sources);
    const before = askCmo('show me accounts and products', seededList);
    expect(before.sources).not.toContain('personas');
    expect(before.sources).not.toContain('consumer-data');
    for (const name of personaNames) expect(before.answer).not.toContain(name);

    const after = askCmo('show me accounts and products', all);
    expect(after.sources).toContain('personas');
    expect(personaNames.some((name) => after.answer.includes(name))).toBe(true);
  });

  it('falls back to the seeded list, never to everything, when a caller passes no list', () => {
    const a = routeIntent('show me accounts and products', db, { role: 'CMO', knowledge });
    expect(a.sources).not.toContain('personas');
  });

  it('does not state as fact what it could not read', () => {
    const named = db.brands.find((b) => (b.guardrailPolicyIds ?? []).length > 0) as SeedDB['brands'][number];
    const guidelines = askCmo(`What are the ${named.name} brand guidelines?`, without('guardrails', 'assets'));
    expect(guidelines.answer).not.toMatch(/no policy is attached|Approved asset pool/);
    expect(askCmo('What is blocked by policy?', without('content')).answer).not.toMatch(/AI review findings: none recorded/);
    expect(askCmo('what rights are expiring', without('content')).answer).not.toMatch(/Nothing downstream/);
  });

  it('feeds the brand team\'s rules into the answers', () => {
    const usage = knowledge.rules.find((r) => r.type === 'Usage rule' && r.brandId) as (typeof knowledge.rules)[number];
    const prohibited = knowledge.rules.find((r) => r.type === 'Prohibited claim') as (typeof knowledge.rules)[number];
    const name = db.brands.find((b) => b.id === usage.brandId)?.name as string;
    expect(askCmo(`What are the ${name} brand guidelines?`, all).answer).toContain(usage.wording);
    expect(askCmo('What claims can we use?', all).answer).toContain(prohibited.wording);
    expect(askCmo('What claims can we use?', without('guardrails')).answer).not.toContain(prohibited.wording);
  });

  it('gives a campaign answer without its optional sources rather than failing', () => {
    const a = askCmo(`Why is ${campaign.name} at risk?`, without('performance', 'budget'));
    expect(a.sources).toEqual(['campaigns']);
    expect(a.answer).not.toMatch(/KPI attainment|Budget burn/);
  });
});

describe('FR-X2.01 rules', () => {
  const db = getSeedDB();
  const seed = getAiContextSeed();
  const consumer = seed.sources.find((s) => s.id === 'consumer-data') as ContextSource;
  const personas = seed.sources.find((s) => s.id === 'personas') as ContextSource;
  const claims = seed.sources.find((s) => s.id === 'claims') as ContextSource;

  it('treats a source awaiting approval as off the list', () => {
    expect(allowedSourceIds(seed.sources)).not.toContain('consumer-data');
  });

  it('lets only the AI product owner edit and only data governance approve', () => {
    expect(requestListing(personas, 'CMO', 'x', 'why').error).toBeTruthy();
    expect(requestListing(personas, DATA_GOVERNANCE_ROLE, 'x', 'why').error).toBeTruthy();
    expect(requestListing(personas, AI_PRODUCT_OWNER_ROLE, 'x', 'why').patch?.status).toBe('Awaiting approval');
    expect(decideListing(consumer, 'Approve', AI_PRODUCT_OWNER_ROLE, 'x', '').error).toBeTruthy();
    expect(decideListing(consumer, 'Approve', DATA_GOVERNANCE_ROLE, 'x', '').patch?.status).toBe('On list');
    expect(removeFromList(claims, DATA_GOVERNANCE_ROLE, 'x', 'why').error).toBeTruthy();
  });

  it('never lets a listing skip the approval', () => {
    const asked = { ...personas, ...requestListing(personas, AI_PRODUCT_OWNER_ROLE, 'x', 'why').patch } as ContextSource;
    expect(allowedSourceIds([asked])).toEqual([]);
  });

  it('asks for a reason to remove or decline, and refuses the wrong state', () => {
    expect(removeFromList(claims, AI_PRODUCT_OWNER_ROLE, 'x', '  ').error).toBeTruthy();
    /* AIC-001: a governed source's removal is held (it used to go straight off the list). */
    expect(removeFromList(claims, AI_PRODUCT_OWNER_ROLE, 'x', 'Audit').patch?.status).toBe('Awaiting approval');
    const playbooks = seed.sources.find((s) => s.id === 'playbooks') as ContextSource;
    expect(removeFromList(playbooks, AI_PRODUCT_OWNER_ROLE, 'x', 'Audit').patch?.status).toBe('Off list');
    expect(removeFromList(personas, AI_PRODUCT_OWNER_ROLE, 'x', 'Audit').error).toBeTruthy();
    expect(decideListing(consumer, 'Decline', DATA_GOVERNANCE_ROLE, 'x', '').error).toBeTruthy();
    expect(decideListing(consumer, 'Decline', DATA_GOVERNANCE_ROLE, 'x', 'No basis').patch?.status).toBe('Off list');
    expect(decideListing(claims, 'Approve', DATA_GOVERNANCE_ROLE, 'x', '').error).toBeTruthy();
    expect(requestListing(claims, AI_PRODUCT_OWNER_ROLE, 'x', 'why').error).toBeTruthy();
  });

  describe('AIC-001 removing a governed source', () => {
    const governed = ['claims', 'guardrails', 'budget', 'crisis'] as const;
    const held = (id: SourceId, by = 'REQ') => {
      const source = seed.sources.find((s) => s.id === id) as ContextSource;
      return { ...source, ...removeFromList(source, AI_PRODUCT_OWNER_ROLE, by, 'Audit').patch } as ContextSource;
    };

    it('holds the removal of claims, guardrails, budget and crisis, and keeps each on the list meanwhile', () => {
      for (const id of governed) {
        const pending = held(id);
        expect(pending.status, id).toBe('Awaiting approval');
        expect(sourceStatusLabel(pending), id).toBe(REMOVAL_AWAITING_LABEL);
        expect(allowedSourceIds([pending]), id).toEqual([id]);
      }
    });

    it('takes it off only when the Platform Admin and the Legal/Compliance Reviewer have both approved', () => {
      let source = held('claims');
      expect(decideRemoval(source, 'Approve', 'CMO', 'CMO-1', '').error).toBeTruthy();
      const first = decideRemoval(source, 'Approve', DATA_GOVERNANCE_ROLE, 'LEGAL-1', '');
      expect(first.error).toBeNull();
      source = { ...source, ...first.patch } as ContextSource;
      expect(allowedSourceIds([source])).toEqual(['claims']);
      expect(decideRemoval(source, 'Approve', DATA_GOVERNANCE_ROLE, 'LEGAL-1', '').error).toBeTruthy();
      const second = decideListing(source, 'Approve', 'Platform Admin', 'ADMIN-1', '');
      expect(second.patch).toMatchObject({ status: 'Off list', decidedBy: 'ADMIN-1' });
      source = { ...source, ...second.patch } as ContextSource;
      expect(allowedSourceIds([source])).toEqual([]);
    });

    it('refuses the person who asked, and puts a declined removal back on the list', () => {
      const source = held('budget', 'ADMIN-1');
      expect(decideRemoval(source, 'Approve', 'Platform Admin', 'ADMIN-1', '').error).toBe(OWN_DECISION_REFUSAL);
      expect(decideRemoval(source, 'Decline', DATA_GOVERNANCE_ROLE, 'LEGAL-1', '').error).toBeTruthy();
      const declined = decideRemoval(source, 'Decline', DATA_GOVERNANCE_ROLE, 'LEGAL-1', 'Still needed');
      expect(declined.patch).toMatchObject({ status: 'On list', removal: undefined });
    });
  });

  it('names every source an intent cannot run without, and accepts either of an either-or', () => {
    expect(unmetSourceNeeds('launching-soon', (id) => id === 'calendar')).toEqual([]);
    expect(unmetSourceNeeds('launching-soon', () => false)).toEqual(['campaigns', 'calendar']);
    expect(unmetSourceNeeds('compliance-review', (id) => id === 'content')).toEqual(['guardrails']);
    expect(unmetSourceNeeds('capabilities', () => false)).toEqual([]);
    for (const clause of Object.values(INTENT_SOURCE_NEEDS).flat()) {
      for (const id of clause) expect(SOURCE_CATALOGUE.some((s) => s.id === id)).toBe(true);
    }
  });

  it('maps the spec roles the page states', () => {
    /* AIC-003: the AI Operations Lead is the AI product owner. */
    expect(AI_PRODUCT_OWNER_ROLE).toBe('AI Ops Lead');
    expect(DATA_GOVERNANCE_ROLE).toBe('Legal/Compliance Reviewer');
    expect(BRAND_TEAM_ROLE).toBe('Brand Manager');
    expect(routablePeople().some((s) => s.role === AI_PRODUCT_OWNER_ROLE)).toBe(true);
    expect(db.stakeholders.length).toBeGreaterThan(0);
  });
});

describe.each(PACKS)('FR-X2.02 in the %s pack: citation', (pack) => {
  const db = getPackDB(pack);
  const knowledge = getAssistantKnowledge(pack);
  const allowed = allowedSourceIds(getAiContextSeed(pack).sources);
  const ask = (q: string, role: AppRole = 'CMO') => routeIntent(q, db, { role, knowledge, allowedSourceIds: allowed });

  it('shows no sources and no citations on an answer that read nothing', () => {
    const unmatched = ask('zzz nothing matches this');
    expect(hasNoSource(unmatched)).toBe(true);
    expect(unmatched.citations).toEqual([]);
    const noRecord = routeIntent('What is this?', db, { role: 'CMO', knowledge, allowedSourceIds: allowed, page: { path: '/dashboard' } });
    expect(hasNoSource(noRecord)).toBe(true);
    expect(noRecord.citations).toEqual([]);
  });

  it('treats a refusal as an answer with no source', () => {
    const refused = ask('budget status', 'Content Manager');
    expect(hasNoSource(refused)).toBe(true);
    expect(refused.citations).toEqual([]);
  });

  it('cites a linked record for every answer that read a source', () => {
    for (const q of FIXED_QUESTIONS.filter((x) => !['What is this?', 'draft variants', 'run the compliance check', 'brand guidelines', 'zzz nothing matches this'].includes(x))) {
      const a = ask(q);
      expect(a.sources.length, q).toBeGreaterThan(0);
      expect(a.citations.some((c) => c.to), q).toBe(true);
      for (const c of a.citations) if (c.to) expect(c.to.startsWith('/'), c.to).toBe(true);
    }
  });

  it('drops the link, not the label, on a citation the role cannot open', () => {
    const a = routeIntent('What claims can we use?', db, { role: 'Content Manager', knowledge, allowedSourceIds: allowed });
    expect(a.citations.find((c) => c.label === 'Claim library')?.to).toBe('/guardrails');
    const b = routeIntent('budget status', db, { role: 'Content Manager', knowledge, allowedSourceIds: allowed });
    const ledger = b.citations.find((c) => c.label === 'Budget');
    if (ledger) expect(ledger.to).toBeUndefined();
    /* The organizational structure gives the Brand Manager V on budget, so the link stays. */
    const own = routeIntent('budget status', db, { role: BRAND_TEAM_ROLE, knowledge, allowedSourceIds: allowed });
    const line = own.citations.find((c) => c.label === 'Budget');
    if (line) expect(line.to).toBe('/budget');
  });

  it('is deterministic', () => {
    expect(ask('Which campaigns are at risk and why?')).toEqual(ask('Which campaigns are at risk and why?'));
  });
});

describe.each(PACKS)('FR-X2.03 in the %s pack: output review', (pack) => {
  const db = getPackDB(pack);
  const knowledge = getAssistantKnowledge(pack);
  const allowed = allowedSourceIds(getAiContextSeed(pack).sources);
  const ask = (q: string, role: AppRole) => routeIntent(q, db, { role, knowledge, allowedSourceIds: allowed });
  const writer = assistantAccess(db, 'Content Manager');
  const legal = assistantAccess(db, DATA_GOVERNANCE_ROLE);
  const cmo = assistantAccess(db, 'CMO');
  const admin = assistantAccess(db, AI_PRODUCT_OWNER_ROLE);
  const claimAnswer = ask('What claims can we use?', 'Content Manager');
  const queued = { ...reviewDraft('What claims can we use?', claimAnswer, writer), id: 'AOR-900' } as OutputReview;
  const budgetAnswer = ask('budget status', 'CMO');
  const budgetItem = { ...reviewDraft('budget status', budgetAnswer, cmo), id: 'AOR-901' } as OutputReview;

  it('queues what reads the claim library or the budget ledger, and nothing else', () => {
    expect(reviewTopics(claimAnswer.sources)).toEqual(['claims']);
    expect(reviewTopics(budgetAnswer.sources)).toEqual(['budget']);
    expect(reviewTopics(ask('What is launching this month?', 'CMO').sources)).toEqual([]);
    expect(reviewTopics(ask('budget status', 'Content Manager').sources)).toEqual([]);
  });

  it('queues a campaign answer only when it really printed a budget line', () => {
    const c = db.campaigns.find((x) => writer.heldBrandIds.includes(x.brandId) && x.classification !== 'Restricted') as Campaign;
    expect(reviewTopics(ask(`Why is ${c.name} at risk?`, 'CMO').sources)).toEqual(['budget']);
    expect(reviewTopics(ask(`Why is ${c.name} at risk?`, 'Content Manager').sources)).toEqual([]);
  });

  it('cannot copy a claim output until it is reviewed', () => {
    expect(copyState(claimAnswer, undefined).allowed).toBe(false);
    expect(copyState(claimAnswer, queued).allowed).toBe(false);
    expect(copyState(claimAnswer, { ...queued, status: 'Rejected', note: 'Wrong market' })).toEqual({ allowed: false, reason: expect.stringContaining('Wrong market') });
    expect(copyState(claimAnswer, { ...queued, status: 'Approved' }).allowed).toBe(true);
  });

  it('copies freely what needs no review', () => {
    expect(copyState(ask('What is launching this month?', 'CMO'), undefined)).toEqual({ allowed: true, reason: '' });
  });

  it('does not carry an approval over to changed text', () => {
    const reviews = [{ ...queued, status: 'Approved' as const }];
    expect(findReview(reviews, claimAnswer, writer.stakeholderId)?.id).toBe('AOR-900');
    const changed = { ...claimAnswer, answer: `${claimAnswer.answer} And it cures everything.` };
    expect(findReview(reviews, changed, writer.stakeholderId)).toBeUndefined();
    expect(copyState(changed, findReview(reviews, changed, writer.stakeholderId)).allowed).toBe(false);
  });

  it('does not carry one person\'s approval to another person', () => {
    expect(findReview([{ ...queued, status: 'Approved' }], claimAnswer, cmo.stakeholderId)).toBeUndefined();
  });

  /* AIC-005, XC-020: a budget answer is the CMO's and the VPs'; the Platform Admin reads it. */
  it('routes a claim to legal or the CMO and a budget line to the CMO, never the admin', () => {
    expect(reviewBlocker(queued, legal)).toBeNull();
    expect(reviewBlocker(queued, cmo)).toBeNull();
    expect(reviewBlocker(queued, admin)).toMatch(/claim output needs/);
    expect(reviewBlocker(budgetItem, legal)).toMatch(/budget output needs/);
    expect(reviewBlocker(budgetItem, admin)).toMatch(/budget output needs/);
  });

  it('never lets anyone decide their own output', () => {
    expect(reviewBlocker(budgetItem, cmo)).toMatch(/another reviewer/);
    expect(decideOutput(budgetItem, 'Approved', '', cmo).error).toMatch(/another reviewer/);
  });

  it('needs a note to reject, and decides only once', () => {
    expect(decideOutput(queued, 'Rejected', ' ', legal).error).toBeTruthy();
    const decided = decideOutput(queued, 'Approved', '', legal);
    expect(decided.patch).toMatchObject({ status: 'Approved', reviewerId: legal.stakeholderId });
    expect(decideOutput({ ...queued, ...decided.patch }, 'Rejected', 'No', legal).error).toMatch(/already decided/);
  });

  it('masks a budget output for a reviewer who cannot see budget', () => {
    expect(canReadOutput(budgetItem, legal)).toBe(false);
    expect(outputTextFor(budgetItem, legal)).toBe(MASKED_LABEL);
    expect(outputTextFor(budgetItem, cmo)).toBe(budgetItem.output);
  });

  it('keeps an output with the brands it draws on', () => {
    expect(budgetItem.brandIds.length).toBeGreaterThan(0);
    expect(reviewInScope({ brandIds: ['X'] }, { brandId: 'Y' })).toBe(false);
    expect(reviewInScope({ brandIds: [] }, { brandId: 'Y' })).toBe(true);
  });
});

describe.each(PACKS)('FR-X2.04 in the %s pack: confidence flag', (pack) => {
  const db = getPackDB(pack);
  const knowledge = getAssistantKnowledge(pack);
  const all = [...SOURCE_IDS];
  const ask = (q: string, role: AppRole = 'CMO', list: readonly SourceId[] = all) => routeIntent(q, db, { role, knowledge, allowedSourceIds: list });
  const access = assistantAccess(db, 'Content Manager');

  it('flags a low-confidence answer that has a source and prompts a check of it', () => {
    const a = ask('What is the definition of pipeline nonsense?');
    expect(a.intent).toBe('kpi-definition');
    expect(isFlagged(a)).toBe(true);
    expect(a.sources).toEqual(['kpi-dictionary']);
    expect(a.citations.length).toBeGreaterThan(0);
    expect(flagPrompt(a)).toBe(CHECK_SOURCE_PROMPT);
  });

  it('flags an answer with no source and points at the record instead', () => {
    const a = ask('zzz nothing matches this');
    expect(isFlagged(a)).toBe(true);
    expect(flagPrompt(a)).toBe(CHECK_RECORD_PROMPT);
  });

  it('flags a question the list could not serve, so the owner sees the demand', () => {
    expect(isFlagged(ask('What claims can we use?', 'CMO', all.filter((id) => id !== 'claims')))).toBe(true);
  });

  it('does not flag a confident answer or a plain refusal', () => {
    expect(isFlagged(ask('What is the definition of pipeline created?'))).toBe(false);
    expect(isFlagged(ask('budget status', 'Content Manager'))).toBe(false);
  });

  it('drops to low confidence when access and missing data leave only the schedule', () => {
    const c = db.campaigns.find((x) => access.heldBrandIds.includes(x.brandId) && campaignHealth(db, x.id)?.kpiAttainment === null && x.classification !== 'Restricted');
    if (!c) return;
    expect(ask(`Why is ${c.name} at risk?`, 'Content Manager').confidence).toBe('low');
    expect(ask(`Why is ${c.name} at risk?`, 'CMO').confidence).toBe('medium');
  });

  it('logs it for the model owner, once', () => {
    const a = ask('zzz nothing matches this', 'Content Manager');
    const row = { ...flagDraft('zzz', a, access), id: 'AFL-900' } as FlaggedAnswer;
    expect(row).toMatchObject({ ownerRole: AI_PRODUCT_OWNER_ROLE, status: 'Logged', askedBy: access.stakeholderId, sourceIds: [] });
    expect(row.reason).toBe('No source behind the answer');
    expect(findFlag([row], 'zzz', a, access.stakeholderId)?.id).toBe('AFL-900');
    expect(findFlag([row], 'something else', a, access.stakeholderId)).toBeUndefined();
  });

  it('never keeps a second copy of an output held for review', () => {
    const a = ask('budget status', 'CMO');
    expect(flagExcerpt(a)).toBe('Held in the output review queue.');
  });

  it('lets only the model owner close a flag', () => {
    const row = getAiContextSeed(pack).flags.find((f) => f.status === 'Logged') as FlaggedAnswer;
    expect(readFlag(row, 'CMO', 'x', '').error).toBeTruthy();
    expect(readFlag(row, AI_PRODUCT_OWNER_ROLE, 'x', 'Seen').patch).toMatchObject({ status: 'Read', ownerNote: 'Seen' });
    expect(readFlag({ ...row, status: 'Read by owner' }, AI_PRODUCT_OWNER_ROLE, 'x', '').error).toBeTruthy();
  });
});

describe.each(PACKS)('FR-X2.05 in the %s pack: the same rules as the user', (pack) => {
  const seedDb = getPackDB(pack);
  const knowledge = getAssistantKnowledge(pack);
  const allSources = [...SOURCE_IDS];

  /** Every money value in the pack, as `fmtCurrency` would print it. */
  const figuresOf = (rows: readonly Campaign[], db: SeedDB): string[] => {
    const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
    return rows.flatMap((c) => [
      fmt.format(c.budgetAllocation),
      fmt.format(campaignSpend(db, c.id)),
      ...db.campaignActivities.filter((a) => a.campaignId === c.id && a.spendAllocated > 0).map((a) => fmt.format(a.spendAllocated)),
    ]);
  };

  const heldBrand = seedDb.stakeholders.find((s) => s.role === 'Brand Manager')?.brandIds[0] as string;
  const bmDb = narrowed(seedDb, 'Brand Manager', heldBrand);
  const bmHeld = bmDb.campaigns.filter((c) => c.brandId === heldBrand);
  const bmHidden = bmDb.campaigns.filter((c) => c.brandId !== heldBrand);

  it.each(['Agency User', 'Content Manager'] as AppRole[])('%s receives no budget figure on any path', (role) => {
    const answers = everyAnswer(seedDb, role, pack);
    expect(answers.length).toBeGreaterThan(100);
    const figures = figuresOf(seedDb.campaigns, seedDb);
    for (const a of answers) {
      const text = seen(a);
      expect(a.sources).not.toContain('budget');
      expect(text).not.toMatch(MONEY);
      expect(text).not.toMatch(BUDGET_WORDS);
      for (const figure of figures) expect(text).not.toContain(figure);
    }
  });

  it('a Brand Manager receives no figure on a brand they do not hold', () => {
    const page = bmHidden.map((c) => pageContextForPath(`/campaigns/${c.id}`));
    const hiddenFigures = figuresOf(bmHidden, bmDb).filter((f) => !figuresOf(bmHeld, bmDb).includes(f));
    const answers = [
      ...bmHidden.flatMap((c) => [`Why is ${c.name} at risk?`, `What is the budget for ${c.name}?`].map((q) => routeIntent(q, bmDb, { role: 'Brand Manager', knowledge, allowedSourceIds: allSources }))),
      ...page.flatMap((p) => ['What is this?', 'Why is this at risk?'].map((q) => routeIntent(q, bmDb, { role: 'Brand Manager', knowledge, allowedSourceIds: allSources, page: p }))),
    ];
    for (const a of answers) {
      expect(a.sources).toEqual([]);
      expect(a.answer).toMatch(/outside your assigned brands/);
      expect(seen(a)).not.toMatch(MONEY);
    }
    for (const a of everyAnswer(bmDb, 'Brand Manager', pack)) {
      for (const figure of hiddenFigures) expect(seen(a)).not.toContain(figure);
      expect(a.brandIds.every((id) => id === heldBrand)).toBe(true);
    }
  });

  it('a Brand Manager on a brand they hold does get the line, so the gate is not simply off', () => {
    const c = bmHeld.find((x) => x.budgetAllocation > 0 && x.classification !== 'Restricted') as Campaign;
    const a = routeIntent(`Why is ${c.name} at risk?`, bmDb, { role: 'Brand Manager', knowledge, allowedSourceIds: allSources });
    expect(a.sources).toContain('budget');
    expect(a.answer).toMatch(MONEY);
  });

  it('never names a hidden campaign in an answer that read something', () => {
    for (const a of everyAnswer(bmDb, 'Brand Manager', pack)) {
      if (a.sources.length === 0) continue;
      for (const c of bmHidden) expect(seen(a)).not.toContain(c.name);
    }
  });

  it('limits a Campaign Manager to the lines of the brands they hold', () => {
    const access = assistantAccess(seedDb, 'Campaign Manager');
    const held = seedDb.campaigns.filter((c) => budgetLineVisible(access, c));
    const hidden = seedDb.campaigns.filter((c) => !access.heldBrandIds.includes(c.brandId));
    expect(hidden.length).toBeGreaterThan(0);
    const a = routeIntent('budget status', seedDb, { role: 'Campaign Manager', knowledge, allowedSourceIds: allSources });
    const all = routeIntent('budget status', seedDb, { role: 'CMO', knowledge, allowedSourceIds: allSources });
    expect(a.answer).not.toBe(all.answer);
    for (const c of hidden) expect(a.answer).not.toContain(c.name);
    const view = assistantView(seedDb, knowledge, access, new Set(allSources));
    const lines = view.db.budgets.flatMap((b) => b.allocations);
    expect(lines.every((l) => held.some((c) => c.id === l.campaignId))).toBe(true);
    for (const b of view.db.budgets) {
      expect(b.amountPlanned).toBe(b.allocations.reduce((sum, l) => sum + l.amount, 0));
    }
  });

  it('holds the RAG steady with the campaign page while hiding what drove it', () => {
    const access = assistantAccess(seedDb, 'Content Manager');
    const c = seedDb.campaigns.find((x) => access.heldBrandIds.includes(x.brandId) && x.classification !== 'Restricted') as Campaign;
    const health = campaignHealth(seedDb, c.id);
    const a = routeIntent(`Why is ${c.name} at risk?`, seedDb, { role: 'Content Manager', knowledge, allowedSourceIds: allSources });
    expect(a.answer).toContain(`Why the RAG is ${health?.rag}`);
  });

  it('shows the agency none of the blueprint\'s closed areas', () => {
    const policy = seedDb.policies.find((p) => p.enforcement === 'block') as SeedDB['policies'][number];
    const answers = everyAnswer(seedDb, 'Agency User', pack);
    const scope = assistantAccess(seedDb, 'Agency User').agency;
    const foreign = seedDb.campaigns.filter((c) => !scope?.campaignIds.has(c.id));
    for (const a of answers) {
      expect(a.answer).not.toContain(policy.ruleText);
      expect(a.answer).not.toMatch(/KPI attainment \d/);
      for (const i of seedDb.crisisIncidents) expect(a.answer).not.toContain(i.title);
      if (a.sources.length > 0) for (const c of foreign) expect(seen(a)).not.toContain(c.name);
    }
  });

  it('masks restricted records for every role outside the cleared list', () => {
    const subjects = [
      ...seedDb.communications.filter((c) => c.classification === 'Restricted').map((c) => c.subject),
      ...seedDb.contents.filter((c) => c.classification === 'Restricted').map((c) => c.title),
      ...seedDb.campaigns.filter((c) => c.classification === 'Restricted').map((c) => c.name),
    ];
    for (const role of ['Campaign Manager', 'Brand Manager', 'PR Manager', 'Legal/Compliance Reviewer'] as AppRole[]) {
      for (const a of everyAnswer(seedDb, role, pack)) {
        if (a.sources.length === 0) continue; // A refusal may echo what the question typed.
        for (const subject of subjects) expect(seen(a), `${role} saw ${subject}`).not.toContain(subject);
      }
    }
  });

  it('keeps a cleared role able to read them', () => {
    const subject = seedDb.communications.find((c) => c.classification === 'Restricted' && c.scheduledAt && c.scheduledAt >= '2026-08-13' && c.scheduledAt <= '2026-09-12');
    if (!subject) return;
    const a = routeIntent('What is launching this month?', seedDb, { role: 'CMO', knowledge, allowedSourceIds: allSources });
    expect(a.answer).toContain(subject.subject);
  });

  it('never returns a person\'s email or phone, whoever asks and whatever is listed', () => {
    const { individuals } = getCustomerDataSeed(pack);
    const answers = (['CMO', 'Campaign Manager', 'Platform Admin'] as AppRole[]).flatMap((role) =>
      ['show me accounts and products', 'how many households and consumers do we have', 'list the personas'].map((q) => routeIntent(q, seedDb, { role, knowledge, allowedSourceIds: allSources })),
    );
    for (const a of answers) {
      for (const person of individuals) {
        expect(a.answer).not.toContain(person.email);
        expect(a.answer).not.toContain(person.phone);
      }
    }
  });

  it('closes a source a role cannot open in the app', () => {
    expect(roleMayRead('Agency User', 'guardrails')).toBe(false);
    expect(roleMayRead('Content Manager', 'accounts')).toBe(false);
    expect(roleMayRead('Content Manager', 'budget')).toBe(false);
    const a = routeIntent('What claims can we use?', seedDb, { role: 'Agency User', knowledge, allowedSourceIds: allSources });
    expect(a.sources).toEqual([]);
    expect(a.answer).toMatch(/cannot read/);
    expect(a.answer).not.toContain(knowledge.claims[0].wording);
  });

  it('answers B2B brands on accounts and B2C brands on products', () => {
    const edb = knowledge.models;
    const a = routeIntent('show me accounts and products', seedDb, { role: 'CMO', knowledge, allowedSourceIds: allSources });
    const b2bOnly = edb.find((m) => m.businessModel === 'B2B');
    if (b2bOnly) expect(a.answer.split('Products:')[1] ?? '').not.toContain(`${seedDb.brands.find((b) => b.id === b2bOnly.brandId)?.name} —`);
    expect(a.answer).toMatch(/Accounts and pipeline/);
  });

  it('narrows to the scope switcher, and never widens past what is held', () => {
    const brand = bmDb.brands.find((b) => b.id !== heldBrand) as SeedDB['brands'][number];
    const outside = routeIntent('What is launching this month?', bmDb, { role: 'Brand Manager', knowledge, allowedSourceIds: allSources, scope: { brandId: brand.id } });
    expect(outside.sources).toEqual([]);
    expect(outside.answer).toContain(`The scope switcher is on ${brand.name}, which you do not hold`);
    expect(reachLabel(assistantAccess(bmDb, 'Brand Manager', undefined, { brandId: brand.id }), bmDb.brands)).toMatch(/do not hold/);

    const scoped = assistantView(seedDb, knowledge, assistantAccess(seedDb, 'CMO', undefined, { brandId: brand.id }), new Set(allSources));
    expect(scoped.db.campaigns.every((c) => c.brandId === brand.id)).toBe(true);
    expect(scoped.db.brands.map((b) => b.id)).toEqual([brand.id]);
  });

  it('states the reach the panel shows', () => {
    expect(reachLabel(assistantAccess(seedDb, 'CMO'), seedDb.brands)).toBe('Answers cover every brand.');
    const name = seedDb.brands.find((b) => b.id === heldBrand)?.name as string;
    expect(reachLabel(assistantAccess(bmDb, 'Brand Manager'), bmDb.brands)).toBe(`Answers cover ${name}.`);
  });

  it('fails closed for a role nobody holds', () => {
    const empty = { ...seedDb, stakeholders: seedDb.stakeholders.filter((s) => s.role !== 'Campaign Manager' && s.role !== 'Agency User') };
    for (const role of ['Campaign Manager', 'Agency User'] as AppRole[]) {
      const view = assistantView(empty, knowledge, assistantAccess(empty, role), new Set(allSources));
      expect(view.db.campaigns).toEqual([]);
      expect(view.db.budgets).toEqual([]);
      expect(view.db.brands).toEqual([]);
    }
  });

  it('shows the matrix as counts, with no figure', () => {
    const rows = accessMatrix(seedDb, getAiContextSeed(pack).sources);
    const row = (role: AppRole) => rows.find((r) => r.id === role);
    expect(row('Agency User')?.budgetLines).toBe(0);
    expect(row('Content Manager')?.budgetLines).toBe(0);
    expect(row('CMO')?.budgetLines).toBe(seedDb.campaigns.length);
    expect(JSON.stringify(rows)).not.toMatch(MONEY);
    expect(BUDGET_LINE_ROLES).not.toContain('Content Manager');
    expect(BUDGET_LINE_ROLES).not.toContain('Agency User');
  });
});

describe('sanitizeHealth', () => {
  const health = {
    campaignId: 'C1', rag: 'red' as const, scheduleProgress: 0.5, budgetBurn: 0.9, kpiAttainment: 0.4, blockedActivities: 0,
    reasons: ['Budget burn 90% is far ahead of schedule 50%', 'KPI attainment 40% lags schedule 50%', '2 blocked activities'],
  };

  it('keeps the label and removes the figures without naming the leg', () => {
    const v = sanitizeHealth(health, { budget: false, kpi: false });
    expect(v.rag).toBe('red');
    expect(v.budgetBurn).toBeNull();
    expect(v.kpiAttainment).toBeNull();
    expect(v.reasons).toEqual(['2 blocked activities', 'One reason is withheld for your role']);
    expect(v.reasons.join()).not.toMatch(/budget/i);
  });

  it('does not say "on budget" to someone who may not know', () => {
    expect(sanitizeHealth({ ...health, reasons: ['On budget, on schedule'] }, { budget: false, kpi: true }).reasons).toEqual(['On schedule']);
  });

  it('leaves a cleared identity\'s view alone', () => {
    const v = sanitizeHealth(health, { budget: true, kpi: true });
    expect(v.reasons).toEqual(health.reasons);
    expect(v.budgetInReasons).toBe(true);
  });
});

describe('X2 through the mounted panel and page', () => {
  const db = getSeedDB();
  const seed = getAiContextSeed();
  const knowledge = getAssistantKnowledge();

  const view = {} as {
    sources: ContextSource[];
    reviews: OutputReview[];
    flags: FlaggedAnswer[];
    setRole: (role: AppRole) => void;
    updateReview: (id: string, patch: Partial<OutputReview>) => void;
  };

  function Probe() {
    view.sources = useCollection<ContextSource>(AI_CONTEXT_COLLECTIONS.sources, seed.sources).records;
    const reviews = useCollection<OutputReview>(AI_CONTEXT_COLLECTIONS.reviews, seed.reviews);
    view.reviews = reviews.records;
    view.updateReview = reviews.updateIn;
    view.flags = useCollection<FlaggedAnswer>(AI_CONTEXT_COLLECTIONS.flags, seed.flags).records;
    return null;
  }

  function RoleSwitch() {
    const { setRole } = useRoleForTest();
    view.setRole = setRole;
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children?: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children ?? null;
  }

  const mount = (role: AppRole, tab: string | null, scope: Scope = {}, path = '/dashboard') => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [tab ? `/ai-context?tab=${tab}` : path] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null,
          h(ScopeTo, { scope }),
          tab ? h(AiContextPage) : null,
          h(CopilotPanel),
          h(Probe),
          h(RoleSwitch),
        )))),
      ) as never,
    );
  };

  const openPanel = () => fireEvent.click(screen.getByRole('button', { name: 'Ask MarCom copilot' }));
  const askPanel = (text: string) => {
    fireEvent.change(screen.getByLabelText('Ask the MarCom copilot a question'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Send question' }));
  };
  const log = () => within(screen.getByRole('log'));
  const copyButtons = () => log().getAllByRole('button', { name: 'Copy into asset' });
  const lastCopy = () => copyButtons().at(-1) as HTMLButtonElement;
  const freshReview = () => view.reviews.find((r) => !seed.reviews.some((x) => x.id === r.id)) as OutputReview;
  const freshFlag = () => view.flags.find((f) => !seed.flags.some((x) => x.id === f.id)) as FlaggedAnswer;
  const rowOf = (list: string, id: string) =>
    screen.getAllByTestId(`aicontext.${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;

  const writeText = vi.fn(async () => undefined);

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
    writeText.mockClear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the active scope in the header, four governed tiles and each tab', () => {
    mount('CMO', 'sources', { brandId: db.brands[0].id });
    expect(screen.getByText(new RegExp(`Scope: ${db.brands[0].name}`))).toBeInTheDocument();
    expect(screen.getAllByTestId('governed-tile')).toHaveLength(4);
    for (const name of [/Sources/, /Output review/, /Confidence flags/, /Access/]) {
      expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    }
  });

  it('opens the queue from the link the panel gives', () => {
    mount('CMO', 'review');
    expect(screen.getByRole('tab', { name: /Output review/ })).toHaveAttribute('data-state', 'active');
    expect(screen.getAllByTestId('aicontext.reviews-row').length).toBeGreaterThan(0);
  });

  describe('FR-X2.01', () => {
    const claim = knowledge.claims.find((c) => isSelectableClaim(c)) as (typeof knowledge.claims)[number];

    /* AIC-001: Claim library's removal is now held for approval, so the panel keeps
       answering from it (it used to go off at once). An ungoverned source still does. */
    it('keeps reading a governed source while its removal waits, and stops reading any other at once', () => {
      /* The Platform Admin still edits the list (XC-020) and reads claims through the panel. */
      mount('Platform Admin', 'sources');
      openPanel();
      askPanel('What claims can we use?');
      expect(log().getByText(new RegExp(claim.wording.slice(0, 30)))).toBeInTheDocument();

      fireEvent.click(within(rowOf('sources', 'claims')).getByRole('button', { name: /Remove/ }));
      expect(screen.getByText(/must approve this first\. Until they do, the assistant keeps reading it\./)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Remove from list' }));
      expect(screen.getAllByText('Say why it is coming off the list.').length).toBeGreaterThan(0);
      expect(view.sources.find((s) => s.id === 'claims')?.status).toBe('On list');

      const note = screen.getByLabelText('Why is it coming off?');
      fireEvent.change(note, { target: { value: 'Audit found stale proof' } });
      fireEvent.click(screen.getByRole('button', { name: 'Remove from list' }));
      expect(view.sources.find((s) => s.id === 'claims')).toMatchObject({ status: 'Awaiting approval', removal: { note: 'Audit found stale proof' } });
      expect(rowOf('sources', 'claims')).toHaveTextContent(REMOVAL_AWAITING_LABEL);
      /* The person who asked cannot approve it. */
      expect(within(rowOf('sources', 'claims')).queryByRole('button', { name: /Approve/ })).toBeNull();

      askPanel('What claims can we use today?');
      expect(log().getAllByText(new RegExp(claim.wording.slice(0, 30))).length).toBeGreaterThan(1);

      fireEvent.click(within(rowOf('sources', 'playbooks')).getByRole('button', { name: /Remove/ }));
      fireEvent.change(screen.getByLabelText('Why is it coming off?'), { target: { value: 'Being rewritten' } });
      fireEvent.click(screen.getByRole('button', { name: 'Remove from list' }));
      expect(view.sources.find((s) => s.id === 'playbooks')).toMatchObject({ status: 'Off list', note: 'Being rewritten' });

      askPanel('show me the playbooks');
      const lastAnswer = log().getAllByText(/not on the assistant's source list/).at(-1) as HTMLElement;
      expect(lastAnswer).toHaveTextContent('Approved playbooks');
      expect(log().getAllByText(NO_SOURCE_LABEL).length).toBeGreaterThan(0);
    });

    it('takes a governed source off only once the Legal/Compliance Reviewer and the Platform Admin approve (AIC-001)', () => {
      mount(DATA_GOVERNANCE_ROLE, 'sources');
      act(() => view.setRole(AI_PRODUCT_OWNER_ROLE));
      fireEvent.click(within(rowOf('sources', 'claims')).getByRole('button', { name: /Remove/ }));
      fireEvent.change(screen.getByLabelText('Why is it coming off?'), { target: { value: 'Audit found stale proof' } });
      fireEvent.click(screen.getByRole('button', { name: 'Remove from list' }));

      act(() => view.setRole(DATA_GOVERNANCE_ROLE));
      fireEvent.click(within(rowOf('sources', 'claims')).getByRole('button', { name: /Approve/ }));
      expect(view.sources.find((s) => s.id === 'claims')?.status).toBe('Awaiting approval');
      expect(rowOf('sources', 'claims')).toHaveTextContent('Waits for the Platform Admin');
      expect(within(rowOf('sources', 'claims')).queryByRole('button', { name: /Approve/ })).toBeNull();
    });

    it('offers the list only to the role that edits it, and approval only to governance', () => {
      mount('CMO', 'sources');
      expect(within(rowOf('sources', 'claims')).queryByRole('button', { name: /Remove/ })).toBeNull();
      expect(within(rowOf('sources', 'consumer-data')).queryByRole('button', { name: /Approve/ })).toBeNull();
      cleanup();

      mount(AI_PRODUCT_OWNER_ROLE, 'sources');
      expect(within(rowOf('sources', 'consumer-data')).queryByRole('button', { name: /Approve/ })).toBeNull();
      expect(within(rowOf('sources', 'personas')).getByRole('button', { name: /Ask to list/ })).toBeInTheDocument();
      cleanup();

      mount(DATA_GOVERNANCE_ROLE, 'sources');
      expect(within(rowOf('sources', 'claims')).queryByRole('button', { name: /Remove/ })).toBeNull();
      fireEvent.click(within(rowOf('sources', 'consumer-data')).getByRole('button', { name: /Approve/ }));
      expect(view.sources.find((s) => s.id === 'consumer-data')?.status).toBe('On list');
    });

    it('takes a listing through request and approval before the panel reads it', () => {
      mount(AI_PRODUCT_OWNER_ROLE, 'sources');
      fireEvent.click(within(rowOf('sources', 'personas')).getByRole('button', { name: /Ask to list/ }));
      fireEvent.change(screen.getByLabelText('Why is it needed?'), { target: { value: 'Persona masking confirmed' } });
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ask to list' }));
      expect(view.sources.find((s) => s.id === 'personas')?.status).toBe('Awaiting approval');
      openPanel();
      askPanel('show me accounts and products');
      expect(screen.getByRole('log')).not.toHaveTextContent('Personas:');
      cleanup();

      mount(DATA_GOVERNANCE_ROLE, 'sources');
      fireEvent.click(within(rowOf('sources', 'personas')).getByRole('button', { name: /Approve/ }));
      cleanup();

      mount('CMO', null);
      openPanel();
      askPanel('show me accounts and products');
      expect(screen.getByRole('log')).toHaveTextContent('Personas:');
    });
  });

  describe('FR-X2.02', () => {
    it('labels an answer with no source, and links the sources of one that has them', () => {
      mount('CMO', null);
      openPanel();
      askPanel('zzz nothing matches this');
      expect(log().getByText(NO_SOURCE_LABEL)).toBeInTheDocument();
      expect(log().queryByText('Sources')).toBeNull();

      askPanel('What is launching this month?');
      expect(log().getByText('Sources')).toBeInTheDocument();
      expect(log().getByRole('link', { name: 'Campaign records' })).toHaveAttribute('href', '/campaigns');
      expect(log().getByRole('link', { name: /Unified calendar/ })).toHaveAttribute('href', '/calendar');
      expect(log().getAllByText(NO_SOURCE_LABEL)).toHaveLength(1);
    });
  });

  describe('FR-X2.03', () => {
    it('blocks a claim output until a reviewer approves that text, then copies it', async () => {
      mount('Content Manager', null);
      openPanel();
      askPanel('What claims can we use?');
      expect(lastCopy()).toBeDisabled();
      expect(log().getByText(/Awaiting review\. This output touches claims/)).toBeInTheDocument();
      fireEvent.click(lastCopy());
      expect(writeText).not.toHaveBeenCalled();

      const queued = freshReview();
      expect(queued).toMatchObject({ status: 'Awaiting review', topics: ['claims'], requestedByRole: 'Content Manager', query: 'What claims can we use?' });
      cleanup();

      mount(DATA_GOVERNANCE_ROLE, 'review');
      fireEvent.click(within(rowOf('reviews', queued.id)).getByRole('button', { name: /Approve/ }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
      expect(view.reviews.find((r) => r.id === queued.id)).toMatchObject({ status: 'Approved' });
      cleanup();

      mount('Content Manager', null);
      openPanel();
      askPanel('What claims can we use?');
      expect(view.reviews.filter((r) => r.fingerprint === queued.fingerprint)).toHaveLength(1);
      expect(lastCopy()).toBeEnabled();
      await act(async () => {
        fireEvent.click(lastCopy());
      });
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(view.reviews.find((r) => r.id === queued.id)?.copiedAt).not.toBe('');
    });

    it('lets nobody clear their own output, and an approval reaches the open panel live', () => {
      mount('CMO', 'review');
      openPanel();
      askPanel('What claims can we use?');
      const queued = freshReview();
      expect(lastCopy()).toBeDisabled();
      expect(within(rowOf('reviews', queued.id)).getByText(/another reviewer/)).toBeInTheDocument();
      expect(within(rowOf('reviews', queued.id)).queryByRole('button', { name: /Approve/ })).toBeNull();

      const decided = decideOutput(queued, 'Approved', '', assistantAccess(db, DATA_GOVERNANCE_ROLE));
      act(() => view.updateReview(queued.id, decided.patch as Partial<OutputReview>));
      expect(lastCopy()).toBeEnabled();
    });

    it('keeps a rejected output blocked and shows why', () => {
      mount('Content Manager', null);
      openPanel();
      askPanel('What claims can we use?');
      const queued = freshReview();
      cleanup();

      mount(DATA_GOVERNANCE_ROLE, 'review');
      fireEvent.click(within(rowOf('reviews', queued.id)).getByRole('button', { name: /Reject/ }));
      const dialog = within(screen.getByRole('dialog'));
      fireEvent.click(dialog.getByRole('button', { name: 'Reject' }));
      expect(dialog.getAllByText('Say what is wrong with this output.').length).toBeGreaterThan(0);
      expect(view.reviews.find((r) => r.id === queued.id)?.status).toBe('Awaiting review');
      fireEvent.change(dialog.getByLabelText('What is wrong with it?'), { target: { value: 'Market not covered' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Reject' }));
      cleanup();

      mount('Content Manager', null);
      openPanel();
      askPanel('What claims can we use?');
      expect(lastCopy()).toBeDisabled();
      expect(log().getByText(/Rejected by the reviewer: Market not covered/)).toBeInTheDocument();
    });

    it('queues a budget output and copies an ordinary one straight away', async () => {
      mount('CMO', null);
      openPanel();
      askPanel('budget status');
      expect(lastCopy()).toBeDisabled();
      expect(freshReview()).toMatchObject({ topics: ['budget'], status: 'Awaiting review' });

      askPanel('What is the definition of pipeline created?');
      expect(lastCopy()).toBeEnabled();
      await act(async () => {
        fireEvent.click(lastCopy());
      });
      expect(writeText).toHaveBeenCalledTimes(1);
    });

    it('masks a budget output from legal, in the row, in search and in the export', () => {
      const budget = seed.reviews.find((r) => r.topics.includes('budget')) as OutputReview;
      mount(DATA_GOVERNANCE_ROLE, 'review');
      const row = rowOf('reviews', budget.id);
      expect(row).not.toHaveTextContent(budget.output);
      expect(within(row).getByText(MASKED_LABEL)).toBeInTheDocument();
      expect(within(row).queryByRole('button', { name: /Approve/ })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }));
      const rows = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
      expect(JSON.stringify(rows)).not.toContain(budget.output);
      expect(rows.some((r) => r.Output === MASKED_LABEL)).toBe(true);

      fireEvent.change(screen.getByLabelText('Search aicontext.reviews'), { target: { value: budget.output.split(' ').at(-1) as string } });
      expect(screen.queryAllByTestId('aicontext.reviews-row').some((r) => r.getAttribute('data-row-id') === budget.id)).toBe(false);
    });

    it('filters the queue by the active scope', () => {
      const tagged = seed.reviews.find((r) => r.brandIds.length > 0) as OutputReview;
      const other = db.brands.find((b) => !tagged.brandIds.includes(b.id)) as SeedDB['brands'][number];
      mount('CMO', 'review', { brandId: other.id });
      expect(screen.queryAllByTestId('aicontext.reviews-row').some((r) => r.getAttribute('data-row-id') === tagged.id)).toBe(false);
    });
  });

  describe('FR-X2.04', () => {
    it('shows the flag and logs the answer once for the model owner', () => {
      mount('Content Manager', null);
      openPanel();
      const before = view.flags.length;
      askPanel('zzz nothing matches this');
      expect(log().getByText(new RegExp(CHECK_RECORD_PROMPT.slice(0, 30)))).toBeInTheDocument();
      expect(view.flags).toHaveLength(before + 1);
      expect(freshFlag()).toMatchObject({ query: 'zzz nothing matches this', ownerRole: AI_PRODUCT_OWNER_ROLE, status: 'Logged', askedByRole: 'Content Manager' });

      askPanel('zzz nothing matches this');
      expect(view.flags).toHaveLength(before + 1);
      const logged = freshFlag();
      cleanup();

      mount(AI_PRODUCT_OWNER_ROLE, 'flags');
      const row = rowOf('flags', logged.id);
      expect(row).toHaveTextContent('zzz nothing matches this');
      fireEvent.click(within(row).getByRole('button', { name: /Mark read/ }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark read' }));
      expect(view.flags.find((f) => f.id === logged.id)?.status).toBe('Read');
    });

    it('prompts a check of the source when there is one to check', () => {
      mount('CMO', null);
      openPanel();
      askPanel('What is the definition of pipeline nonsense?');
      expect(log().getByText(new RegExp(CHECK_SOURCE_PROMPT.slice(0, 30)))).toBeInTheDocument();
      expect(log().getByText('Sources')).toBeInTheDocument();
    });

    it('does not flag a confident answer', () => {
      mount('CMO', null);
      openPanel();
      const before = view.flags.length;
      askPanel('What is the definition of pipeline created?');
      expect(view.flags).toHaveLength(before);
      expect(log().queryByText(/Logged for the model owner/)).toBeNull();
    });

    it('leaves closing a flag to the model owner', () => {
      mount('CMO', 'flags');
      const logged = seed.flags.find((f) => f.status === 'Logged') as FlaggedAnswer;
      expect(within(rowOf('flags', logged.id)).queryByRole('button', { name: /Mark read/ })).toBeNull();
    });
  });

  describe('FR-X2.05', () => {
    it.each(['Agency User', 'Content Manager'] as AppRole[])('gives the %s no figure through the panel', (role) => {
      mount(role, null);
      openPanel();
      for (const q of ['budget status', 'Which campaigns are at risk and why?', 'How do I launch a product campaign?']) askPanel(q);
      expect(screen.getByRole('log')).not.toHaveTextContent(MONEY);
    });

    it('states who the answers cover', () => {
      const bm = db.stakeholders.find((s) => s.role === 'Brand Manager');
      const names = db.brands.filter((b) => bm?.brandIds.includes(b.id)).map((b) => b.name).join(', ');
      mount('Brand Manager', null);
      openPanel();
      expect(screen.getByText(new RegExp(`Answers cover ${names}`))).toBeInTheDocument();
    });

    it('refuses the record open on the page when it is outside the brands held', () => {
      const bm = db.stakeholders.find((s) => s.role === 'Brand Manager');
      const foreign = db.campaigns.find((c) => !bm?.brandIds.includes(c.brandId)) as Campaign;
      mount('Brand Manager', null, {}, `/campaigns/${foreign.id}`);
      openPanel();
      expect(screen.queryByText(foreign.name)).toBeNull();
      askPanel('What is this?');
      expect(screen.getByRole('log')).toHaveTextContent('outside your assigned brands');
      expect(screen.getByRole('log')).not.toHaveTextContent(MONEY);
    });

    it('never reaches a brand the identity does not hold, because the scope refuses it first', () => {
      const bm = db.stakeholders.find((s) => s.role === 'Brand Manager');
      const foreign = db.brands.find((b) => !bm?.brandIds.includes(b.id) && !db.org.name.includes(b.name)) as SeedDB['brands'][number];
      mount('Brand Manager', null, { brandId: foreign.id });
      openPanel();
      askPanel('budget status');
      expect(screen.queryByText(/on a brand you do not hold/)).not.toBeInTheDocument();
      expect(screen.getByRole('log')).not.toHaveTextContent(foreign.name);
    });

    it('clears the conversation when the identity changes, so a figure cannot stay on screen', () => {
      mount('CMO', null);
      openPanel();
      askPanel('budget status');
      expect(screen.getByRole('log')).toHaveTextContent(MONEY);
      act(() => view.setRole('Content Manager'));
      expect(screen.getByRole('log')).not.toHaveTextContent(MONEY);
    });

    it('shows the role matrix with no figure in it', () => {
      mount('CMO', 'access');
      const row = rowOf('access', 'Content Manager');
      expect(row).toHaveTextContent('Budget ledger');
      expect(screen.getByRole('tabpanel')).not.toHaveTextContent(MONEY);
    });
  });

  it('routes the same way for a live claim edit as for the seed', () => {
    const edited = { ...knowledge, claims: knowledge.claims.map((c, i) => (i === 0 ? { ...c, status: 'Withdrawn' as const } : c)) };
    const before = routeIntent('What claims can we use?', db, { role: 'CMO', knowledge, allowedSourceIds: [...SOURCE_IDS] });
    const after = routeIntent('What claims can we use?', db, { role: 'CMO', knowledge: edited, allowedSourceIds: [...SOURCE_IDS] });
    expect(before.answer).toContain(knowledge.claims[0].wording);
    expect(after.answer).not.toContain(knowledge.claims[0].wording);
  });

  it('types the scope the router takes', () => {
    const scope: AssistantScope = { brandId: db.brands[0].id };
    expect(assistantAccess(db, 'CMO', undefined, scope).scope).toEqual(scope);
  });
});
