/**
 * P1/P2 wave on Meridian, research and market intelligence: RES-002 (request and assign a
 * study), RES-003 (a draft needs only a name), RES-004 (no B2B research on a company that
 * sells through retailers), RES-005 (no Clear scope that changes nothing), MKT-001 (the
 * analyst named is the Market Research Analyst), MKT-002 (the associate's market edit right
 * on every tab) and MKT-004 (consumer PESTEL wording and retail sources).
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import {
  MARKET_EDITS_NOTE, MARKET_ROLE_NOTE, canEditAnalysis, canEditMarket, factorPrompt, feedProviderLabel, getMarketSeed,
} from '@/data/enterprise/market';
import {
  assertResearchLinks, buildStudyRequest, canRequestStudy, designsFor, getResearchSeed, studyAnalystFor,
  studyAssigneeOptions, studyStartBlockers, validateStudyDraftSave, validateStudyRequest,
  type ResearchStudy, type StudyRequest,
} from '@/data/enterprise/research';
import { getEnterpriseDB } from '@/data/enterprise';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import MarketIntelligencePage from '@/pages/MarketIntelligencePage';
import ResearchPage from '@/pages/ResearchPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const person = (name: string) => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name}`);
  return found;
};
const ANALYST = person('Market Research Analyst, Consumer Insights');
const COORDINATOR = person('Survey Coordinator, Consumer Insights');
const BM_HOME = person('Brand Manager, Home Care');
const SPARKLE = 'BRD-001';
const SILK = 'BRD-005';
const seed = getResearchSeed(PACK);

const mountAs = (Page: Parameters<typeof mountPage>[0], path: string, who: { id: string; role: string }, brandId?: string) => {
  localStorage.setItem('marcomm-user', who.id);
  localStorage.setItem('marcomm-scope', JSON.stringify(brandId ? { brandId } : {}));
  return mountPage(Page, path, who.role as AppRole);
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => cleanup());

describe('RES-004: research on a company that sells through retailers', () => {
  it('runs on Meridian', () => expect(activeDemoPackId()).toBe(PACK));

  it('has no buying committee, onboarding, renewal or account study, and no closed deals', () => {
    const names = seed.studies.map((s) => `${s.name} ${s.design} ${s.researchQuestion}`).join('\n');
    expect(names).not.toMatch(/buying committee|onboarding|renewal|account survey|new users/i);
    expect(seed.deals).toEqual([]);
    expect(seed.winLossRecords).toEqual([]);
    expect(JSON.stringify(seed)).not.toContain('Arden Consortium');
    expect(seed.studies.find((s) => s.id === 'RST-002')?.name).toBe('Meridian Consumer Group retailer listing outcomes');
  });

  it('reads its insights in shopper terms, and every link still resolves', () => {
    const titles = seed.insights.map((i) => i.title);
    expect(titles).toContain('Shoppers switch to the big pack when the per-wash price is on shelf');
    for (const b2b of ['Buying committees want proof of value before they will discuss price', 'New users stall at the first configuration step',
      'A visible exit plan makes the yes easier', 'Losses trace to late proposals and no named delivery lead']) {
      expect(titles).not.toContain(b2b);
    }
    expect(seed.readouts.find((r) => r.id === 'RDO-001')?.items.map((i) => i.summary)).not.toContain('Buying committees want proof of value before they will discuss price');
    expect(assertResearchLinks(seed, getPackDB(PACK), getEnterpriseDB(PACK))).toEqual([]);
    for (const e of seed.excerpts) expect(e.start).toBeGreaterThanOrEqual(0);
  });

  it('offers no B2B study design for the mixed Sparkle Dish', () => {
    expect(designsFor('interview', 'mixed')).not.toContain('Buying committee interview');
    expect(designsFor('survey', 'mixed')).not.toContain('Account survey');
    expect(designsFor('win-loss', 'mixed')).toEqual([]);
    /* Another company keeps its B2B designs. */
    expect(designsFor('interview', 'mixed', 'itservices')).toContain('Buying committee interview');
    expect(getResearchSeed('itservices').deals.length).toBeGreaterThan(0);
  });

  it('the page shows no Win-loss tab', () => {
    mountAs(ResearchPage, '/research', ANALYST);
    expect(screen.getByRole('tab', { name: 'Studies' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Win-loss' })).toBeNull();
  });
});

describe('RES-003: Save draft needs only a name', () => {
  it('the save check asks for a name and nothing else; starting still needs the sample', () => {
    expect(validateStudyDraftSave({ name: 'Silk Hair salon shopper diary, Brazil' })).toEqual({});
    expect(validateStudyDraftSave({ name: ' ' })).toEqual({ name: 'Name the study.' });
    expect(studyStartBlockers({ goalId: '', segmentIds: [], sampleDefinition: '' }, [], [])).toContain('a sample definition');
  });

  it('as Market Research Analyst, Save draft with only a name stores a draft', () => {
    storeRows('research.studies', seed.studies);
    mountAs(ResearchPage, '/research', ANALYST);
    const drafts = () => storedRows<ResearchStudy>('research.studies').filter((s) => s.status === 'Draft').length;
    const before = drafts();
    fireEvent.click(screen.getAllByRole('button', { name: 'New study' })[0]);
    fireEvent.change(screen.getByLabelText('Study name'), { target: { value: 'Silk Hair salon shopper diary, Brazil' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(screen.queryByText('Define the sample.')).toBeNull();
    expect(drafts()).toBe(before + 1);
    expect(storedRows<ResearchStudy>('research.studies').some((s) => s.name === 'Silk Hair salon shopper diary, Brazil' && s.sampleDefinition === '')).toBe(true);
  });
});

describe('RES-002: request a study, and assign one', () => {
  it('a Brand Manager requests; the request lands with the Market Research Analyst', () => {
    expect(canRequestStudy('Brand Manager')).toBe(true);
    expect(canRequestStudy('Market Research Analyst' as AppRole)).toBe(false);
    expect(studyAnalystFor(SILK, people)?.id).toBe(ANALYST.id);
    /* Nobody in insights holds Sparkle Dish, so the team's analyst still takes it. */
    expect(studyAnalystFor(SPARKLE, people)?.id).toBe(ANALYST.id);
    const draft = { brandId: SPARKLE, question: 'Does the 2+1 pack lift repeat in India?', dueDate: '2026-12-15' };
    expect(validateStudyRequest(draft, people)).toEqual({});
    expect(validateStudyRequest({ ...draft, question: '' }, people).question).toBe('State the question the study should answer.');
    expect(buildStudyRequest(draft, BM_HOME.id, people, DEMO_NOW_ISO)).toMatchObject({ analystStakeholderId: ANALYST.id, status: 'Open', requestedBy: BM_HOME.id });
  });

  it('as Brand Manager, Home Care "Request a study" creates a request listed for the Market Research Analyst', () => {
    mountAs(ResearchPage, '/research', BM_HOME);
    fireEvent.click(screen.getByRole('button', { name: 'Request a study' }));
    /* Report R19 (merged) seats Brightwash beside Sparkle Dish on this Brand Manager, so the
       dialog no longer presets the one brand: the requester picks Sparkle Dish. */
    fireEvent.keyDown(screen.getByLabelText('Brand'), { key: 'Enter' });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Sparkle Dish', 'Brightwash']);
    fireEvent.click(screen.getByRole('option', { name: 'Sparkle Dish' }));
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Does the 2+1 pack lift repeat in India?' } });
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-12-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    const [request] = storedRows<StudyRequest>('research.requests');
    expect(request).toMatchObject({ brandId: SPARKLE, requestedBy: BM_HOME.id, analystStakeholderId: ANALYST.id, status: 'Open' });
    cleanup();

    mountAs(ResearchPage, '/research', ANALYST);
    const list = screen.getByTestId('study-requests');
    expect(within(list).getByText('Does the 2+1 pack lift repeat in India?')).toBeInTheDocument();
    expect(within(list).getByText(/from Brand Manager, Home Care/)).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Plan study' })).toBeInTheDocument();
  });

  it('a study assigned to the Survey Coordinator reads "Assigned to Survey Coordinator, Consumer Insights"', () => {
    expect(studyAssigneeOptions(SILK, people).map((p) => p.name)).toEqual(
      expect.arrayContaining(['Survey Coordinator, Consumer Insights', 'Junior Analyst, Consumer Insights']),
    );
    /* As the analyst, in Silk Hair: New study, Assign to the coordinator, Save draft. */
    mountAs(ResearchPage, '/research', ANALYST, SILK);
    fireEvent.click(screen.getAllByRole('button', { name: 'New study' })[0]);
    fireEvent.change(screen.getByLabelText('Study name'), { target: { value: 'Silk Hair repair shelf read, India' } });
    const assign = screen.getByLabelText('Assign to');
    fireEvent.click(assign);
    fireEvent.click(screen.getByRole('option', { name: 'Survey Coordinator, Consumer Insights' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const saved = storedRows<ResearchStudy>('research.studies').find((s) => s.name === 'Silk Hair repair shelf read, India');
    expect(saved?.assigneeStakeholderId).toBe(COORDINATOR.id);
    expect(screen.getByText('Assigned to Survey Coordinator, Consumer Insights')).toBeInTheDocument();
  });
});

describe('RES-005: no Clear scope when the scope is already all the role holds', () => {
  it('as Customer Success Manager the survey empty state has no Clear scope', () => {
    const csm = person('Customer Success Manager, Distributor Accounts');
    mountAs(ResearchPage, '/research?tab=surveys', csm);
    expect(screen.getByText('No surveys for Sparkle Dish yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear scope' })).toBeNull();
  });
});

describe('MKT-001, MKT-002, MKT-004 on Meridian market intelligence', () => {
  it('MKT-001: the analyst named is the Market Research Analyst', () => {
    expect(MARKET_ROLE_NOTE).toBe('Analyst is the Market Research Analyst, with the Junior Analyst; strategy lead is the CMO.');
    expect(MARKET_EDITS_NOTE).toBe('The Market Research Analyst edits these entries.');
    mountAs(MarketIntelligencePage, '/market?tab=refinement', person('Junior Analyst, Consumer Insights'));
    expect(screen.getByText(/Analyst is the Market Research Analyst, with the Junior Analyst; strategy lead is the CMO\./)).toBeInTheDocument();
    expect(screen.getByText(/The Market Research Analyst proposes and the CMO approves\./)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Analyst is Campaign Manager');
  });

  it('MKT-002: the Product Marketing Associate adds PESTEL entries and proposes a figure', () => {
    const pma = person('Product Marketing Associate, Beauty & Personal Care');
    expect(canEditAnalysis(pma.role as AppRole)).toBe(true);
    expect(canEditMarket(pma.role as AppRole)).toBe(true);
    mountAs(MarketIntelligencePage, '/market?tab=analysis', pma);
    expect(screen.getAllByRole('button', { name: /^Add political entry$/ }).length).toBeGreaterThan(0);
    cleanup();
    mountAs(MarketIntelligencePage, '/market?tab=refinement', pma);
    expect(screen.getAllByRole('button', { name: 'Propose a figure' }).length).toBeGreaterThan(0);
  });

  it('MKT-004: PESTEL holds none of the B2B lines, and the sources are retail ones', () => {
    const text = getMarketSeed(PACK).analysis.map((e) => e.text).join('\n');
    expect(text).not.toMatch(/Buying committees|Capital budgets|procurement/i);
    expect(factorPrompt('Political', 'mixed')).toBe('Policy that changes what consumers can buy or be told.');
    expect(factorPrompt('Social', 'mixed')).toBe('Shopper habits and household change in the category.');
    expect(getBrandMarketSeed(PACK).sources.map((s) => s.name)).toContain('Retail audit estimate');
    expect(getBrandMarketSeed(PACK).sources.map((s) => s.name)).not.toContain('Field sales estimate');
    expect(feedProviderLabel('Klue')).toBe('Retail measurement panel (fictional)');
    expect(getMarketSeed(PACK).feedSources.map((s) => s.name).join(' ')).not.toMatch(/Klue|Crayon/);
    /* Another company keeps its B2B wording and sources. */
    expect(getBrandMarketSeed('itservices').sources.map((s) => s.name)).toContain('Field sales estimate');
    expect(feedProviderLabel('Klue', 'itservices')).toBe('Klue');
  });
});
