/**
 * M2.1 Customer Research and Insights. Each FR's acceptance check is proved twice
 * where it can be: on the pure rule, and on the real page with real clicks. The
 * seed is proved on all four packs.
 */

import { createElement, useEffect } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { businessModelOf, getEnterpriseDB, showsAccounts, showsHouseholds } from '@/data/enterprise';
import type { Goal } from '@/data/enterprise';
import {
  STUDY_READ_ROLES,
  acceptsResponses,
  applyCode,
  applySyncBatch,
  assertResearchLinks,
  canAccessStudy,
  canEditResearch,
  canOpenReadout,
  canStartStudy,
  cleanQuestions,
  codeNameProblem,
  dateTag,
  dealRows,
  designsFor,
  emptyStudyDraft,
  filterInsights,
  getResearchSeed,
  inResearchScope,
  insightSearchText,
  insightTagKeys,
  isoMonthsBefore,
  lineSegments,
  locateSelection,
  methodsForModel,
  missingLossReason,
  moveQuestion,
  needsReview,
  newQuestion,
  newQuota,
  newWinLossRecord,
  nextQuestionId,
  normaliseSelection,
  projectReadout,
  quotaNotice,
  reachedQuotas,
  readoutHasErrors,
  readoutLink,
  readoutShareBlockers,
  reasonsProblem,
  removeCode,
  sampleProblem,
  scopedDealRows,
  simulatedBatch,
  skipProblems,
  sortRows,
  studyDraftForBrand,
  studyInScope,
  studyStartBlockers,
  summaryProblem,
  surveyCompletes,
  surveyOpenBlockers,
  surveyResults,
  syncHealth,
  tagValues,
  themeRollup,
  validateReadout,
  validateStudyDraft,
  winLossApplies,
  winLossMissing,
  type CodedExcerpt,
  type ResearchStudy,
  type Survey,
  type SurveyQuestion,
} from '@/data/enterprise/research';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { AppRole, Classification } from '@/data/types';
import { exportCsv } from '@/lib/csv';
import { RoleProvider } from '@/lib/rbac';
import { useScope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ResearchPage from '@/pages/ResearchPage';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

vi.mock('@/lib/csv', () => ({ exportCsv: vi.fn() }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const NOW = DEMO_NOW_ISO;
const openQuery = { search: '', studyName: () => '', evidenceVisible: () => true };

function surveyOf(pack: (typeof PACKS)[number], id: string): Survey {
  const survey = getResearchSeed(pack).surveys.find((s) => s.id === id);
  if (!survey) throw new Error(`no ${id}`);
  return survey;
}

describe.each(PACKS)('research seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getResearchSeed(pack);
  const segmentIds = db.segments.map((s) => s.id);

  it('has no dangling links and is memoised', () => {
    expect(assertResearchLinks(seed, db, edb)).toEqual([]);
    expect(getResearchSeed(pack)).toBe(seed);
  });

  it('reads in the language of its own pack', () => {
    const names = [db.org.name, ...db.brands.map((b) => b.name), ...edb.products.map((p) => p.name)];
    for (const study of seed.studies) {
      expect(names.some((name) => study.name.includes(name)), study.name).toBe(true);
    }
    const text = JSON.stringify(seed);
    for (const other of PACKS.filter((p) => p !== pack)) {
      for (const product of getEnterpriseDB(other).products) expect(text).not.toContain(product.name);
    }
  });

  it('covers every method, and both enterprise-wide and brand-specific reach', () => {
    expect(new Set(seed.studies.map((s) => s.method))).toEqual(new Set(['survey', 'interview', 'win-loss', 'usability']));
    expect(seed.studies.some((s) => !s.brandId)).toBe(true);
    expect(seed.studies.some((s) => s.brandId)).toBe(true);
    expect(new Set(seed.studies.map((s) => s.classification)).size).toBe(4);
  });

  it('seeds a draft for each way a start can be blocked', () => {
    const drafts = seed.studies.filter((s) => s.status === 'Draft');
    const blockers = drafts.map((s) => studyStartBlockers(s, edb.goals, segmentIds).length);
    expect(blockers.filter((n) => n === 2)).toHaveLength(1);
    expect(blockers.filter((n) => n === 1)).toHaveLength(2);
    expect(blockers.filter((n) => n === 0)).toHaveLength(1);
  });

  it('never links an active study to a retired goal', () => {
    const active = new Set(edb.goals.filter((g) => g.status === 'Active').map((g) => g.id));
    for (const study of seed.studies) if (study.goalId) expect(active.has(study.goalId), study.id).toBe(true);
  });

  it('keeps B2C out of account research and B2B out of household research (SC-01)', () => {
    for (const study of seed.studies) {
      if (!study.brandId) continue;
      const model = businessModelOf(study.brandId, edb);
      expect(designsFor(study.method, model), study.id).toContain(study.design);
    }
  });

  it('seeds win-loss on B2B and mixed brands only (SC-01)', () => {
    expect(seed.deals.length).toBeGreaterThan(0);
    for (const deal of seed.deals) {
      expect(showsAccounts(businessModelOf(deal.brandId, edb)), deal.id).toBe(true);
    }
  });

  it('flags a closed-lost deal with no reason, with and without a record', () => {
    const rows = dealRows(seed.deals, seed.winLossRecords);
    const missing = missingLossReason(rows);
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.some((r) => r.record)).toBe(true);
    expect(missing.some((r) => !r.record)).toBe(true);
    for (const row of missing) {
      expect(row.stage).toBe('Closed lost');
      expect(row.record?.reasons ?? []).toEqual([]);
    }
    const others = rows.filter((r) => !missing.includes(r));
    expect(others.every((r) => r.stage === 'Closed won' || (r.record?.reasons.length ?? 0) > 0)).toBe(true);
  });

  it('seeds a survey already closed by quota, one about to close and a draft', () => {
    const closed = surveyOf(pack, 'SVY-002');
    expect(closed.status).toBe('Closed');
    expect(reachedQuotas(closed).length).toBeGreaterThan(0);
    expect(quotaNotice(closed, (id) => id)).toContain('closed to new responses');

    const open = surveyOf(pack, 'SVY-001');
    expect(acceptsResponses(open)).toBe(true);
    expect(syncHealth(open).failed).toBe(true);
    const { survey } = applySyncBatch(open, simulatedBatch(open), NOW);
    expect(survey.status).toBe('Closed');

    expect(surveyOf(pack, 'SVY-003').status).toBe('Draft');
  });

  it('gives every survey valid skip logic and quotas per persona', () => {
    for (const survey of seed.surveys) {
      expect(skipProblems(survey.questions), survey.id).toEqual([]);
      const personas = survey.quotas.map((q) => q.personaId);
      expect(new Set(personas).size).toBe(personas.length);
    }
  });

  it('marks some insights for review and leaves the rest alone', () => {
    const due = seed.insights.filter((i) => needsReview(i));
    expect(due.length).toBeGreaterThan(0);
    expect(due.length).toBeLessThan(seed.insights.length);
    for (const insight of seed.insights) {
      expect(insight.evidence.length, insight.id).toBeGreaterThan(0);
      expect(summaryProblem(insight.title), insight.id).toBeNull();
    }
  });

  it('proves the two-tag filter on every pair of tags, with at least one that narrows', () => {
    const tags = [...new Set(seed.insights.flatMap(insightTagKeys))];
    const carrying = (tag: string) => seed.insights.filter((i) => insightTagKeys(i).includes(tag));
    let narrowed = 0;
    for (const a of tags) {
      for (const b of tags) {
        if (a >= b) continue;
        const found = filterInsights(seed.insights, { tags: [a, b], ...openQuery });
        expect(found).toEqual(carrying(a).filter((i) => carrying(b).includes(i)));
        if (found.length > 0 && found.length < carrying(a).length) narrowed += 1;
      }
    }
    expect(narrowed).toBeGreaterThan(0);
  });

  it('seeds a shared readout whose evidence differs by role', () => {
    const readout = seed.readouts.find((r) => r.status === 'Shared');
    if (!readout) throw new Error('no shared readout');
    const open = projectReadout(readout, seed.insights, seed.studies, 'CMO');
    const content = projectReadout(readout, seed.insights, seed.studies, 'Content Manager');
    const brand = projectReadout(readout, seed.insights, seed.studies, 'Brand Manager');
    expect(open.every((item) => !item.evidenceMasked)).toBe(true);
    expect(content.some((item) => item.evidenceMasked)).toBe(true);
    expect(content.some((item) => !item.evidenceMasked)).toBe(true);
    expect(brand.filter((i) => i.evidenceMasked).length).toBeLessThan(content.filter((i) => i.evidenceMasked).length);
  });

  it('seeds figures that vary, so each one means something on screen', () => {
    const plans = seed.insights.map((i) => i.usedInCampaignIds.length);
    expect(plans.filter((n) => n > 0).length).toBeGreaterThan(plans.length / 4);
    expect(plans.some((n) => n === 0)).toBe(true);
    const amounts = seed.deals.map((d) => d.amount);
    expect(Math.max(...amounts) - Math.min(...amounts)).toBeGreaterThan(200_000);
    const scale = surveyResults(surveyOf(pack, 'SVY-001')).find((r) => r.type === 'scale');
    const shares = scale?.answers.map((a) => a.share) ?? [];
    expect(Math.max(...shares) - Math.min(...shares)).toBeGreaterThan(0.08);
  });

  it('can reach its B2B and its consumer work from a scoped brand', () => {
    const accountBrand = db.brands.find((b) => showsAccounts(businessModelOf(b.id, edb)));
    const consumerBrand = db.brands.find((b) => showsHouseholds(businessModelOf(b.id, edb)));
    expect(seed.studies.filter((s) => studyInScope(s, { brandId: accountBrand?.id }, edb)).length).toBeGreaterThan(0);
    expect(seed.studies.filter((s) => studyInScope(s, { brandId: consumerBrand?.id }, edb)).length).toBeGreaterThan(0);
  });
});

describe('FR-2.1.01 study setup', () => {
  const goal = { id: 'G1', status: 'Active' } as Goal;
  const retired = { id: 'G2', status: 'Retired' } as Goal;
  const draft = { status: 'Draft' as const, goalId: '', segmentIds: [] as string[] };

  it('stays blocked until both a goal and a segment are present', () => {
    expect(canStartStudy(draft, [goal], ['S1'])).toBe(false);
    expect(canStartStudy({ ...draft, goalId: 'G1' }, [goal], ['S1'])).toBe(false);
    expect(canStartStudy({ ...draft, segmentIds: ['S1'] }, [goal], ['S1'])).toBe(false);
    expect(canStartStudy({ ...draft, goalId: 'G1', segmentIds: ['S1'] }, [goal], ['S1'])).toBe(true);
  });

  it('names what is missing', () => {
    expect(studyStartBlockers(draft, [goal], ['S1'])).toEqual(['a linked goal', 'at least one segment']);
  });

  it('does not count a retired goal, a gone segment or a study already running', () => {
    expect(canStartStudy({ ...draft, goalId: 'G2', segmentIds: ['S1'] }, [goal, retired], ['S1'])).toBe(false);
    expect(canStartStudy({ ...draft, goalId: 'G1', segmentIds: ['gone'] }, [goal], ['S1'])).toBe(false);
    expect(canStartStudy({ status: 'In field', goalId: 'G1', segmentIds: ['S1'] }, [goal], ['S1'])).toBe(false);
  });

  it('applies the same sample rules to enterprise-wide and brand studies', () => {
    expect(sampleProblem('survey', 99)).toContain('100');
    expect(sampleProblem('survey', 100)).toBeNull();
    const base = emptyStudyDraft({ ownerStakeholderId: 'STK-001', regionIds: [] });
    const filled = { ...base, name: 'A', researchQuestion: 'Q', sampleDefinition: 'S', sampleSize: 5 };
    expect(validateStudyDraft(filled, 'mixed').sampleSize).toBeDefined();
    expect(validateStudyDraft({ ...filled, brandId: 'BRD-001' }, 'mixed').sampleSize).toBeDefined();
  });

  it('allows a draft to save with no goal or segment, but not with no question', () => {
    const base = emptyStudyDraft({ ownerStakeholderId: 'STK-001', regionIds: [] });
    expect(validateStudyDraft({ ...base, name: 'A', researchQuestion: 'Q', sampleDefinition: 'S' }, 'mixed')).toEqual({});
    expect(validateStudyDraft(base, 'mixed').researchQuestion).toBeDefined();
    const backwards = { ...base, fieldStart: '2026-09-02', fieldEnd: '2026-09-01' };
    expect(validateStudyDraft(backwards, 'mixed').fieldEnd).toBeDefined();
  });

  it('offers designs by business model (SC-01)', () => {
    expect(methodsForModel('B2C')).not.toContain('win-loss');
    expect(methodsForModel('B2B')).toContain('win-loss');
    expect(designsFor('interview', 'B2C')).not.toContain('Buying committee interview');
    expect(designsFor('survey', 'B2B')).not.toContain('Household survey');
    expect(designsFor('survey', 'B2B')).not.toContain('Diary study');
    expect(designsFor('survey', 'B2C')).toContain('Diary study');
    expect(designsFor('survey', 'mixed')).toEqual(expect.arrayContaining(['Household survey', 'Account survey']));
  });

  it('moves a draft to a brand without leaving a design it cannot run', () => {
    const base = { ...emptyStudyDraft({ ownerStakeholderId: 'STK-001', regionIds: [] }), method: 'win-loss' as const, design: 'Win-loss study' };
    const moved = studyDraftForBrand(base, 'BRD-X', 'B2C');
    expect(moved.method).not.toBe('win-loss');
    expect(designsFor(moved.method, 'B2C')).toContain(moved.design);
    expect(validateStudyDraft({ ...base, name: 'A', researchQuestion: 'Q', sampleDefinition: 'S', sampleSize: 50 }, 'B2C').design).toBeDefined();
  });

  it('keeps a shared record in every scope and hides another brand', () => {
    const shared = { regionIds: [] };
    const owned = { brandId: 'B1', businessUnitId: 'U1', regionIds: ['R1'] };
    expect(inResearchScope(shared, { brandId: 'B2', regionId: 'R9' })).toBe(true);
    expect(inResearchScope(owned, { brandId: 'B1', businessUnitId: 'U1', regionId: 'R1' })).toBe(true);
    expect(inResearchScope(owned, { brandId: 'B2' })).toBe(false);
    expect(inResearchScope(owned, { businessUnitId: 'U2' })).toBe(false);
    expect(inResearchScope(owned, { regionId: 'R2' })).toBe(false);
  });

  it('hides an enterprise-wide win-loss study when a B2C brand is scoped (SC-01)', () => {
    const edb = getEnterpriseDB('default');
    const study = getResearchSeed('default').studies.find((s) => s.method === 'win-loss') as ResearchStudy;
    const b2c = edb.brandProfiles.find((b) => b.businessModel === 'B2C');
    const b2b = edb.brandProfiles.find((b) => b.businessModel === 'B2B');
    expect(study.brandId).toBeUndefined();
    expect(studyInScope(study, { brandId: b2c?.brandId }, edb)).toBe(false);
    expect(studyInScope(study, { brandId: b2b?.brandId }, edb)).toBe(true);
  });
});

describe('FR-2.1.02 survey builder', () => {
  const q = (id: string, extra: Partial<SurveyQuestion> = {}): SurveyQuestion => ({
    id,
    type: 'single',
    text: id,
    options: ['Yes', 'No'],
    ...extra,
  });
  const quota = (personaId: string, limit: number, completes: number) => ({ id: personaId, personaId, limit, completes });
  const survey = (over: Partial<Survey> = {}): Survey => ({
    id: 'S',
    studyId: 'T',
    title: 'T',
    provider: 'Qualtrics',
    externalStudyId: 'SV_1',
    status: 'Open',
    questions: [q('Q1')],
    quotas: [quota('A', 10, 9), quota('B', 100, 0)],
    syncLog: [],
    ...over,
  });

  it('closes on the response that reaches a quota and rejects the rest', () => {
    const { survey: next, run } = applySyncBatch(survey(), { A: 5, B: 5 }, NOW);
    expect(next.status).toBe('Closed');
    expect(next.quotas[0].completes).toBe(10);
    expect(next.quotas[1].completes).toBe(0);
    expect(run).toMatchObject({ accepted: 1, rejected: 9, status: 'Succeeded' });
    expect(acceptsResponses(next)).toBe(false);
    expect(quotaNotice(next, (id) => `Persona ${id}`)).toBe(
      'Quota reached for Persona A (10 of 10). This survey is closed to new responses.',
    );
  });

  it('takes nothing once closed, and still records that it refused', () => {
    const closed = applySyncBatch(survey(), { A: 5, B: 5 }, NOW).survey;
    const { survey: next, run } = applySyncBatch(closed, { A: 5, B: 5 }, NOW);
    expect(surveyCompletes(next)).toBe(surveyCompletes(closed));
    expect(run).toMatchObject({ accepted: 0, rejected: 10 });
    expect(next.syncLog).toHaveLength(2);
  });

  it('stays open and quiet below every quota', () => {
    const { survey: next, run } = applySyncBatch(survey(), { A: 0, B: 7 }, NOW);
    expect(next.status).toBe('Open');
    expect(run).toMatchObject({ accepted: 7, rejected: 0 });
    expect(quotaNotice(next, (id) => id)).toBeNull();
  });

  it('never exceeds a limit however large the batch', () => {
    const { survey: next } = applySyncBatch(survey({ quotas: [quota('A', 5, 0), quota('B', 5, 0)] }), { A: 500, B: 500 }, NOW);
    for (const row of next.quotas) expect(row.completes).toBeLessThanOrEqual(row.limit);
  });

  it('survives a batch naming a persona with no quota', () => {
    const { run } = applySyncBatch(survey(), { Z: 3 }, NOW);
    expect(run).toMatchObject({ accepted: 0, rejected: 3 });
  });

  it('keeps the simulated batch stable for a run and moves it on after one', () => {
    const start = survey();
    expect(simulatedBatch(start)).toEqual(simulatedBatch(survey()));
    const after = applySyncBatch(survey({ quotas: [quota('A', 900, 0), quota('B', 900, 0)] }), { A: 1, B: 1 }, NOW).survey;
    expect(simulatedBatch(after)).not.toEqual(simulatedBatch(start));
  });

  it('shows the last good sync when the latest one failed', () => {
    const ok = { at: '2026-08-01T06:00:00Z', status: 'Succeeded' as const, accepted: 1, rejected: 0, note: '' };
    const bad = { at: '2026-08-02T06:00:00Z', status: 'Failed' as const, accepted: 0, rejected: 0, note: '' };
    expect(syncHealth({ syncLog: [ok, bad] })).toEqual({ lastSuccessAt: ok.at, failed: true });
    expect(syncHealth({ syncLog: [bad, ok] })).toEqual({ lastSuccessAt: ok.at, failed: false });
    expect(syncHealth({ syncLog: [] })).toEqual({ lastSuccessAt: null, failed: false });
  });

  it('reorders without losing a question, and ignores an impossible move', () => {
    const list = [q('Q1'), q('Q2'), q('Q3')];
    expect(moveQuestion(list, 0, 2).map((x) => x.id)).toEqual(['Q2', 'Q3', 'Q1']);
    expect(moveQuestion(list, 2, 1).map((x) => x.id)).toEqual(['Q1', 'Q3', 'Q2']);
    expect(moveQuestion(list, 0, 9)).toBe(list);
    expect(list.map((x) => x.id)).toEqual(['Q1', 'Q2', 'Q3']);
  });

  it('flags skip logic a reorder or removal has broken', () => {
    const rule = { whenOption: 'No', goTo: 'Q3' };
    const list = [q('Q1', { skip: rule }), q('Q2'), q('Q3')];
    expect(skipProblems(list)).toEqual([]);
    expect(skipProblems(moveQuestion(list, 2, 0))[0].message).toContain('forward');
    expect(skipProblems(list.filter((x) => x.id !== 'Q3'))[0].message).toContain('removed');
    expect(skipProblems([q('Q1', { options: ['Yes'], skip: rule }), q('Q3')])[0].message).toContain('no longer exists');
    expect(skipProblems([q('Q1', { type: 'open', skip: rule }), q('Q3')])[0].message).toContain('single choice or scale');
  });

  it('walks skip logic as the mobile preview does', () => {
    const list = [q('Q1', { skip: { whenOption: 'No', goTo: 'Q3' } }), q('Q2'), q('Q3', { skip: { whenOption: 'No', goTo: 'end' } })];
    expect(nextQuestionId(list, 'Q1', 'No')).toBe('Q3');
    expect(nextQuestionId(list, 'Q1', 'Yes')).toBe('Q2');
    expect(nextQuestionId(list, 'Q1', null)).toBe('Q2');
    expect(nextQuestionId(list, 'Q3', 'No')).toBeNull();
    expect(nextQuestionId(list, 'Q3', 'Yes')).toBeNull();
  });

  it('adds questions and quotas with ids that cannot collide', () => {
    const list = [q('Q1'), q('Q7')];
    expect(newQuestion(list, 'open').id).toBe('Q8');
    expect(newQuestion(list, 'open').options).toEqual([]);
    expect(newQuestion(list, 'multiple').options).toHaveLength(2);
    expect(newQuota([{ id: 'QTA-4', personaId: 'A', limit: 1, completes: 0 }], 'B').id).toBe('QTA-5');
  });

  it('cleans what the form allows while typing', () => {
    expect(cleanQuestions([q('Q1', { text: ' Hi ', options: ['A ', '', ' B'] })])[0]).toMatchObject({ text: 'Hi', options: ['A', 'B'] });
  });

  it('will not open until the study runs and the survey is complete', () => {
    const running = { status: 'In field' } as ResearchStudy;
    const draft = survey({ status: 'Draft' });
    expect(surveyOpenBlockers(draft, running)).toEqual([]);
    expect(surveyOpenBlockers(draft, { status: 'Draft' } as ResearchStudy)).toContain('Start the study first.');
    expect(surveyOpenBlockers(survey({ quotas: [] }), running)).toContain('Set a quota for at least one persona.');
    expect(surveyOpenBlockers(survey({ externalStudyId: ' ' }), running)).toContain('Enter the provider study ID.');
    expect(surveyOpenBlockers(survey({ questions: [] }), running)).toContain('Add at least one question.');
    expect(surveyOpenBlockers(survey({ quotas: [quota('A', 0, 0)] }), running)).toContain('Give every quota a limit above zero.');
  });

  it('adds every single-choice result up, and thins what a skip jumps over', () => {
    const results = surveyResults(surveyOf('default', 'SVY-001'));
    const [first, second, third, , fifth] = results;
    expect(first.answers.reduce((n, a) => n + a.count, 0)).toBe(first.reached);
    const skipped = second.answers.find((a) => a.option === 'No')?.count ?? 0;
    expect(skipped).toBeGreaterThan(0);
    expect(third.reached).toBe(second.reached - skipped);
    expect(fifth.reached).toBe(second.reached);
  });
});

describe('FR-2.1.03 interview coding', () => {
  const excerpt = (id: string, codeIds: string[], over: Partial<CodedExcerpt> = {}): CodedExcerpt => ({
    id,
    transcriptId: 'T',
    lineId: 'L1',
    start: 0,
    end: 4,
    text: 'text',
    codeIds,
    ...over,
  });

  it('removes a deleted code from every excerpt and drops those left with none', () => {
    const list = [excerpt('E1', ['A', 'B']), excerpt('E2', ['A']), excerpt('E3', ['B'])];
    const { next, updates, removedIds } = removeCode(list, 'A');
    expect(next.flatMap((e) => e.codeIds)).not.toContain('A');
    expect(updates).toEqual([{ id: 'E1', codeIds: ['B'] }]);
    expect(removedIds).toEqual(['E2']);
    expect(next.map((e) => e.id)).toEqual(['E1', 'E3']);
    expect(list[0].codeIds).toEqual(['A', 'B']);
  });

  it('adds a code to a span already coded, and creates a new excerpt otherwise', () => {
    const list = [excerpt('E1', ['A'])];
    const same = { transcriptId: 'T', lineId: 'L1', start: 0, end: 4, text: 'text' };
    expect(applyCode(list, same, 'B')).toEqual({ kind: 'update', id: 'E1', codeIds: ['A', 'B'] });
    expect(applyCode(list, same, 'A')).toEqual({ kind: 'none' });
    expect(applyCode(list, { ...same, end: 3 }, 'A').kind).toBe('create');
  });

  it('lists excerpts under a theme and counts each one once', () => {
    const codes = [
      { id: 'A', studyId: 'S', name: 'A', theme: 'Trust' },
      { id: 'B', studyId: 'S', name: 'B', theme: 'Trust' },
      { id: 'C', studyId: 'S', name: 'C', theme: 'Price' },
    ];
    const groups = themeRollup(codes, [excerpt('E1', ['A', 'B']), excerpt('E2', ['C'], { lineId: 'L7' })]);
    expect(groups.map((g) => [g.theme, g.count])).toEqual([['Price', 1], ['Trust', 1]]);
    expect(groups[0].excerpts[0].lineId).toBe('L7');
    expect(groups[1].excerpts[0].codeNames).toEqual(['A', 'B']);
  });

  it('trims a highlight, and refuses one that is only whitespace', () => {
    expect(normaliseSelection('  hello world ', 0, 14)).toEqual({ start: 2, end: 13, text: 'hello world' });
    expect(normaliseSelection('a   b', 1, 4)).toBeNull();
    expect(normaliseSelection('hello', 3, 1)).toEqual({ start: 1, end: 3, text: 'el' });
  });

  it('cuts overlapping excerpts into segments that rebuild the line', () => {
    const text = 'abcdefghij';
    const segments = lineSegments(text, [{ id: 'X', start: 2, end: 6 }, { id: 'Y', start: 4, end: 8 }]);
    expect(segments.map((s) => s.text).join('')).toBe(text);
    expect(segments.map((s) => s.excerptIds)).toEqual([[], ['X'], ['X', 'Y'], ['Y'], []]);
  });

  it('refuses an empty or duplicate code name, whatever the case', () => {
    const codes = [{ id: 'A', studyId: 'S', name: 'Price', theme: 'T' }];
    expect(codeNameProblem(' ', codes)).toBeTruthy();
    expect(codeNameProblem('price ', codes)).toBeTruthy();
    expect(codeNameProblem('Value', codes)).toBeNull();
  });

  it('reads a real browser selection, and refuses one crossing two lines', () => {
    document.body.innerHTML = '<p data-line-id="L1">one <mark>two</mark> three</p><p data-line-id="L2">four</p>';
    const [first, second] = [...document.querySelectorAll('p')];
    const selection = window.getSelection();
    const mark = first.querySelector('mark')?.firstChild as Text;
    selection?.setBaseAndExtent(mark, 1, first.lastChild as Text, 3);
    expect(locateSelection(selection)).toEqual({ lineId: 'L1', start: 5, end: 10 });
    selection?.setBaseAndExtent(first.firstChild as Text, 0, second.firstChild as Text, 2);
    expect(locateSelection(selection)).toBe('across-lines');
    selection?.removeAllRanges();
    expect(locateSelection(selection)).toBeNull();
    document.body.innerHTML = '';
  });
});

describe('FR-2.1.04 win-loss', () => {
  const seed = getResearchSeed('default');
  const edb = getEnterpriseDB('default');

  it('applies to B2B and mixed brands only (SC-01)', () => {
    expect(winLossApplies('B2B')).toBe(true);
    expect(winLossApplies('mixed')).toBe(true);
    expect(winLossApplies('B2C')).toBe(false);
  });

  it('flags each missing field', () => {
    expect(winLossMissing(undefined)).toEqual(['Win-loss record']);
    const blank = { id: 'W', ...newWinLossRecord(seed.deals[0]) };
    expect(winLossMissing(blank)).toEqual(['Buyer role', 'Reasons', 'Competitor', 'Interview link']);
    expect(winLossMissing({ ...blank, buyerRole: 'Buyer', reasons: ['Price'], competitor: 'X', interviewTranscriptId: 'T' })).toEqual([]);
  });

  it('takes a deal off the list once its reason is recorded', () => {
    const lost = dealRows(seed.deals, seed.winLossRecords).find((r) => r.record && r.record.reasons.length === 0);
    if (!lost?.record) throw new Error('no reasonless record');
    const records = seed.winLossRecords.map((r) => (r.id === lost.record?.id ? { ...r, reasons: ['Price'] } : r));
    expect(missingLossReason(dealRows(seed.deals, records)).map((r) => r.id)).not.toContain(lost.id);
  });

  it('carries the outcome over from the deal stage', () => {
    const lost = seed.deals.find((d) => d.stage === 'Closed lost');
    const won = seed.deals.find((d) => d.stage === 'Closed won');
    expect(lost && newWinLossRecord(lost).outcome).toBe('Lost');
    expect(won && newWinLossRecord(won).outcome).toBe('Won');
  });

  it('holds to the top three reasons', () => {
    expect(reasonsProblem(['A', 'B', 'C'])).toBeNull();
    expect(reasonsProblem(['A', 'B', 'C', 'D'])).toContain('top 3');
    expect(reasonsProblem(['A', 'A'])).toBeTruthy();
  });

  it('drops a B2C brand, even if a deal for one were to appear', () => {
    const b2c = edb.brandProfiles.find((b) => b.businessModel === 'B2C')?.brandId ?? '';
    const stray = { ...seed.deals[0], id: 'OPP-X', brandId: b2c };
    expect(scopedDealRows([stray, ...seed.deals], [], {}, edb).map((r) => r.id)).not.toContain('OPP-X');
  });
});

describe('FR-2.1.05 repository', () => {
  const seed = getResearchSeed('default');

  it('uses AND, not OR, across tags', () => {
    const a = { ...seed.insights[0], id: 'A', stages: ['Awareness'], brandIds: ['B1'] };
    const b = { ...seed.insights[0], id: 'B', stages: ['Awareness'], brandIds: ['B2'] };
    const c = { ...seed.insights[0], id: 'C', stages: ['Decision'], brandIds: ['B1'] };
    const found = filterInsights([a, b, c], { tags: ['stage:Awareness', 'brand:B1'], ...openQuery });
    expect(found.map((i) => i.id)).toEqual(['A']);
  });

  it('derives the date tag from the capture date', () => {
    expect(dateTag('2026-08-13')).toBe('2026 Q3');
    expect(dateTag('2025-01-01')).toBe('2025 Q1');
    expect(dateTag('2024-12-31')).toBe('2024 Q4');
    expect(insightTagKeys({ ...seed.insights[0], capturedOn: '2026-02-01' })).toContain('date:2026 Q1');
  });

  it('counts tag values for the facet menus', () => {
    const dates = tagValues(seed.insights, 'date');
    expect(dates.reduce((n, d) => n + d.count, 0)).toBe(seed.insights.length);
    expect(dates.every((d) => d.key === `date:${d.value}`)).toBe(true);
  });

  it('shows the review badge past 18 months against the demo clock, not on the day', () => {
    expect(isoMonthsBefore(DEMO_NOW_MS, 18)).toBe('2025-02-13');
    expect(needsReview({ capturedOn: '2025-02-12' })).toBe(true);
    expect(needsReview({ capturedOn: '2025-02-13' })).toBe(false);
    expect(needsReview({ capturedOn: '2026-08-01' })).toBe(false);
  });

  it('clamps a month end rather than spilling into the next month', () => {
    expect(isoMonthsBefore(Date.parse('2026-08-31T12:00:00Z'), 18)).toBe('2025-02-28');
  });

  it('never matches a search on masked evidence', () => {
    const insight = seed.insights.find((i) => i.id === 'INS-001');
    if (!insight) throw new Error('no INS-001');
    const phrase = 'the person who picked the risky option';
    expect(insight.title + insight.implication).not.toContain(phrase);
    const query = { tags: [], search: phrase, studyName: () => 'Study' };
    expect(filterInsights([insight], { ...query, evidenceVisible: () => true })).toHaveLength(1);
    expect(filterInsights([insight], { ...query, evidenceVisible: () => false })).toHaveLength(0);
    expect(insightSearchText(insight, 'Study', false)).not.toContain(phrase.toLowerCase());
  });

  it('sorts with the pinned locale in both directions', () => {
    const rows = [{ v: 'b' }, { v: 'a' }, { v: 'C' }];
    expect(sortRows(rows, (r) => r.v, 'asc').map((r) => r.v)).toEqual(['a', 'b', 'C']);
    expect(sortRows([{ v: 2 }, { v: 10 }], (r) => r.v, 'desc').map((r) => r.v)).toEqual([10, 2]);
  });
});

describe('FR-2.1.06 readouts and access', () => {
  const seed = getResearchSeed('default');
  const readout = seed.readouts.find((r) => r.status === 'Shared');
  if (!readout) throw new Error('no shared readout');
  const levels: Classification[] = ['Public', 'Internal', 'Confidential', 'Restricted'];

  it('narrows access at each classification', () => {
    for (let level = 1; level < levels.length; level += 1) {
      const wider = STUDY_READ_ROLES[levels[level - 1]];
      const narrower = STUDY_READ_ROLES[levels[level]];
      expect(narrower.length).toBeLessThan(wider.length);
      expect(narrower.every((role) => wider.includes(role))).toBe(true);
    }
  });

  it('is keyed on role and classification', () => {
    expect(canAccessStudy('Content Manager', 'Internal')).toBe(true);
    expect(canAccessStudy('Content Manager', 'Confidential')).toBe(false);
    expect(canAccessStudy('Brand Manager', 'Confidential')).toBe(true);
    expect(canAccessStudy('Brand Manager', 'Restricted')).toBe(false);
    expect(canAccessStudy('CMO', 'Restricted')).toBe(true);
    expect(canAccessStudy('Agency User', 'Internal')).toBe(false);
    expect(canAccessStudy('Agency User', 'Public')).toBe(true);
  });

  it('lets everyone who contributes win-loss read the win-loss study', () => {
    const study = seed.studies.find((s) => s.method === 'win-loss');
    for (const role of ['CMO', 'Campaign Manager', 'Brand Manager', 'Executive', 'Platform Admin'] as AppRole[]) {
      expect(canAccessStudy(role, study?.classification ?? 'Restricted'), role).toBe(true);
    }
  });

  it('shows the insight and keeps the evidence out of the projection entirely', () => {
    const items = projectReadout(readout, seed.insights, seed.studies, 'Content Manager');
    const masked = items.find((item) => item.insightId === 'INS-001');
    expect(masked).toMatchObject({ evidenceMasked: true, evidence: [] });
    expect(masked?.summary).toBeTruthy();
    expect(masked?.implication).toBeTruthy();
    expect(masked?.evidenceCount).toBeGreaterThan(0);
    expect(JSON.stringify(items)).not.toContain('prove the case on evidence');
    expect(JSON.stringify(projectReadout(readout, seed.insights, seed.studies, 'CMO'))).toContain('prove the case on evidence');
  });

  it('treats a study it cannot find as restricted', () => {
    const items = projectReadout(readout, seed.insights, [], 'Brand Manager');
    expect(items.every((item) => item.evidenceMasked)).toBe(true);
  });

  it('lets a preview narrow access and never widen it', () => {
    const asContent = projectReadout(readout, seed.insights, seed.studies, 'CMO', 'Content Manager');
    expect(asContent.some((item) => item.evidenceMasked)).toBe(true);
    const lifted = projectReadout(readout, seed.insights, seed.studies, 'Content Manager', 'CMO');
    expect(lifted.find((item) => item.insightId === 'INS-001')?.evidenceMasked).toBe(true);
  });

  it('opens a shared link for named roles only, and a draft for editors', () => {
    expect(canOpenReadout(readout, 'Content Manager')).toBe(true);
    expect(canOpenReadout(readout, 'PR Manager')).toBe(false);
    const draft = { status: 'Draft' as const, shareRoles: [] };
    expect(canOpenReadout(draft, 'Campaign Manager')).toBe(canEditResearch('Campaign Manager'));
    expect(canOpenReadout(draft, 'Content Manager')).toBe(false);
  });

  it('builds the shared link under the base path the app is served from', () => {
    expect(readoutLink('https://demo.test', '/marcomm/', 'RDO-001')).toBe('https://demo.test/marcomm/research?readout=RDO-001');
    expect(readoutLink('https://demo.test', '/', 'RDO-001')).toBe('https://demo.test/research?readout=RDO-001');
  });

  it('asks for a one-line summary and an implication on each insight', () => {
    expect(summaryProblem('')).toBeTruthy();
    expect(summaryProblem('two\nlines')).toBeTruthy();
    expect(summaryProblem('x'.repeat(141))).toBeTruthy();
    expect(summaryProblem('One clear line')).toBeNull();
    const errors = validateReadout({ title: '', items: [{ insightId: 'I', summary: '', implication: '' }] });
    expect(errors.summaries.I).toBeTruthy();
    expect(errors.implications.I).toBeTruthy();
    expect(readoutHasErrors(errors)).toBe(true);
    expect(readoutHasErrors(validateReadout({ title: 'T', items: [{ insightId: 'I', summary: 'S', implication: 'M' }] }))).toBe(false);
    expect(validateReadout({ title: 'T', items: [] }).items).toBeTruthy();
  });

  it('keeps sharing with an approver and a named audience', () => {
    expect(readoutShareBlockers(readout, 'CMO')).toEqual([]);
    expect(readoutShareBlockers(readout, 'Campaign Manager')).toContain('Only an approver can share a readout.');
    expect(readoutShareBlockers({ ...readout, shareRoles: [] }, 'CMO')).toContain('Choose the roles it opens for.');
    expect(readoutShareBlockers({ ...readout, items: [] }, 'CMO')).toContain('Add at least one insight.');
  });
});

/* ------------------------------------------------------------------ */
/* The acceptance checks on the real page                              */
/* ------------------------------------------------------------------ */

/* Real renders and many clicks: the default 5s is too tight beside a parallel run. */
describe('the research page', { timeout: 30_000 }, () => {
  const seed = getResearchSeed();
  const edb = getEnterpriseDB();
  const studyNamed = (id: string) => seed.studies.find((s) => s.id === id)?.name ?? id;

  function ScopeTo({ brandId }: { brandId?: string }) {
    const { setScope } = useScope();
    useEffect(() => setScope({ brandId }), [brandId, setScope]);
    return null;
  }

  function mount(role: AppRole, path: string, brandId?: string) {
    localStorage.setItem('marcomm-role', role);
    return render(
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(
          RoleProvider,
          null,
          createElement(
            ScopeProvider,
            null,
            createElement(ScopeTo, { brandId }),
            createElement(DataProvider, null, createElement(ResearchPage)),
          ),
        ),
      ),
    );
  }

  /* From the table itself: a deal's name also titles its open side panel. */
  const rowOf = (text: string) =>
    within(document.querySelector('table') as HTMLElement).getByText(text).closest('tr') as HTMLElement;

  /** Picks from a real Radix select, by keyboard as jsdom has no layout to point at. */
  function choose(trigger: HTMLElement, option: string) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  }

  beforeAll(() => {
    class Observer {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = Observer as unknown as typeof ResizeObserver;
    Element.prototype.scrollIntoView = () => {};
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.releasePointerCapture = () => {};
  });
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('FR-2.1.01: Start stays disabled until a goal and a segment are both present', () => {
    mount('CMO', '/research');
    const start = (id: string) => within(rowOf(studyNamed(id))).getByRole('button', { name: 'Start' });
    expect(start('RST-008')).toBeDisabled();
    expect(start('RST-009')).toBeDisabled();
    expect(start('RST-010')).toBeDisabled();
    expect(start('RST-011')).toBeEnabled();
    expect(within(rowOf(studyNamed('RST-008'))).getByText(/a linked goal and at least one segment/)).toBeInTheDocument();
    fireEvent.click(start('RST-011'));
    expect(within(rowOf(studyNamed('RST-011'))).getByText('In field')).toBeInTheDocument();
  });

  it('FR-2.1.01: Start sits beside the study name, so a wide table cannot clip it', () => {
    mount('CMO', '/research');
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers.slice(0, 2)).toEqual(['Study', 'Status']);
    expect(headers).not.toContain('Sample');
    const cells = within(rowOf(studyNamed('RST-011'))).getAllByRole('cell');
    expect(within(cells[1]).getByRole('button', { name: 'Start' })).toBeInTheDocument();
  });

  it('FR-2.1.01: a retired goal stops a study starting', () => {
    const goal = seed.studies.find((s) => s.id === 'RST-011')?.goalId ?? '';
    localStorage.setItem(
      'marcomm-store:default',
      JSON.stringify({
        __v: 'v1',
        data: { 'strategy.goals': edb.goals.map((g) => (g.id === goal ? { ...g, status: 'Retired' } : g)) },
        audit: [],
      }),
    );
    mount('CMO', '/research');
    expect(within(rowOf(studyNamed('RST-011'))).getByRole('button', { name: 'Start' })).toBeDisabled();
    expect(within(rowOf(studyNamed('RST-011'))).getByText(/Needs a linked goal/)).toBeInTheDocument();
  });

  it('FR-2.1.01: a role that cannot edit gets no Start button', () => {
    mount('Content Manager', '/research');
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New study' })).toBeNull();
  });

  it('FR-2.1.02: the sync that reaches a quota closes the survey and shows a notice', () => {
    mount('CMO', '/research?tab=surveys');
    expect(screen.queryByText(/closed to new responses/)).toBeNull();
    expect(screen.getByText(/The last sync failed/)).toBeInTheDocument();
    expect(screen.getAllByText('Simulated sync').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Retry sync' }));
    expect(screen.getByRole('status')).toHaveTextContent('closed to new responses');
    expect(screen.queryByText(/The last sync failed/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sync results' }));
    expect(screen.getByText(/Succeeded, 0 accepted, \d+ rejected/)).toBeInTheDocument();
  });

  it('FR-2.1.02: the mobile preview follows skip logic', () => {
    mount('CMO', '/research?tab=surveys');
    const phone = within(screen.getByLabelText('Mobile preview'));
    fireEvent.click(phone.getAllByRole('button')[0]);
    fireEvent.click(phone.getByRole('button', { name: 'Next' }));
    expect(phone.getByText('Question 2 of 6')).toBeInTheDocument();
    fireEvent.click(phone.getByRole('button', { name: 'No' }));
    fireEvent.click(phone.getByRole('button', { name: 'Next' }));
    expect(phone.getByText('Question 5 of 6')).toBeInTheDocument();
  });

  it('FR-2.1.02: a draft survey is built, reordered and opened through the real controls', () => {
    mount('CMO', '/research');
    fireEvent.click(within(rowOf(studyNamed('RST-011'))).getByRole('button', { name: 'Start' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Survey builder' }));
    choose(screen.getByLabelText('Survey'), surveyOf('default', 'SVY-003').title);

    const open = screen.getByRole('button', { name: 'Open survey' });
    expect(open).toBeDisabled();
    expect(screen.getByText(/Enter the provider study ID/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Provider study ID'), { target: { value: 'SV_new' } });

    for (const label of ['Single choice', 'Multiple choice', 'Scale', 'Open text']) {
      fireEvent.click(screen.getByRole('button', { name: label }));
    }
    expect(screen.getByLabelText('Question 7 text')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Question 7 text'), { target: { value: 'Anything else?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move question 7 up' }));
    expect(screen.getByLabelText('Question 6 text')).toHaveValue('Anything else?');

    /* Dragging the jump target above its rule breaks it, and saving is refused. */
    fireEvent.click(screen.getByRole('button', { name: 'Move question 3 up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move question 2 up' }));
    expect(screen.getByText('A skip must jump forward.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save survey' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move question 1 down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move question 2 down' }));
    expect(screen.queryByText('A skip must jump forward.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Save survey' }));
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open survey' }));
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.queryByLabelText('Question 1 text')).toBeNull();
  });

  it('FR-2.1.02: dragging a question onto another reorders the draft', () => {
    mount('CMO', '/research?tab=surveys');
    choose(screen.getByLabelText('Survey'), surveyOf('default', 'SVY-003').title);
    const rowFor = (n: number) => screen.getByLabelText(`Question ${n} text`).closest('[draggable="true"]') as HTMLElement;
    const last = (screen.getByLabelText('Question 3 text') as HTMLInputElement).value;
    fireEvent.dragStart(rowFor(3));
    fireEvent.dragOver(rowFor(2));
    fireEvent.drop(rowFor(2));
    expect(screen.getByLabelText('Question 2 text')).toHaveValue(last);
  });

  it('FR-2.1.02: an open survey has no drag handles and no edit fields', () => {
    mount('CMO', '/research?tab=surveys');
    expect(document.querySelector('[draggable="true"]')).toBeNull();
    expect(screen.queryByLabelText('Question 1 text')).toBeNull();
    expect(screen.getByText(/Questions lock once a survey opens/)).toBeInTheDocument();
  });

  it('FR-2.1.02: skip rules and persona quotas are set in the side panel', () => {
    mount('CMO', '/research?tab=surveys');
    choose(screen.getByLabelText('Survey'), surveyOf('default', 'SVY-003').title);
    const first = getPackDB('default').customerPersonas.find(
      (p) => !surveyOf('default', 'SVY-003').quotas.some((q) => q.personaId === p.id),
    );
    choose(screen.getByLabelText('Add a persona quota'), first?.name ?? '');
    const limit = screen.getByLabelText(`Quota for ${first?.name}`);
    expect(limit).toHaveValue(100);
    fireEvent.change(limit, { target: { value: '250' } });
    expect(screen.getByLabelText(`Quota for ${first?.name}`)).toHaveValue(250);
    fireEvent.click(screen.getByRole('button', { name: 'Clear skip rule on question 1' }));
    expect(screen.queryByRole('button', { name: 'Clear skip rule on question 1' })).toBeNull();
    choose(screen.getAllByLabelText('If answer')[0], 'Concept A');
    expect(screen.getByRole('button', { name: 'Clear skip rule on question 1' })).toBeInTheDocument();
  });

  function highlight(phrase: string) {
    const lines = [...document.querySelectorAll<HTMLElement>('[data-line-id]')];
    const line = lines.find((el) => el.textContent?.includes(phrase));
    if (!line) throw new Error(`no line holds ${phrase}`);
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode() as Text | null;
    while (node && !node.data.includes(phrase)) node = walker.nextNode() as Text | null;
    if (!node) throw new Error(`${phrase} is not inside one text node`);
    const from = node.data.indexOf(phrase);
    window.getSelection()?.setBaseAndExtent(node, from, node, from + phrase.length);
    fireEvent.mouseUp(line);
  }

  it('FR-2.1.03: highlighting text applies a code, and the excerpt links to its line', () => {
    mount('CMO', '/research?tab=coding');
    highlight('Procurement asked for three vendors');
    expect(screen.getByText(/Selected: "Procurement asked for three vendors"/)).toBeInTheDocument();
    const row = screen.getByText('Proof before price').closest('div') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Apply' }));
    const quote = screen.getByText(/"Procurement asked for three vendors"/);
    expect(within(quote).getByRole('link', { name: 'Line 2' })).toHaveAttribute(
      'href',
      '/research?tab=coding&transcript=TRN-001&line=L2',
    );
  });

  it('FR-2.1.03: a new code can be created inline from a highlight', () => {
    mount('CMO', '/research?tab=coding');
    highlight('Who had the final word');
    fireEvent.change(screen.getByLabelText('New code name'), { target: { value: 'Decision rights' } });
    fireEvent.change(screen.getByLabelText('Theme'), { target: { value: 'Governance' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add code' }));
    const quote = screen.getByText(/"Who had the final word"/);
    expect(quote).toHaveTextContent('Decision rights');
    expect(quote.closest('div')).toHaveTextContent('Governance (1)');
  });

  it('FR-2.1.03: deleting a code clears it from every excerpt and logs the change', () => {
    mount('CMO', '/research?tab=coding');
    /* It carries a code in each of two themes, so it lists under both. */
    const shared = /"Nobody wanted to be the person who picked the risky option"/;
    expect(screen.getAllByText(shared)).toHaveLength(2);
    expect(screen.queryByText('Change log')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Delete code Proof before price' }));
    const dialog = within(screen.getByRole('dialog'));
    const confirm = dialog.getByRole('button', { name: 'Delete' });
    expect(confirm).toBeDisabled();
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Proof before price' } });
    fireEvent.click(confirm);
    expect(screen.queryByText('Proof before price')).toBeNull();
    expect(screen.queryByText(/"prove the case on evidence rather than on price"/)).toBeNull();
    expect(screen.getAllByText(shared)).toHaveLength(1);
    expect(screen.getByText('Change log')).toBeInTheDocument();
    expect(screen.getByText(/deleted code "Proof before price". 1 excerpts changed, 1 removed/)).toBeInTheDocument();
  });

  it('FR-2.1.03: a role without access to a study cannot open its transcript', () => {
    mount('Content Manager', '/research?tab=coding&transcript=TRN-001');
    expect(screen.queryByText(/Procurement asked for three vendors/)).toBeNull();
    /* XC-019: the transcript is about GridWorks, a brand the role does not hold, so it is
       not offered at all rather than listed and masked. */
    expect(screen.queryByText(/GridWorks Sovereign Cloud/)).toBeNull();
  });

  it('FR-2.1.04: Missing loss reason is a filtered list of closed-lost deals', () => {
    mount('CMO', '/research?tab=winloss');
    const expected = missingLossReason(dealRows(seed.deals, seed.winLossRecords));
    fireEvent.click(screen.getByRole('button', { name: `Missing loss reason (${expected.length})` }));
    const body = screen.getByRole('table').querySelector('tbody') as HTMLElement;
    expect(within(body).getAllByRole('row')).toHaveLength(expected.length);
    for (const deal of expected) expect(within(body).getByText(deal.name)).toBeInTheDocument();
  });

  it('FR-2.1.04: the simulated Salesforce button creates a record that clears the flag', () => {
    mount('CMO', '/research?tab=winloss');
    const deal = dealRows(seed.deals, seed.winLossRecords).find((r) => !r.record);
    if (!deal) throw new Error('no deal without a record');
    fireEvent.click(screen.getByRole('button', { name: deal.name }));
    expect(screen.getByText('Simulated Salesforce record')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create win-loss record' }));
    expect(screen.getByRole('button', { name: 'Save record' })).toBeInTheDocument();
    expect(within(rowOf(deal.name)).queryByText(/Win-loss record/)).toBeNull();
  });

  it('SC-01: a B2C brand gets an explanation instead of win-loss records', () => {
    const b2c = edb.brandProfiles.find((b) => b.businessModel === 'B2C')?.brandId;
    mount('CMO', '/research?tab=winloss', b2c);
    expect(screen.getByText('Win-loss applies to B2B and mixed brands')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('FR-2.1.04: win-loss detail is masked for a role without access', () => {
    holdEveryBrand('Content Manager');
    mount('Content Manager', '/research?tab=winloss');
    const competitor = seed.winLossRecords.find((r) => r.competitor)?.competitor ?? '';
    expect(screen.getAllByText('Restricted').length).toBeGreaterThan(0);
    expect(screen.queryByText(competitor)).toBeNull();
  });

  it('FR-2.1.05: each insight shows its evidence, study and plans, and old ones a badge', () => {
    mount('CMO', '/research?tab=repository');
    const old = seed.insights.find((i) => needsReview(i));
    const fresh = seed.insights.find((i) => !needsReview(i));
    if (!old || !fresh) throw new Error('need both ages');
    expect(within(rowOf(old.title)).getByText('Review')).toBeInTheDocument();
    expect(within(rowOf(fresh.title)).queryByText('Review')).toBeNull();
    expect(within(rowOf(fresh.title)).getByText(studyNamed(fresh.studyId))).toBeInTheDocument();
    expect(within(rowOf(fresh.title)).getByText(fresh.confidence)).toBeInTheDocument();
    /* The rule is about age, so the date has to show its year. */
    expect(within(rowOf(old.title)).getByText(new RegExp(old.capturedOn.slice(0, 4)))).toBeInTheDocument();
  });

  it('FR-2.1.05: search finds evidence a role can read and not evidence it cannot', () => {
    const phrase = 'the person who picked the risky option';
    const searchFor = () => fireEvent.change(screen.getByLabelText('Search insights'), { target: { value: phrase } });
    const first = mount('CMO', '/research?tab=repository');
    searchFor();
    expect(screen.getByRole('table')).toBeInTheDocument();
    first.unmount();
    mount('Content Manager', '/research?tab=repository');
    searchFor();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });

  it('FR-2.1.06: a viewer without access sees the insight with its evidence masked', () => {
    const evidence = 'prove the case on evidence rather than on price';
    const title = seed.insights.find((i) => i.id === 'INS-001')?.title ?? '';
    const first = mount('CMO', '/research?readout=RDO-001');
    expect(screen.getByText(new RegExp(evidence))).toBeInTheDocument();
    first.unmount();
    const { container } = mount('Content Manager', '/research?readout=RDO-001');
    expect(screen.getByText(new RegExp(title))).toBeInTheDocument();
    expect(screen.getAllByText(/masked: this role has no access/).length).toBeGreaterThan(0);
    expect(container.innerHTML).not.toContain(evidence);
  });

  it('FR-2.1.06: the link is read-only and closed to a role it was not shared with', () => {
    const first = mount('CMO', '/research?readout=RDO-001');
    expect(screen.getByText(/Read-only readout/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /save|edit|delete/i })).toBeNull();
    first.unmount();
    mount('PR Manager', '/research?readout=RDO-001');
    expect(screen.getByText('This readout is not open for your role')).toBeInTheDocument();
  });

  it('FR-2.1.06: only an approver can share a draft readout', () => {
    const first = mount('CMO', '/research?tab=readouts');
    const draftTitle = seed.readouts.find((r) => r.status === 'Draft')?.title ?? '';
    const share = () => within(rowOf(draftTitle)).getByRole('button', { name: 'Share' });
    expect(share()).toBeDisabled();
    expect(within(rowOf(draftTitle)).getByText('Choose the roles it opens for.')).toBeInTheDocument();
    first.unmount();
    mount('Campaign Manager', '/research?tab=readouts');
    expect(within(rowOf(draftTitle)).getByText('Only an approver can share a readout.')).toBeInTheDocument();
  });

  describe('list conventions', () => {
    const menu = (name: string) => fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' });
    const firstCells = () => [...document.querySelectorAll('tbody tr')].map((row) => row.querySelector('td')?.textContent ?? '');

    it('sorts on a column header, in both directions', () => {
      mount('CMO', '/research');
      const ascending = firstCells();
      fireEvent.click(screen.getByRole('button', { name: 'Study' }));
      expect(firstCells()).toEqual([...ascending].reverse());
    });

    it('filters on what the row shows', () => {
      mount('CMO', '/research');
      fireEvent.change(screen.getByLabelText('Filter this list'), { target: { value: studyNamed('RST-006') } });
      expect(document.querySelectorAll('tbody tr')).toHaveLength(1);
    });

    it('hides a column from the table and from the export', () => {
      vi.mocked(exportCsv).mockClear();
      mount('CMO', '/research');
      menu('Columns');
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Owner' }));
      fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
      expect(screen.queryByRole('columnheader', { name: 'Owner' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Export CSV', hidden: true }));
      const rows = vi.mocked(exportCsv).mock.calls[0][1];
      expect(Object.keys(rows[0])).not.toContain('Owner');
      expect(Object.keys(rows[0])).toContain('Study');
    });

    it('restores a saved view, including the filter the parent owns', () => {
      mount('CMO', '/research?tab=winloss');
      fireEvent.click(screen.getByRole('button', { name: /^Missing loss reason/ }));
      const count = document.querySelectorAll('tbody tr').length;
      menu('Saved views');
      fireEvent.change(screen.getByLabelText('View name'), { target: { value: 'Chase list' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
      fireEvent.click(screen.getByRole('button', { name: /^All closed deals/, hidden: true }));
      expect(document.querySelectorAll('tbody tr').length).toBeGreaterThan(count);
      menu('Saved views');
      fireEvent.click(screen.getByRole('menuitem', { name: /Chase list/ }));
      expect(document.querySelectorAll('tbody tr')).toHaveLength(count);
    });

    it('exports masked values as masked', () => {
      vi.mocked(exportCsv).mockClear();
      holdEveryBrand('Content Manager');
      mount('Content Manager', '/research?tab=winloss');
      fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
      const text = JSON.stringify(vi.mocked(exportCsv).mock.calls[0][1]);
      expect(text).toContain('Restricted');
      for (const record of seed.winLossRecords) if (record.competitor) expect(text).not.toContain(record.competitor);
    });

    it('does not find a masked value through the list filter', () => {
      mount('Content Manager', '/research?tab=winloss');
      const competitor = seed.winLossRecords.find((r) => r.competitor)?.competitor ?? '';
      fireEvent.change(screen.getByLabelText('Filter this list'), { target: { value: competitor } });
      expect(document.querySelectorAll('tbody tr')).toHaveLength(0);
    });
  });

  it('every empty scope offers a way out', () => {
    const b2c = edb.brandProfiles.find((b) => b.businessModel === 'B2C')?.brandId;
    mount('CMO', '/research?tab=winloss', b2c);
    fireEvent.click(screen.getByRole('button', { name: 'Clear scope' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('labels every KPI tile with its source and shows the active scope', () => {
    mount('CMO', '/research');
    expect(screen.getAllByText(/Seeded data/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Simulated Salesforce/)).toBeInTheDocument();
    expect(screen.getByText(/Scope: All brands · All business units · All regions/)).toBeInTheDocument();
  });
});
