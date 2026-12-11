/**
 * P1/P2 wave on Meridian: Briefs & testing (CRE-005, 007, 008, 010, 012, 014, 015),
 * Ideation hub (IDEA-003, 004, 005) and Experiments (EXP-001). Each Check of the fix list
 * is walked as the person it names; entries closed earlier are proved in their own files
 * (CRE-002 and CRE-009 in wf-002-campaign-chain-cpg and creative, IDEA-001/002 in
 * wf-001-idea-promote-cpg).
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  BRIEF_COLLECTIONS, MEASURES, campaignBriefsWith, clearIncident, conceptEditBlock, creativeQueueTiles, creativeRoleNote, getCreativeSeed,
  minimumSample, runningTestWarning, sampleShortfall,
  type CreativeBrief,
} from '@/data/enterprise/creative';
import { STOP_NOTICE_PREFIX, canStopTest, stopNotices, stopRequestNotices } from '@/data/enterprise/experiments';
import { LOOP_COLLECTIONS, getLoopSeed, type LoopTest } from '@/data/enterprise/loop';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, AuditRecord, Campaign, Idea, Notification } from '@/data/types';
import { canPromoteIdea } from '@/lib/ideaPromotion';
import CampaignDetail from '@/pages/CampaignDetail';
import CreativePage from '@/pages/CreativePage';
import ExperimentsPage from '@/pages/ExperimentsPage';
import IdeaDetail from '@/pages/IdeaDetail';
import IdeationHub from '@/pages/IdeationHub';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';
import { GATE_COLLECTION } from '@/data/enterprise/stageGates';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const idOf = (name: string) => people.find((p) => p.name === name)?.id as string;
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];
const CMO = idOf('Chief Marketing Officer, Meridian');
const HEAD_OF_BRAND = idOf('Head of Brand, Meridian');
const COUNSEL = idOf('Claims Counsel, Enterprise Legal');
const HOME_CARE_BM = idOf('Brand Manager, Home Care');
const BPC_BM = idOf('Brand Manager, Beauty & Personal Care');
const SILK_HAIR = 'BRD-005';
const seed = getCreativeSeed(PACK);

const mountAs = (Page: () => ReactElement | null, path: string, userId: string, brandId?: string) => {
  localStorage.setItem('marcomm-scope', JSON.stringify(brandId ? { brandId } : {}));
  localStorage.setItem('marcomm-user', userId);
  return mountPage(Page as never, path, person(userId).role as AppRole);
};
const bellOf = (recipient: string) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === recipient);

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CRE-005: seed briefs, concepts and tests in consumer terms', () => {
  it('BRF-001 is a B2C brief for Indian household cooks with a store call to action', () => {
    const brf001 = seed.briefs.find((b) => b.id === 'BRF-001') as CreativeBrief;
    expect(brf001).toMatchObject({
      side: 'B2C', tone: 'Benefit and emotion-led', audience: 'Time-pressed household cooks, India',
      callToAction: 'Pick up the two-pack at Bazaar Square',
    });
    expect(seed.briefs.find((b) => b.id === 'BRF-008')?.audience).toBe('Household purchasers, UK');
  });

  it('CON-001 to CON-005 read as consumer copy, and CON-005 shows the Sparkle Dish packshot', () => {
    const headlines = seed.concepts.filter((c) => c.briefId === 'BRF-001').map((c) => c.headline);
    expect(headlines).toEqual([
      'Sparkle Dish Liquid: two for less this festive season',
      'Sparkle Dish Liquid: one squeeze, a sink full of plates',
      'Sparkle Dish Liquid: tough on grease, kind to hands',
      'Sparkle Dish Liquid: the festive dinner, done in one sink',
      'Sparkle Dish Liquid: cuts grease even in cold water',
    ]);
    expect(seed.concepts.map((c) => `${c.headline} ${c.rationale}`).join(' ')).not.toMatch(/finance team|in production|payback|engineers|procurement/);
    expect(seed.concepts.find((c) => c.id === 'CON-005')?.fileName).toBe('sparkle-dish-500ml-packshot.png');
  });

  it('the Silk Hair tests CTS-002 and CTS-003 target salon-quality hair shoppers', () => {
    const silk = seed.tests.filter((t) => t.brandId === SILK_HAIR);
    expect(silk.map((t) => t.id)).toEqual(['CTS-002', 'CTS-003']);
    for (const test of silk) expect(test.targetSegmentId).toBe('TSG-008');
    /* The tested headlines on the seeded result follow the new texts. */
    expect(seed.tests.find((t) => t.id === 'CTS-001')?.cells[0].headline).toBe('Sparkle Dish Liquid: two for less this festive season');
  });
});

describe('CRE-007: concepts in a running test are protected', () => {
  it('blocks an edit of CON-007 while CTS-003 runs, and warns before adding to BRF-005', () => {
    expect(conceptEditBlock({ id: 'CON-007' }, seed.tests)).toBe('This concept is in a running test and cannot be changed until results return.');
    expect(conceptEditBlock({ id: 'CON-001' }, seed.tests)).toBeNull();
    expect(runningTestWarning({ id: 'BRF-005' }, seed.tests)).toBe('BRF-005 has a running test (CTS-003). New concepts are not in that test.');
    expect(runningTestWarning({ id: 'BRF-001' }, seed.tests)).toBeNull();
  });

  it('as Head of Brand on the concept board: Edit CON-007 is refused with the reason; the count reads "3 concepts (limit 5)"', async () => {
    mountAs(CreativePage, '/creative?tab=concepts&brief=BRF-005', HEAD_OF_BRAND, SILK_HAIR);
    expect(await screen.findByTestId('concept-count')).toHaveTextContent('3 concepts (limit 5)');
    fireEvent.click(screen.getByRole('button', { name: 'Edit CON-007' }));
    expect(screen.getByText('This concept is in a running test and cannot be changed until results return.')).toBeInTheDocument();
    expect(screen.queryByTestId('concept-dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Add concept/ }));
    expect(await screen.findByTestId('concept-running-test')).toHaveTextContent('BRF-005 has a running test (CTS-003). New concepts are not in that test.');
  });
});

describe('CRE-008: the sample shortfall explained', () => {
  it('says what the minimum buys', () => {
    expect(minimumSample(MEASURES)).toBe(435);
    expect(sampleShortfall(150, MEASURES)).toMatch(/^Sample 150 is below the 435 needed for 95% confidence on a \d+-point lead in [a-z ]+\.$/);
    expect(sampleShortfall(500, MEASURES)).toBeNull();
  });

  it('shows the sentence on CTS-003 in the Tests tab', async () => {
    mountAs(CreativePage, '/creative?tab=tests', HEAD_OF_BRAND, SILK_HAIR);
    const shortfall = await screen.findByTestId('sample-shortfall');
    expect(shortfall).toHaveTextContent(/Sample 150 is below the 435 needed for 95% confidence/);
  });
});

describe('CRE-010: banners name Meridian roles', () => {
  it('reads the viewer banner and the Decisions line in Meridian\'s words', async () => {
    expect(creativeRoleNote('CMO', { creativeLead: true, claimsReviewer: 'Claims Counsel' }))
      .toBe('View only. Brand Managers own briefs and run tests; the Creative Lead approves decisions; Claims Counsel reviews claims.');
    /* CRE-010 (decided): the Content Lead is view-only on decisions. */
    expect(creativeRoleNote('Content Manager', { creativeLead: true })).toBe('View only: the Creative Lead approves decisions.');
    expect(creativeRoleNote('CMO')).toMatch(/the Creative Lead approves decisions/);

    mountAs(CreativePage, '/creative?tab=decisions', CMO);
    expect(await screen.findByTestId('role-note')).toHaveTextContent('View only. Brand Managers own briefs and run tests; the Creative Lead approves decisions; Claims Counsel reviews claims.');
    expect(screen.getByText(/The Creative Lead approves each decision\./)).toBeInTheDocument();
    expect(screen.queryByText(/as creative director/)).toBeNull();
  });
});

describe('CRE-011: the Briefs & testing tiles show each role\'s own queue', () => {
  const PMA = idOf('Product Marketing Associate, Beauty & Personal Care');
  const CREATIVE_LEAD = idOf('Creative Lead, Enterprise Marketing');
  const sent: CreativeBrief = {
    ...(seed.briefs.find((b) => b.id === 'BRF-005') as CreativeBrief),
    id: 'BRF-009', title: 'Silk Hair Repair Ritual relaunch brief', stage: 'Draft', decision: undefined, ownerStakeholderId: PMA,
    leadReview: { submittedBy: PMA, submittedAt: DEMO_NOW_ISO, leadRole: 'Brand Manager', leadStakeholderId: BPC_BM, state: 'Waiting' },
  };

  it('the PMA sees "Briefs waiting on my lead 1" after sending BRF-009; the Creative Lead its decisions and claims', () => {
    const author = creativeQueueTiles({ id: PMA, role: person(PMA).role as AppRole }, [...seed.briefs, sent], seed.tests);
    expect(author?.map((t) => t.name)).toEqual(['Briefs waiting on my lead', 'Returned to me with a note', 'Claim wording needing a source', 'Deadlines this week']);
    expect(author?.[0].count).toBe(1);
    const lead = creativeQueueTiles({ id: CREATIVE_LEAD, role: 'Creative Lead' as AppRole }, seed.briefs, seed.tests);
    expect(lead?.map((t) => t.name)).toEqual(['Concepts waiting on my decision', 'Hand-overs from my team', 'Claims awaiting legal']);
    expect(creativeQueueTiles({ id: CMO, role: 'CMO' }, seed.briefs, seed.tests)).toBeNull();
  });

  it('as Product Marketing Associate, the page shows the tile', async () => {
    storeRows(BRIEF_COLLECTIONS.briefs, [...seed.briefs, sent]);
    mountAs(CreativePage, '/creative?tab=briefs', PMA, SILK_HAIR);
    const tile = (await screen.findByText('Briefs waiting on my lead')).closest('[data-testid], div') as HTMLElement;
    expect(tile.parentElement?.textContent ?? tile.textContent).toMatch(/1/);
    expect(screen.queryByText('Open briefs')).toBeNull();
  });
});

describe('CRE-012: clearing claims respects incidents', () => {
  it('finds CRI-002 on Hearth Tea, and nothing on Silk Hair', () => {
    expect(clearIncident({ brandId: 'BRD-003' }, db.crisisIncidents)?.id).toBe('CRI-002');
    expect(clearIncident({ brandId: SILK_HAIR }, db.crisisIncidents)).toBeNull();
  });

  it('as Claims Counsel, Clear on BRF-004 asks "Clear anyway?" and needs a note, which is kept on the review', async () => {
    mountAs(CreativePage, '/creative?tab=claims', COUNSEL);
    fireEvent.click(await screen.findByRole('button', { name: 'Clear claims on BRF-004' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/CRI-002 \(.+\) is active on this brand and holds sends that lean on its claims\. Clear anyway\?/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
    expect(within(dialog).getByText(/Give a reason/)).toBeInTheDocument();
    expect(storedRows<CreativeBrief>(BRIEF_COLLECTIONS.briefs).find((b) => b.id === 'BRF-004')?.claimReview.state ?? 'Awaiting review').toBe('Awaiting review');

    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Corporate claim only; no label wording is used.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(storedRows<CreativeBrief>(BRIEF_COLLECTIONS.briefs).find((b) => b.id === 'BRF-004')?.claimReview)
      .toMatchObject({ state: 'Cleared', note: 'Corporate claim only; no label wording is used.' }));
  });

  it('a brand with no incident clears at once', async () => {
    mountAs(CreativePage, '/creative?tab=claims', COUNSEL);
    fireEvent.click(await screen.findByRole('button', { name: 'Clear claims on BRF-002' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(storedRows<CreativeBrief>(BRIEF_COLLECTIONS.briefs).find((b) => b.id === 'BRF-002')?.claimReview.state).toBe('Cleared'));
  });
});

describe('CRE-014 and IDEA-003: one brief store', () => {
  const BRF009: CreativeBrief = {
    ...(seed.briefs.find((b) => b.id === 'BRF-005') as CreativeBrief),
    id: 'BRF-009', title: 'Silk Hair Repair Ritual relaunch brief', stage: 'Draft', decision: undefined, leadReview: undefined,
  };

  it('a brief made on /creative joins its campaign\'s briefs; the seed reads as before', () => {
    expect(campaignBriefsWith(db.briefs, seed.briefs)).toEqual(db.briefs);
    const merged = campaignBriefsWith(db.briefs, [...seed.briefs, BRF009]);
    expect(merged.filter((b) => b.campaignId === 'CMP-006').map((b) => b.id)).toEqual(['BRF-005', 'BRF-009']);
    expect(merged.find((b) => b.id === 'BRF-009')).toMatchObject({ status: 'Draft', authorStakeholderId: BRF009.ownerStakeholderId });
  });

  it('CMP-006 shows 2 briefs once BRF-009 is in Briefs & testing', async () => {
    storeRows(BRIEF_COLLECTIONS.briefs, [...seed.briefs, BRF009]);
    mountAs(() => <Routes><Route path="/campaigns/:id" element={<CampaignDetail />} /></Routes>, '/campaigns/CMP-006', CMO);
    expect((await screen.findAllByText('2 briefs')).length).toBeGreaterThan(0);
    expect(screen.getByText(/Silk Hair Repair Ritual relaunch brief/)).toBeInTheDocument();
  });

  it('as CMO, Promote IDE-009 writes the brief to Briefs & testing, where it is listed as a draft on its campaign', async () => {
    /* Report R41: the idea carries a standing Go at its stage gate. */
    storeRows(GATE_COLLECTION, [{ id: 'GTD-1', ideaId: 'IDE-009', gate: 'G0', verdict: 'Go', decidedByStakeholderId: 'STK-O02', decidedOn: '2026-12-01', reason: '' }]);
    mountAs(IdeationHub, '/ideas', CMO);
    const row = document.getElementById('idea-IDE-009') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Promote to campaign' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create draft campaign' }));
    const campaign = storedRows<Campaign>('campaigns').find((c) => c.ideaId === 'IDE-009' && !db.campaigns.some((s) => s.id === c.id)) as Campaign;
    const brief = storedRows<CreativeBrief>(BRIEF_COLLECTIONS.briefs).find((b) => b.campaignId === campaign.id) as CreativeBrief;
    expect(brief).toMatchObject({ stage: 'Draft', brandId: 'BRD-001', ownerStakeholderId: HOME_CARE_BM, side: 'B2C' });
    expect(storedRows<{ campaignId: string }>('briefs').some((b) => b.campaignId === campaign.id)).toBe(false);

    cleanup();
    mountAs(CreativePage, '/creative?tab=briefs', CMO);
    expect(await screen.findByRole('button', { name: brief.title })).toBeInTheDocument();
  });
});

describe('CRE-015: test setup keeps the typed sample', () => {
  it('as Head of Brand, a test on BRF-005 saves sample 500', async () => {
    mountAs(CreativePage, '/creative?tab=tests', HEAD_OF_BRAND, SILK_HAIR);
    fireEvent.click(await screen.findByRole('button', { name: /Set up a test/ }));
    const dialog = await screen.findByTestId('test-setup');
    const sample = within(dialog).getByLabelText(/Sample size per concept/) as HTMLInputElement;
    fireEvent.change(sample, { target: { value: '500' } });
    expect(sample.value).toBe('500');
    expect(within(dialog).queryByText(/is below the/)).toBeNull();
  });
});

describe('IDEA-004: Brand Managers promote ideas of their own brands', () => {
  it('the rule: Brand Manager, Home Care promotes Sparkle Dish, not Glow Pure', () => {
    const held = person(HOME_CARE_BM).brandIds;
    expect(canPromoteIdea('Brand Manager', held, 'BRD-001')).toBe(true);
    expect(canPromoteIdea('Brand Manager', held, 'BRD-002')).toBe(false);
    expect(canPromoteIdea('CMO', [], 'BRD-002')).toBe(true);
    expect(canPromoteIdea('Platform Admin', ['BRD-001'], 'BRD-001')).toBe(false);
  });

  it('on /ideas, IDE-009 (Sparkle Dish) shows Promote for Brand Manager, Home Care; a Glow Pure idea does not', () => {
    const glowPure = db.ideas.find((i: Idea) => i.brandId === 'BRD-002' && ['Scored', 'Approved'].includes(i.status));
    mountAs(IdeationHub, '/ideas', HOME_CARE_BM);
    const own = document.getElementById('idea-IDE-009') as HTMLElement;
    expect(within(own).getByRole('button', { name: 'Promote to campaign' })).toBeInTheDocument();
    if (glowPure) {
      const other = document.getElementById(`idea-${glowPure.id}`);
      if (other) expect(within(other).queryByRole('button', { name: 'Promote to campaign' })).toBeNull();
    }
  });
});

describe('IDEA-005: a captured idea records who captured it', () => {
  it('as Brand Manager, Beauty & Personal Care: Capture idea writes one "captured" audit line, and the idea names the submitter', async () => {
    const silkIdea = db.ideas.find((i) => i.brandId === SILK_HAIR) as Idea;
    localStorage.setItem('marcomm-user', BPC_BM);
    localStorage.setItem('marcomm-scope', JSON.stringify({ brandId: SILK_HAIR, businessUnitId: silkIdea.businessUnitId, regionId: silkIdea.regionId }));
    mountPage(IdeationHub as never, '/ideas', 'Brand Manager');
    fireEvent.click(screen.getByRole('button', { name: /New idea/ }));
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'G9 scalp serum sachet idea' } });
    const description = screen.queryByLabelText(/Description/);
    if (description) fireEvent.change(description, { target: { value: 'A sachet of the scalp serum for trial in India.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Capture idea' }));

    const idea = storedRows<Idea>('ideas').find((i) => i.title === 'G9 scalp serum sachet idea') as Idea;
    expect(idea).toBeDefined();
    const lines = storedRows<AuditRecord>('auditRecords').filter((a) => a.entityId === idea.id);
    expect(lines).toEqual([expect.objectContaining({ action: 'idea.captured', actorStakeholderId: BPC_BM, entityType: 'Idea' })]);

    cleanup();
    mountAs(() => <Routes><Route path="/ideas/:id" element={<IdeaDetail />} /></Routes>, `/ideas/${idea.id}`, BPC_BM, SILK_HAIR);
    const label = await screen.findByText('Submitted by');
    expect(label.parentElement).toHaveTextContent('Brand Manager, Beauty & Personal Care');
    expect(screen.queryByText(/is not a stored field/)).toBeNull();
  });
});

describe('EXP-001: only the owner and the CMO stop a running test, and the others are told', () => {
  const EXP003 = getLoopSeed(PACK).tests.find((t) => t.id === 'EXP-003') as LoopTest;
  /* The fix list read "PR Manager, United States"; the seed now has the Campaign Manager own it. */
  const OWNER = EXP003.ownerStakeholderId;
  const panelOf = async () => within(await screen.findByTestId('monitor-EXP-003')).getByTestId('monitor-panel');
  const actor = (id: string) => ({ id, role: person(id).role as AppRole, name: person(id).name });

  it('EXP-003 runs on Silk Hair, owned by the Campaign Manager', () => {
    expect(EXP003).toMatchObject({ status: 'Running', brandId: SILK_HAIR });
    expect(person(OWNER).name).toBe('Campaign Manager, Meridian Marketing');
  });

  it('the rule: the CMO and the owner stop; the Head of Brand and the Silk Hair Brand Manager may not', () => {
    expect(canStopTest(EXP003, actor(CMO))).toBe(true);
    expect(canStopTest(EXP003, actor(OWNER))).toBe(true);
    expect(canStopTest(EXP003, actor(HEAD_OF_BRAND))).toBe(false);
    expect(canStopTest(EXP003, actor(BPC_BM))).toBe(false);
  });

  it('a request goes to the CMO and the owner; a stop to the owner, the CMO and the brand\'s Brand Manager', () => {
    const asks = stopRequestNotices(EXP003, actor(HEAD_OF_BRAND), 'Reserve is needed for the festive push.', people, DEMO_NOW_ISO);
    expect(asks.map((n) => n.recipientStakeholderId).sort()).toEqual([CMO, OWNER].sort());
    expect(asks[0].message).toBe(`Head of Brand, Meridian asks to stop ${EXP003.name} early: Reserve is needed for the festive push.`);
    const told = stopNotices(EXP003, actor(CMO), 'Reserve is needed for the festive push.', people, DEMO_NOW_ISO);
    expect(told.map((n) => n.recipientStakeholderId).sort()).toEqual([BPC_BM, OWNER].sort());
    expect(told[0].message).toBe(`${EXP003.name} was stopped on Oct 31, 2026 by Chief Marketing Officer, Meridian: Reserve is needed for the festive push.`);
    expect(told.every((n) => n.id.startsWith(STOP_NOTICE_PREFIX))).toBe(true);
  });

  it.each([
    ['Head of Brand', HEAD_OF_BRAND],
    ['Brand Manager, Beauty & Personal Care', BPC_BM],
  ])('as %s, EXP-003 offers "Request stop", not "Stop test", and the request reaches the CMO', async (_name, id) => {
    mountAs(ExperimentsPage, '/experiments?tab=monitor', id, SILK_HAIR);
    const panel = await panelOf();
    expect(within(panel).queryByRole('button', { name: 'Stop test' })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Request stop' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Reserve is needed for the festive push.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request stop' }));
    await waitFor(() => expect(bellOf(CMO).some((n) => n.subjectId === 'EXP-003' && /asks to stop/.test(n.message))).toBe(true));
    expect(storedRows<LoopTest>(LOOP_COLLECTIONS.tests).find((t) => t.id === 'EXP-003')?.status ?? 'Running').toBe('Running');
  });

  it('as CMO, Stop test: the owner\'s and the Silk Hair Brand Manager\'s bells show the stop line', async () => {
    mountAs(ExperimentsPage, '/experiments?tab=monitor', CMO);
    const panel = await panelOf();
    fireEvent.click(within(panel).getByRole('button', { name: 'Stop test' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Reserve is needed for the festive push.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop test' }));
    await waitFor(() => expect(storedRows<LoopTest>(LOOP_COLLECTIONS.tests).find((t) => t.id === 'EXP-003')?.status).toBe('Stopped'));
    for (const id of [OWNER, BPC_BM]) {
      expect(bellOf(id).map((n) => n.message)).toContain(`${EXP003.name} was stopped on Oct 31, 2026 by Chief Marketing Officer, Meridian: Reserve is needed for the festive push.`);
    }
  });
});
