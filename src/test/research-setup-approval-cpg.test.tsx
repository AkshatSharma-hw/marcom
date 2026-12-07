/**
 * RES-001 on Meridian. A Survey Coordinator "cannot approve study setup", so its Save and
 * start becomes Send for setup approval: the study waits, out of field, on the Market
 * Research Analyst it reports to, who approves it or asks for changes from Approvals.
 * The rule is proved on its own, then on the research page and the approvals inbox.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { OWN_DECISION_REFUSAL } from '@/data/enterprise/orgApproval';
import {
  canApproveStudySetup,
  decideStudySetup,
  getResearchSeed,
  needsSetupApproval,
  setupApproverFor,
  startStudy,
  studySetupDecisionBlock,
  studySetupTitle,
  type ResearchStudy,
} from '@/data/enterprise/research';
import { linkableGoals } from '@/data/enterprise/strategy';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import { activeDemoPackId } from '@/lib/demoPack';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import ResearchPage from '@/pages/ResearchPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const personOf = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} in ${PACK}`);
  return found;
};
const coordinator = personOf('Survey Coordinator');
const analyst = personOf('Market Research Analyst');
const cmo = personOf('CMO');
/* A brand the coordinator and the analyst both hold: Silk Hair. */
const brandId = coordinator.brandIds.find((id) => analyst.brandIds.includes(id)) as string;
const brandName = getPackDB(PACK).brands.find((b) => b.id === brandId)?.name ?? brandId;
const goals = getEnterpriseDB(PACK).goals;
const segmentIds = getPackDB(PACK).segments.map((s) => s.id);
const seedStudies = getResearchSeed(PACK).studies;

/** A draft with all a start needs, in the coordinator's brand. */
const ready: ResearchStudy = {
  ...(seedStudies.find((s) => s.status === 'Draft') as ResearchStudy),
  id: 'RST-090',
  name: `${brandName} repair shelf read, India`,
  status: 'Draft',
  /* The brand's own goal and segment, so the coordinator sees both and the start is not blocked. */
  goalId: linkableGoals(goals).find((g) => g.title.includes(brandName))?.id ?? '',
  /* No other brand's audience uses SEG-008, so the Silk Hair holders see it. */
  segmentIds: segmentIds.filter((id) => id === 'SEG-008'),
  brandId,
  businessUnitId: undefined,
  regionIds: [],
  classification: 'Internal',
  ownerStakeholderId: coordinator.id,
  leadReview: undefined,
};

const submitted = (): ResearchStudy => {
  const outcome = startStudy(ready, coordinator, people, goals, segmentIds, DEMO_NOW_ISO);
  if (outcome.ok === false) throw new Error(outcome.error);
  return { ...ready, ...outcome.patch };
};

describe('RES-001: the setup approval rule on Meridian', () => {
  it('runs on Meridian with a coordinator and an analyst on one brand', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(brandId).toBeTruthy();
    expect(ready.goalId).not.toBe('');
    expect(ready.segmentIds).toHaveLength(1);
  });

  it('sends the coordinator through approval, and lets the analyst and the CMO start directly', () => {
    expect(needsSetupApproval('Survey Coordinator')).toBe(true);
    expect(canApproveStudySetup('Survey Coordinator')).toBe(false);
    expect(canApproveStudySetup('Market Research Analyst')).toBe(true);
    expect(needsSetupApproval('Market Research Analyst')).toBe(false);
    expect(needsSetupApproval('CMO')).toBe(false);
    /* A reader does not edit, so it neither starts nor sends. */
    expect(needsSetupApproval('Junior Analyst')).toBe(false);
  });

  it('routes the coordinator\'s setup to the analyst who holds the brand, never to the submitter', () => {
    expect(setupApproverFor(coordinator, brandId, people)?.id).toBe(analyst.id);
    expect(setupApproverFor(coordinator, brandId, people.filter((p) => p.id !== analyst.id))?.role).toBe('CMO');
    expect(setupApproverFor(analyst, brandId, [analyst])).toBeUndefined();
  });

  it('keeps a coordinator\'s study out of field, waiting on the analyst', () => {
    const study = submitted();
    expect(study.status).toBe('Awaiting setup approval');
    expect(study.leadReview).toMatchObject({ submittedBy: coordinator.id, leadStakeholderId: analyst.id, leadRole: 'Market Research Analyst', state: 'Waiting' });
    expect([...seedStudies, study].filter((s) => s.status === 'In field')).toHaveLength(seedStudies.filter((s) => s.status === 'In field').length);
    expect(studySetupTitle(study.name)).toBe(`Study setup ${study.name} is waiting on your approval`);
  });

  it('puts a study the analyst starts straight into field', () => {
    const outcome = startStudy(ready, analyst, people, goals, segmentIds, DEMO_NOW_ISO);
    expect(outcome).toMatchObject({ ok: true, patch: { status: 'In field' } });
  });

  it('refuses a start the study is not ready for, whoever asks', () => {
    expect(startStudy({ ...ready, goalId: '' }, coordinator, people, goals, segmentIds, DEMO_NOW_ISO)).toMatchObject({ ok: false, error: 'Before this can start, add a linked goal.' });
    expect(startStudy(submitted(), coordinator, people, goals, segmentIds, DEMO_NOW_ISO)).toMatchObject({ ok: false, error: 'Only a draft study can start.' });
    expect(startStudy(ready, { id: 'STK-X', role: 'Content Manager' }, people, goals, segmentIds, DEMO_NOW_ISO)).toMatchObject({ ok: false });
  });

  it('lets the coordinator never approve their own setup, and no one but the routed analyst', () => {
    const study = submitted();
    expect(studySetupDecisionBlock(study, coordinator)).toBe(OWN_DECISION_REFUSAL);
    expect(decideStudySetup(study, 'Approved', coordinator, '', DEMO_NOW_ISO)).toMatchObject({ ok: false, error: OWN_DECISION_REFUSAL });
    expect(studySetupDecisionBlock(study, cmo)).toBe('This is routed to the Market Research Analyst.');
    expect(studySetupDecisionBlock(study, { id: 'STK-X', role: 'Survey Coordinator' })).toBe('Your role cannot approve study setup.');
    expect(studySetupDecisionBlock(ready, analyst)).toBe('This study is not waiting on a setup approval.');
  });

  it('goes into field on the analyst\'s approval, and back to draft with a note on changes', () => {
    const study = submitted();
    expect(decideStudySetup(study, 'Approved', analyst, '', DEMO_NOW_ISO)).toMatchObject({
      ok: true, patch: { status: 'In field', leadReview: { state: 'Approved', decidedBy: analyst.id } },
    });
    expect(decideStudySetup(study, 'Changes requested', analyst, ' ', DEMO_NOW_ISO)).toMatchObject({ ok: false, error: 'Say what needs to change.' });
    expect(decideStudySetup(study, 'Changes requested', analyst, 'Widen the sample to tier-two cities.', DEMO_NOW_ISO)).toMatchObject({
      ok: true, patch: { status: 'Draft', leadReview: { state: 'Changes requested', note: 'Widen the sample to tier-two cities.' } },
    });
  });
});

describe('RES-001 on the Meridian research page and approvals inbox', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
    storeRows('research.studies', [...seedStudies, ready]);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const study = () => storedRows<ResearchStudy>('research.studies').find((s) => s.id === ready.id);
  const rowOf = (name: string) =>
    within(document.querySelector('table') as HTMLElement).getByText(name).closest('tr') as HTMLElement;
  const inFieldSummary = () => screen.getByText(/ in field · /).textContent ?? '';

  it('as Survey Coordinator the button reads "Send for setup approval" and the study does not count as in field', () => {
    mountPage(ResearchPage, '/research', 'Survey Coordinator');
    const before = inFieldSummary();
    expect(within(rowOf(ready.name)).queryByRole('button', { name: 'Start' })).toBeNull();
    fireEvent.click(within(rowOf(ready.name)).getByRole('button', { name: ready.name }));
    expect(screen.queryByRole('button', { name: 'Save and start' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send for setup approval' }));

    expect(study()).toMatchObject({ status: 'Awaiting setup approval', leadReview: { leadStakeholderId: analyst.id, state: 'Waiting' } });
    expect(within(rowOf(ready.name)).getByText('Awaiting setup approval')).toBeInTheDocument();
    expect(within(rowOf(ready.name)).getByText(`Waiting on ${analyst.name}`)).toBeInTheDocument();
    const after = inFieldSummary();
    expect(after.split(' in field')[0]).toBe(before.split(' in field')[0]);
    expect(after).toContain('1 awaiting setup approval');
  });

  it('as Market Research Analyst Approvals lists it, and Approve setup puts it in field', () => {
    storeRows('research.studies', [...seedStudies, submitted()]);
    mountPage(ApprovalsInbox, '/approvals', 'Market Research Analyst');
    const row = within(screen.getByTestId('lead-queue')).getByText(studySetupTitle(ready.name)).closest('li') as HTMLElement;
    expect(within(row).getByText(/Study setup from Survey Coordinator/)).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: `Approve setup ${ready.id}` }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve setup' }));
    expect(study()).toMatchObject({ status: 'In field', leadReview: { state: 'Approved', decidedBy: analyst.id } });
    expect(screen.queryByText(studySetupTitle(ready.name))).toBeNull();
  });

  it('Request changes needs a note and sends the study back to the coordinator as a draft', () => {
    storeRows('research.studies', [...seedStudies, submitted()]);
    mountPage(ApprovalsInbox, '/approvals', 'Market Research Analyst');
    fireEvent.click(screen.getByRole('button', { name: `Request changes ${ready.id}` }));
    /* XC-004: the shared confirm needs a reason before anything changes. */
    const box = () => within(screen.getByTestId('decision-confirm'));
    fireEvent.click(box().getByRole('button', { name: 'Request changes' }));
    expect(study()?.status).toBe('Awaiting setup approval');
    fireEvent.change(box().getByLabelText('Reason (required)'), { target: { value: 'Add a lapsed-buyer segment.' } });
    fireEvent.click(box().getByRole('button', { name: 'Request changes' }));
    expect(study()).toMatchObject({ status: 'Draft', leadReview: { state: 'Changes requested', note: 'Add a lapsed-buyer segment.' } });

    cleanup();
    mountPage(ResearchPage, '/research', 'Survey Coordinator');
    expect(within(rowOf(ready.name)).getByText('Changes requested: Add a lapsed-buyer segment.')).toBeInTheDocument();
    expect(within(rowOf(ready.name)).getByRole('button', { name: 'Send for approval' })).toBeEnabled();
  });

  it('lists nothing for the coordinator who sent it', () => {
    storeRows('research.studies', [...seedStudies, submitted()]);
    mountPage(ApprovalsInbox, '/approvals', 'Survey Coordinator');
    expect(screen.queryByText(studySetupTitle(ready.name))).toBeNull();
  });
});
