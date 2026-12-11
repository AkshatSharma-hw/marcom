/**
 * M9.3 Learning and Knowledge Base: each FR's acceptance check, proved on every
 * pack, then proved again through the mounted page where the check is about
 * behaviour (a blocked submit, a live suggestion, a masked value).
 */

import { createElement, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { LessonSuggestions } from '@/components/learning/LessonSuggestions';
import { getEnterpriseDB } from '@/data/enterprise';
import {
  LEARNING_COLLECTIONS,
  MASKED_LABEL,
  REVIEW_TAG_KINDS,
  approveReview,
  assertLearningLinks,
  buildPlaybook,
  buildReview,
  buildStopRecord,
  canApproveReview,
  canDeleteReview,
  canEditReview,
  canEditStopRecord,
  canMaintainPlaybook,
  canSeeBrand,
  canWriteReview,
  canWriteStopRecord,
  currentVersion,
  decisionsAwaitingRecord,
  draftFromPlaybook,
  draftFromReview,
  emptyPlaybookDraft,
  emptyReviewDraft,
  emptyTags,
  getLearningSeed,
  learningAccess,
  learningKpis,
  learningScopeLabel,
  lessonSourcesFor,
  maskedBudget,
  matchesQuery,
  newPlaybookVersion,
  openStopForm,
  playbookNeedsReview,
  playbookSources,
  programInScope,
  reviewHasTag,
  reviewInScope,
  reviewTagRefs,
  searchReviews,
  stepsFromReviews,
  stopDraftFor,
  stopLinkOutcome,
  suggestForCampaign,
  suggestForIntake,
  tagCount,
  tagFacets,
  tagOptions,
  tagRef,
  unspentBudget,
  validatePlaybookDraft,
  validateReviewDraft,
  validateReviewSubmission,
  validateStopDraft,
  visiblePlaybooks,
  visiblePrograms,
  visibleReviews,
  type LearningAccess,
  type LearningReview,
  type Playbook,
  type ReviewDraft,
  type ReviewFilters,
  type ReviewLookup,
  type StopContext,
  type StopDraft,
} from '@/data/enterprise/learning';
import {
  LOOP_COLLECTIONS,
  getLoopSeed,
  type Program,
  type ProgramDecision,
  type StopRecord,
} from '@/data/enterprise/loop';
import { closeBlockers, missingStopRecord, stopRecordPath } from '@/data/enterprise/programs';
import { MAX_LESSON_SUGGESTIONS, emptyIntakeForm, getPlanningSeed, openAndAttachLesson, suggestLessons } from '@/data/enterprise/planning';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign } from '@/data/types';
import { exportCsv } from '@/lib/csv';
import { fmtCurrency } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import CampaignList from '@/pages/CampaignList';
import LearningPage from '@/pages/LearningPage';
import PlanningPage from '@/pages/PlanningPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

vi.mock('@/lib/csv', () => ({ exportCsv: vi.fn() }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

const packContext = (pack: (typeof PACKS)[number]) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getLearningSeed(pack);
  const loop = getLoopSeed(pack);
  const options = tagOptions(db, edb, edb.focusAreas);
  const lookup: ReviewLookup = { options, db };
  const stops: StopContext = { programs: loop.programs, decisions: loop.decisions, stopRecords: loop.stopRecords };
  return { db, edb, seed, loop, options, lookup, stops };
};

const NO_FILTERS: ReviewFilters = { query: '', status: '', learnedFrom: '', tags: [] };

const OPEN: LearningAccess = { restricted: false, brandIds: [], budgetVisible: true };

/** A draft that passes every check. */
function completeDraft(overrides: Partial<ReviewDraft> = {}): ReviewDraft {
  return {
    title: 'Spring launch review',
    campaignId: '',
    brandId: '',
    ownerStakeholderId: 'STK-001',
    learnedFrom: 'Win',
    whatWorked: 'The proof point held.',
    whatSlipped: 'Assets ran late.',
    whatToChange: 'Book review earlier.',
    lessons: ['Book review when the brief lands.'],
    tags: { ...emptyTags(), channel: ['email'] },
    ...overrides,
  };
}

function review(overrides: Partial<LearningReview> = {}): LearningReview {
  return {
    id: 'PLR-X',
    title: 'A review',
    focusAreaId: 'F1',
    channelKind: 'email',
    brandId: 'B1',
    campaignId: '',
    ownerStakeholderId: 'STK-001',
    completedOn: '2026-05-01',
    whatWorked: 'w',
    whatSlipped: 's',
    whatToChange: 'c',
    businessUnitId: 'U1',
    regionIds: ['R1'],
    learnedFrom: 'Win',
    lessons: ['A lesson'],
    tags: { ...emptyTags(), channel: ['email'], focusArea: ['F1'] },
    status: 'Approved',
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* Seeding on every pack                                               */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('seed on the %s pack', (pack) => {
  const { db, edb, seed, loop, options, lookup, stops } = packContext(pack);

  it('holds together', () => {
    expect(assertLearningLinks(seed, db, edb, pack)).toEqual([]);
  });

  it('seeds from the same ids M1.2 carried, with the same text', () => {
    for (const planned of getPlanningSeed(pack).reviews) {
      const live = seed.reviews.find((r) => r.id === planned.id) as LearningReview;
      expect(live, planned.id).toBeTruthy();
      expect(live).toMatchObject(planned);
      expect(live.tags.channel).toContain(planned.channelKind);
      expect(live.tags.focusArea).toContain(planned.focusAreaId);
    }
  });

  it('gives every published review a lesson, a status and all its tag kinds', () => {
    const published = seed.reviews.filter((r) => r.status !== 'Draft');
    expect(published.length).toBeGreaterThan(10);
    for (const r of published) {
      expect(r.lessons.length, r.id).toBeGreaterThan(0);
      expect(tagCount(r.tags), r.id).toBeGreaterThan(0);
      for (const kind of ['channel', 'segment', 'stage', 'focusArea', 'persona'] as const) {
        expect(r.tags[kind].length, `${r.id} ${kind}`).toBeGreaterThan(0);
      }
    }
    expect(seed.reviews.some((r) => r.brandId && r.tags.product.length > 0)).toBe(true);
  });

  it('seeds a status mix, an enterprise-wide review and one draft that cannot submit', () => {
    expect(new Set(seed.reviews.map((r) => r.status))).toEqual(new Set(['Draft', 'Submitted', 'Approved']));
    expect(seed.reviews.filter((r) => !r.brandId).length).toBeGreaterThan(0);
    const draft = seed.reviews.find((r) => r.status === 'Draft') as LearningReview;
    const errors = validateReviewSubmission(draftFromReview(draft));
    expect(errors.lessons).toBeTruthy();
    expect(errors.tags).toBeTruthy();
  });

  it('reads in the pack\'s own language', () => {
    const campaignNames = db.campaigns.map((c) => c.name);
    const branded = seed.reviews.filter((r) => r.campaignId);
    expect(branded.every((r) => campaignNames.some((name) => r.title.startsWith(name)))).toBe(true);
    const lead = seed.playbooks[0];
    expect(currentVersion(lead).title).toContain(db.brands.find((b) => b.id === lead.brandId)?.name);
  });

  it('draws lessons from wins and losses for B2B and promotions and launches for B2C', () => {
    for (const r of seed.reviews.filter((x) => x.brandId)) {
      expect(lessonSourcesFor(r.brandId, edb), r.id).toContain(r.learnedFrom);
    }
    for (const profile of edb.brandProfiles) {
      const sources = lessonSourcesFor(profile.brandId, edb);
      if (profile.businessModel === 'B2B') expect(sources).toEqual(['Win', 'Loss']);
      if (profile.businessModel === 'B2C') expect(sources).toEqual(['Promotion', 'Launch']);
    }
  });

  it('seeds about three playbooks from approved reviews, one over 12 months old', () => {
    expect(seed.playbooks).toHaveLength(3);
    for (const playbook of seed.playbooks) {
      const current = currentVersion(playbook);
      expect(current.steps.length, playbook.id).toBeGreaterThan(0);
      expect(current.version).toBe(playbook.versions.length);
      for (const id of current.sourceReviewIds) {
        expect(seed.reviews.find((r) => r.id === id)?.status, id).toBe('Approved');
      }
    }
    expect(seed.playbooks.filter((p) => playbookNeedsReview(p))).toHaveLength(1);
    expect(seed.playbooks.some((p) => p.versions.length > 1)).toBe(true);
  });

  it('FR-9.3.02: a search for any tag returns every review carrying it', () => {
    const facets = tagFacets(seed.reviews, options);
    expect(new Set(facets.map((f) => f.kind)).size).toBe(7);
    for (const facet of facets) {
      const carrying = seed.reviews.filter((r) => reviewHasTag(r, facet.ref));
      expect(carrying.length, facet.ref).toBe(facet.count);
      const byText = searchReviews(seed.reviews, { ...NO_FILTERS, query: facet.label }, lookup);
      const byFilter = searchReviews(seed.reviews, { ...NO_FILTERS, tags: [facet.ref] }, lookup);
      expect(byFilter, facet.ref).toEqual(carrying);
      expect(byText.map((r) => r.id), facet.label).toEqual(expect.arrayContaining(carrying.map((r) => r.id)));
    }
  });

  it('FR-1.2.06: intake sees what M1.2 suggested before, as live records, once approved (LRN-003)', () => {
    const planned = getPlanningSeed(pack).reviews;
    const approved = new Set(seed.reviews.filter((r) => r.status === 'Approved').map((r) => r.id));
    for (const request of edb.intakeRequests) {
      const before = suggestLessons(planned, request.focusAreaId, request.channelKind).map((r) => r.id).filter((id) => approved.has(id));
      const after = suggestForIntake(seed.reviews, request.focusAreaId, request.channelKind).map((r) => r.id);
      expect(after.slice(0, before.length), request.id).toEqual(before);
      expect(after.every((id) => approved.has(id)), request.id).toBe(true);
    }
  });

  it('FR-9.3.03: the stop seed holds a recorded stop and one that blocks closing', () => {
    expect(seed).toBeTruthy();
    const awaiting = decisionsAwaitingRecord(loop.decisions, loop.stopRecords);
    expect(awaiting).toHaveLength(1);
    const blocked = loop.programs.find((p) => p.id === awaiting[0].programId) as Program;
    expect(missingStopRecord(blocked, loop.decisions, loop.stopRecords)).toBe(true);
    const recorded = loop.programs.find((p) => p.id === loop.stopRecords[0].programId) as Program;
    expect(missingStopRecord(recorded, loop.decisions, loop.stopRecords)).toBe(false);
    expect(openStopForm(blocked.id, stops, db).kind).toBe('new');
  });

  it('FR-9.3.03: prefills from the live decision, and within the program budget', () => {
    const [decision] = decisionsAwaitingRecord(loop.decisions, loop.stopRecords);
    const program = loop.programs.find((p) => p.id === decision.programId) as Program;
    const draft = stopDraftFor(decision, program, db);
    expect(draft).toMatchObject({
      programId: program.id,
      decisionId: decision.id,
      reason: decision.reason,
      evidence: decision.evidenceLink,
      decisionOwnerStakeholderId: decision.ownerStakeholderId,
      recordedOn: TODAY,
    });
    const unspent = unspentBudget(program, db);
    expect(unspent).toBeGreaterThanOrEqual(0);
    expect(unspent).toBeLessThanOrEqual(program.budget);
    expect(validateStopDraft(draft, stops)).toEqual({});
  });

  it('keeps an Agency User to assigned brands plus shared records, and masks the budget', () => {
    const access = learningAccess(db, 'Agency User');
    const assigned = db.stakeholders.find((s) => s.role === 'Agency User')?.brandIds as string[];
    expect(access.restricted).toBe(true);
    expect(access.brandIds).toEqual(assigned);
    const seen = visibleReviews(seed.reviews, access, {});
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.length).toBeLessThan(seed.reviews.length);
    expect(seen.every((r) => !r.brandId || assigned.includes(r.brandId))).toBe(true);
    expect(seen.some((r) => !r.brandId)).toBe(true);
    expect(visiblePrograms(loop.programs, access, {}, db.campaigns).every((p) => assigned.includes(p.brandId))).toBe(true);
    expect(visiblePlaybooks(seed.playbooks, access, {}).every((p) => !p.brandId || assigned.includes(p.brandId))).toBe(true);
    expect(maskedBudget(96000, access)).toBe(MASKED_LABEL);
  });
});

/* ------------------------------------------------------------------ */
/* FR-9.3.01 Review form                                               */
/* ------------------------------------------------------------------ */

describe('FR-9.3.01 post-launch review form', () => {
  const campaign = getPackDB('default').campaigns[0];

  it('accepts a complete form', () => {
    expect(validateReviewSubmission(completeDraft())).toEqual({});
    expect(buildReview(completeDraft(), 'Submitted', [], TODAY)).toMatchObject({ ok: true });
  });

  it('refuses a submission with no lesson', () => {
    for (const lessons of [[], [''], ['   ', '\n']]) {
      const result = buildReview(completeDraft({ lessons }), 'Submitted', []);
      expect(result.ok).toBe(false);
      expect(result.ok === false && result.errors.lessons).toBeTruthy();
    }
  });

  it('refuses a submission with no tag, and a brand alone is not a tag', () => {
    const result = buildReview(completeDraft({ tags: emptyTags(), brandId: 'BRD-001' }), 'Submitted', []);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors.tags).toBeTruthy();
  });

  it('accepts any one tag kind', () => {
    for (const kind of REVIEW_TAG_KINDS) {
      const tags = { ...emptyTags(), [kind]: ['X'] };
      expect(validateReviewSubmission(completeDraft({ tags })).tags, kind).toBeUndefined();
    }
  });

  it('asks for the three narrative fields before submitting', () => {
    const errors = validateReviewSubmission(completeDraft({ whatWorked: ' ', whatSlipped: '', whatToChange: '' }));
    expect(Object.keys(errors).sort()).toEqual(['whatSlipped', 'whatToChange', 'whatWorked']);
  });

  it('lets an unfinished review save as a draft with only a title', () => {
    const empty = emptyReviewDraft('', 'STK-001', getEnterpriseDB('default'));
    expect(validateReviewDraft(empty).title).toBeTruthy();
    const titled = { ...empty, title: 'In progress' };
    expect(buildReview(titled, 'Draft', [])).toMatchObject({ ok: true, record: { status: 'Draft', completedOn: '' } });
    expect(buildReview(titled, 'Submitted', []).ok).toBe(false);
  });

  it('takes the brand, unit and regions from the campaign and the scalars from the first tags', () => {
    const tags = { ...emptyTags(), channel: ['web', 'email'], focusArea: ['F2'] };
    const result = buildReview(completeDraft({ campaignId: campaign.id, brandId: 'OTHER', tags }), 'Submitted', [campaign], '2026-08-01');
    expect(result).toMatchObject({
      ok: true,
      record: {
        brandId: campaign.brandId,
        businessUnitId: campaign.businessUnitId,
        regionIds: campaign.regionIds,
        channelKind: 'web',
        focusAreaId: 'F2',
        completedOn: '2026-08-01',
        status: 'Submitted',
      },
    });
  });

  it('keeps the date when a submitted review is corrected', () => {
    const edited = draftFromReview(review({ status: 'Submitted', completedOn: '2026-03-02' }));
    expect(buildReview(edited, 'Submitted', [], '2026-08-13')).toMatchObject({ record: { completedOn: '2026-03-02' } });
  });

  it('holds writing to program owners and approval to marketing operations', () => {
    expect(canWriteReview('Campaign Manager')).toBe(true);
    expect(canWriteReview('Brand Manager')).toBe(true);
    expect(canWriteReview('Agency User')).toBe(false);
    expect(canWriteReview('Content Manager')).toBe(false);
    /* LRN-004, XC-020: marketing operations is the CMO; the Platform Admin reads. */
    expect(canApproveReview('CMO')).toBe(true);
    expect(canApproveReview('Platform Admin')).toBe(false);
    expect(canWriteReview('Platform Admin')).toBe(false);
    expect(canApproveReview('Campaign Manager')).toBe(false);
  });

  it('approves only a submitted review, and an approved one stops changing', () => {
    expect(approveReview(review({ status: 'Draft' }), 'CMO', 'A').ok).toBe(false);
    expect(approveReview(review({ status: 'Submitted' }), 'Campaign Manager', 'A').ok).toBe(false);
    expect(approveReview(review({ status: 'Submitted' }), 'Platform Admin', 'A').ok).toBe(false);
    expect(approveReview(review({ status: 'Submitted' }), 'CMO', 'A', '2026-08-13')).toEqual({
      ok: true,
      patch: { status: 'Approved', approvedBy: 'A', approvedOn: '2026-08-13' },
    });
    expect(canEditReview(review({ status: 'Approved' }), 'CMO')).toBe(false);
    expect(canEditReview(review({ status: 'Submitted' }), 'CMO')).toBe(true);
    expect(canDeleteReview(review({ status: 'Submitted' }), 'CMO')).toBe(false);
    expect(canDeleteReview(review({ status: 'Draft' }), 'CMO')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* FR-9.3.02 Search and suggestions                                    */
/* ------------------------------------------------------------------ */

describe('FR-9.3.02 search and suggestions', () => {
  const { lookup } = packContext('default');

  it('matches every word in any order, ignoring case', () => {
    expect(matchesQuery('Book the review slot', 'REVIEW book')).toBe(true);
    expect(matchesQuery('Book the review slot', 'review media')).toBe(false);
    expect(matchesQuery('anything', '   ')).toBe(true);
  });

  it('searches the narrative, the lessons and the links', () => {
    const rows = [review({ id: 'A', lessons: ['Freeze the audience early'] }), review({ id: 'B', whatSlipped: 'Legal ran late' })];
    expect(searchReviews(rows, { ...NO_FILTERS, query: 'freeze' }, lookup).map((r) => r.id)).toEqual(['A']);
    expect(searchReviews(rows, { ...NO_FILTERS, query: 'legal late' }, lookup).map((r) => r.id)).toEqual(['B']);
  });

  it('finds a tag on any position, not just the first', () => {
    const rows = [review({ id: 'A', tags: { ...emptyTags(), channel: ['web', 'podcast'] } })];
    expect(searchReviews(rows, { ...NO_FILTERS, query: 'podcast' }, lookup).map((r) => r.id)).toEqual(['A']);
    expect(searchReviews(rows, { ...NO_FILTERS, tags: [tagRef('channel', 'podcast')] }, lookup)).toHaveLength(1);
  });

  it('finds drafts too, and combines filters', () => {
    const rows = [
      review({ id: 'A', status: 'Draft' }),
      review({ id: 'B', status: 'Approved', learnedFrom: 'Loss' }),
    ];
    const ref = tagRef('channel', 'email');
    expect(searchReviews(rows, { ...NO_FILTERS, tags: [ref] }, lookup)).toHaveLength(2);
    expect(searchReviews(rows, { ...NO_FILTERS, tags: [ref], status: 'Draft' }, lookup).map((r) => r.id)).toEqual(['A']);
    expect(searchReviews(rows, { ...NO_FILTERS, learnedFrom: 'Loss' }, lookup).map((r) => r.id)).toEqual(['B']);
  });

  it('needs every chosen tag', () => {
    const rows = [review({ id: 'A' }), review({ id: 'B', tags: { ...emptyTags(), channel: ['email'] } })];
    const refs = [tagRef('channel', 'email'), tagRef('focusArea', 'F1')];
    expect(searchReviews(rows, { ...NO_FILTERS, tags: refs }, lookup).map((r) => r.id)).toEqual(['A']);
  });

  it('counts brand as a tag to search by', () => {
    const rows = [review({ id: 'A', brandId: 'B1' }), review({ id: 'B', brandId: '' })];
    expect(reviewTagRefs(rows[0])).toContain(tagRef('brand', 'B1'));
    expect(reviewHasTag(rows[1], tagRef('brand', 'B1'))).toBe(false);
    expect(searchReviews(rows, { ...NO_FILTERS, tags: [tagRef('brand', 'B1')] }, lookup).map((r) => r.id)).toEqual(['A']);
  });

  it('suggests on intake from the tags, newest first, capped, and never a draft', () => {
    const many = Array.from({ length: 8 }, (_, i) => review({ id: `R${i}`, completedOn: `2026-0${i + 1}-01` }));
    const ids = suggestForIntake([...many, review({ id: 'D', status: 'Draft', completedOn: '2026-12-01' })], 'F1', 'email').map((r) => r.id);
    expect(ids).toEqual(['R7', 'R6', 'R5', 'R4', 'R3']);
    expect(ids).toHaveLength(MAX_LESSON_SUGGESTIONS);
    expect(suggestForIntake(many, '', 'email')).toEqual([]);
    expect(suggestForIntake(many, 'F1', '')).toEqual([]);
    const second = review({ id: 'S', channelKind: 'web', tags: { ...emptyTags(), channel: ['web', 'email'], focusArea: ['F1'] } });
    expect(suggestForIntake([second], 'F1', 'email').map((r) => r.id)).toEqual(['S']);
  });

  it('keeps one action to open and attach a live review on intake', () => {
    const live = review({ id: 'NEW' });
    const result = openAndAttachLesson(emptyIntakeForm(), 'NEW', [live]);
    expect(result?.review).toBe(live);
    expect(result?.form.lessonIds).toEqual(['NEW']);
  });

  it('suggests in campaign setup on brand, with enterprise-wide reviews shared', () => {
    const own = review({ id: 'OWN', brandId: 'B1' });
    const other = review({ id: 'OTHER', brandId: 'B2' });
    const shared = review({ id: 'SHARED', brandId: '' });
    const draft = review({ id: 'DRAFT', brandId: 'B1', status: 'Draft' });
    const ids = suggestForCampaign([other, shared, own, draft], { brandId: 'B1' }).map((r) => r.id);
    expect(ids).toEqual(['OWN', 'SHARED']);
    expect(suggestForCampaign([own], {})).toEqual([]);
  });

  it('adds channel or focus area where the draft has them, closest match first', () => {
    const both = review({ id: 'BOTH' });
    const channelOnly = review({ id: 'CHANNEL', tags: { ...emptyTags(), channel: ['email'] } });
    const focusOnly = review({ id: 'FOCUS', tags: { ...emptyTags(), focusArea: ['F1'] } });
    const neither = review({ id: 'NEITHER', tags: { ...emptyTags(), channel: ['web'] } });
    const rows = [channelOnly, focusOnly, neither, both];
    const ids = suggestForCampaign(rows, { brandId: 'B1', channelKind: 'email', focusAreaId: 'F1' }).map((r) => r.id);
    expect(ids[0]).toBe('BOTH');
    expect(ids).not.toContain('NEITHER');
    expect(ids).toHaveLength(3);
    expect(suggestForCampaign(rows, { brandId: 'B1', channelKind: 'email' }).map((r) => r.id).sort()).toEqual(['BOTH', 'CHANNEL']);
  });
});

/* ------------------------------------------------------------------ */
/* Scope and access                                                    */
/* ------------------------------------------------------------------ */

describe('scope and access', () => {
  it('shows a review with no brand under every brand scope', () => {
    const shared = review({ brandId: '', businessUnitId: '', regionIds: [] });
    expect(reviewInScope(shared, { brandId: 'B9', businessUnitId: 'U9', regionId: 'R9' })).toBe(true);
    expect(reviewInScope(review(), { brandId: 'B9' })).toBe(false);
    expect(reviewInScope(review(), { brandId: 'B1', businessUnitId: 'U9' })).toBe(false);
    expect(reviewInScope(review(), { brandId: 'B1', businessUnitId: 'U1', regionId: 'R9' })).toBe(false);
    expect(reviewInScope(review(), { brandId: 'B1', businessUnitId: 'U1', regionId: 'R1' })).toBe(true);
  });

  it('applies the brand rule to playbooks too', () => {
    const version = currentVersion(getLearningSeed('default').playbooks[0]);
    const shared: Playbook = { id: 'A', brandId: '', productIds: [], versions: [version] };
    const own: Playbook = { id: 'B', brandId: 'B1', productIds: [], versions: [version] };
    expect(visiblePlaybooks([shared, own], OPEN, { brandId: 'B2' }).map((p) => p.id)).toEqual(['A']);
    expect(visiblePlaybooks([shared, own], OPEN, { brandId: 'B1' })).toHaveLength(2);
  });

  it('scopes a program by its campaigns\' regions', () => {
    const program = { id: 'P', brandId: 'B1', businessUnitId: 'U1', campaignIds: ['C1'] } as Program;
    const campaigns = [{ id: 'C1', regionIds: ['R1'] }];
    expect(programInScope(program, { regionId: 'R1' }, campaigns)).toBe(true);
    expect(programInScope(program, { regionId: 'R2' }, campaigns)).toBe(false);
    expect(programInScope(program, { brandId: 'B2' }, campaigns)).toBe(false);
    expect(programInScope(program, { businessUnitId: 'U2' }, campaigns)).toBe(false);
  });

  it('fails closed when an agency has no assignment', () => {
    const access = learningAccess({ stakeholders: [] }, 'Agency User');
    expect(canSeeBrand(access, 'B1')).toBe(false);
    expect(canSeeBrand(access, '')).toBe(false);
    expect(visibleReviews([review({ brandId: '' })], access, {})).toEqual([]);
  });

  it('leaves other roles unrestricted, with the budget showing', () => {
    const access = learningAccess(getPackDB('default'), 'Campaign Manager');
    expect(access).toEqual({ restricted: false, brandIds: [], budgetVisible: true });
    expect(maskedBudget(96000, access)).toBe(96000);
  });

  it('names the active scope for the page header', () => {
    const db = getPackDB('default');
    /* XC-003: one format on every page, brand · business unit · region. */
    expect(learningScopeLabel({}, db)).toBe('All brands · All business units · All regions');
    expect(learningScopeLabel({ brandId: db.brands[0].id }, db)).toBe(`${db.brands[0].name} · All business units · All regions`);
  });
});

/* ------------------------------------------------------------------ */
/* FR-9.3.03 Stop records                                              */
/* ------------------------------------------------------------------ */

describe('FR-9.3.03 stop record', () => {
  const { db, loop, stops } = packContext('default');
  const [pendingDecision] = decisionsAwaitingRecord(loop.decisions, loop.stopRecords);
  const pendingProgram = loop.programs.find((p) => p.id === pendingDecision.programId) as Program;
  const closedRecord = loop.stopRecords[0];
  const draft = (): StopDraft => stopDraftFor(pendingDecision, pendingProgram, db);

  it('refuses a program with no Stop decision, or one that does not exist', () => {
    const scale = loop.decisions.find((d) => d.decision === 'Scale') as ProgramDecision;
    const refused = openStopForm(scale.programId, stops, db);
    expect(refused.kind).toBe('refused');
    expect(refused.kind === 'refused' && refused.error).toMatch(/no Stop decision/);
    expect(openStopForm('PRG-999', stops, db).kind).toBe('refused');
  });

  it('opens the existing record instead of a second one', () => {
    const opening = openStopForm(closedRecord.programId, stops, db);
    expect(opening.kind === 'existing' && opening.record.id).toBe(closedRecord.id);
  });

  it('lists a standing Stop with no record, and only that', () => {
    expect(decisionsAwaitingRecord(loop.decisions, loop.stopRecords)).toEqual([pendingDecision]);
    const record = { ...closedRecord, id: 'STP-002', decisionId: pendingDecision.id, programId: pendingProgram.id };
    expect(decisionsAwaitingRecord(loop.decisions, [...loop.stopRecords, record])).toEqual([]);
  });

  it('agrees with M9.2\'s close rule, before and after the record is saved', () => {
    const active = { ...pendingProgram, status: 'Active' as const };
    expect(closeBlockers(active, loop.decisions, loop.stopRecords)[0]).toMatch(/stop record/);
    const result = buildStopRecord(draft(), stops);
    if (result.ok === false) throw new Error('The prefilled draft should pass.');
    expect(closeBlockers(active, loop.decisions, [...loop.stopRecords, { ...result.record, id: 'STP-002' }])).toEqual([]);
  });

  it('lets go of a Stop that a later decision replaced, as M9.2 does', () => {
    const later: ProgramDecision = { ...pendingDecision, id: 'DEC-901', decision: 'Fix', decidedOn: '2026-08-12' };
    const decisions = [...loop.decisions, later];
    expect(missingStopRecord(pendingProgram, decisions, loop.stopRecords)).toBe(false);
    expect(decisionsAwaitingRecord(decisions, loop.stopRecords)).toEqual([]);
    const sameDay: ProgramDecision = { ...pendingDecision, id: 'DEC-1000', decision: 'Stop' };
    expect(decisionsAwaitingRecord([...loop.decisions, sameDay], loop.stopRecords)).toEqual([sameDay]);
  });

  it('reads the decision live, so a Stop made in M9.2 can take a record at once', () => {
    const scale = loop.decisions.find((d) => d.decision === 'Scale') as ProgramDecision;
    const live: ProgramDecision = { ...scale, id: 'DEC-900', decision: 'Stop' };
    const opening = openStopForm(scale.programId, { ...stops, decisions: [...loop.decisions, live] }, db);
    expect(opening.kind === 'new' && opening.decision.id).toBe('DEC-900');
  });

  it('needs the reason, evidence, owner and a real budget figure', () => {
    const errors = validateStopDraft({ ...draft(), reason: ' ', evidence: '', decisionOwnerStakeholderId: '', budgetText: '' }, stops);
    expect(Object.keys(errors).sort()).toEqual(['budgetText', 'decisionOwnerStakeholderId', 'evidence', 'reason']);
    for (const budgetText of ['abc', '-1', '  ']) {
      expect(validateStopDraft({ ...draft(), budgetText }, stops).budgetText, budgetText).toBeTruthy();
    }
    expect(validateStopDraft({ ...draft(), budgetText: String(pendingProgram.budget + 1) }, stops).budgetText).toMatch(/more than the program budget/);
    expect(validateStopDraft({ ...draft(), budgetText: '0' }, stops)).toEqual({});
  });

  it('refuses a record not tied to a Stop decision on this program, and a duplicate', () => {
    const scale = loop.decisions.find((d) => d.decision === 'Scale') as ProgramDecision;
    expect(validateStopDraft({ ...draft(), decisionId: scale.id }, stops).decisionId).toBeTruthy();
    expect(validateStopDraft({ ...draft(), programId: scale.programId }, stops).decisionId).toBeTruthy();
    const dupe = { ...draft(), decisionId: closedRecord.decisionId, programId: closedRecord.programId };
    expect(validateStopDraft(dupe, stops).decisionId).toMatch(/already has/);
    expect(buildStopRecord(dupe, stops).ok).toBe(false);
    expect(validateStopDraft({ ...dupe, id: closedRecord.id }, stops).decisionId).toBeUndefined();
  });

  it('stores the amount as a number', () => {
    const result = buildStopRecord({ ...draft(), budgetText: '12500' }, stops);
    expect(result).toMatchObject({ ok: true, record: { budgetReleased: 12500, decisionId: pendingDecision.id } });
  });

  it('lets the M9.2 roles write, and fixes a record once its program is closed', () => {
    expect(canWriteStopRecord('Executive')).toBe(true);
    expect(canWriteStopRecord('Agency User')).toBe(false);
    expect(canEditStopRecord(pendingProgram, 'CMO')).toBe(true);
    expect(canEditStopRecord({ ...pendingProgram, status: 'Closed' }, 'CMO')).toBe(false);
  });

  it('explains the deep link to anyone it cannot open for', () => {
    const agency = learningAccess(db, 'Agency User');
    const unassigned = loop.programs.find((p) => !agency.brandIds.includes(p.brandId)) as Program;
    expect(stopLinkOutcome(unassigned.id, stops, db, agency, 'Agency User').notice).toMatch(/outside your assigned brands/);
    expect(stopLinkOutcome(pendingProgram.id, stops, db, OPEN, 'Content Manager').notice).toMatch(/can read stop records/);
    expect(stopLinkOutcome(pendingProgram.id, stops, db, OPEN, 'CMO').draft?.decisionId).toBe(pendingDecision.id);
    expect(stopLinkOutcome(closedRecord.programId, stops, db, OPEN, 'CMO').notice).toMatch(/is closed/);
  });
});

/* ------------------------------------------------------------------ */
/* FR-9.3.04 Playbooks                                                 */
/* ------------------------------------------------------------------ */

describe('FR-9.3.04 playbooks', () => {
  const seed = getLearningSeed('default');
  const stale = seed.playbooks.find((p) => playbookNeedsReview(p)) as Playbook;
  const fresh = seed.playbooks.find((p) => !playbookNeedsReview(p)) as Playbook;
  const savedOn = (date: string): Playbook => ({
    ...stale,
    versions: [{ ...currentVersion(stale), savedOn: date }],
  });

  it('prompts only past 12 months', () => {
    expect(playbookNeedsReview(savedOn('2025-08-12'), '2026-08-13')).toBe(true);
    expect(playbookNeedsReview(savedOn('2025-08-13'), '2026-08-13')).toBe(false);
    expect(playbookNeedsReview(savedOn('2025-08-14'), '2026-08-13')).toBe(false);
    expect(playbookNeedsReview(savedOn('2024-02-29'), '2025-03-01')).toBe(true);
  });

  it('adds a version on edit and leaves the earlier ones alone', () => {
    const before = structuredClone(fresh.versions);
    const draft = { ...draftFromPlaybook(fresh), stepsText: 'One new step', changeNote: 'Rewrote the plan.' };
    const result = newPlaybookVersion(fresh, draft, seed.reviews, 'STK-011', TODAY);
    expect(result.ok).toBe(true);
    if (result.ok === false) return;
    expect(fresh.versions).toEqual(before);
    expect(result.patch.versions.slice(0, -1)).toEqual(before);
    const added = result.patch.versions[result.patch.versions.length - 1];
    expect(added).toMatchObject({ version: before.length + 1, steps: ['One new step'], savedOn: TODAY, savedBy: 'STK-011', changeNote: 'Rewrote the plan.' });
  });

  it('clears the prompt once a new version is saved', () => {
    const draft = { ...draftFromPlaybook(stale), changeNote: 'Reviewed, no change needed.' };
    const result = newPlaybookVersion(stale, draft, seed.reviews, 'STK-011');
    expect(result.ok).toBe(true);
    if (result.ok === false) return;
    expect(playbookNeedsReview({ ...stale, ...result.patch })).toBe(false);
  });

  it('needs a change note on an edit', () => {
    const result = newPlaybookVersion(fresh, draftFromPlaybook(fresh), seed.reviews, 'STK-011');
    expect(result.ok === false && result.errors.changeNote).toBeTruthy();
  });

  it('builds only from approved reviews of the brand or enterprise-wide', () => {
    const submitted = seed.reviews.find((r) => r.status === 'Submitted') as LearningReview;
    const approved = seed.reviews.find((r) => r.status === 'Approved' && r.brandId) as LearningReview;
    const otherBrand = seed.reviews.find((r) => r.status === 'Approved' && r.brandId && r.brandId !== approved.brandId) as LearningReview;
    const shared = seed.reviews.find((r) => r.status === 'Approved' && !r.brandId) as LearningReview;
    const base = { ...emptyPlaybookDraft(approved.brandId, 'STK-001'), title: 'T', summary: 'S', stepsText: 'Step' };

    expect(validatePlaybookDraft({ ...base, sourceReviewIds: [] }, seed.reviews).sourceReviewIds).toBeTruthy();
    expect(validatePlaybookDraft({ ...base, sourceReviewIds: [submitted.id] }, seed.reviews).sourceReviewIds).toBeTruthy();
    expect(validatePlaybookDraft({ ...base, sourceReviewIds: [otherBrand.id] }, seed.reviews).sourceReviewIds).toBeTruthy();
    expect(validatePlaybookDraft({ ...base, sourceReviewIds: [approved.id, shared.id] }, seed.reviews)).toEqual({});
    expect(playbookSources(seed.reviews, approved.brandId).every((r) => r.status === 'Approved')).toBe(true);
  });

  it('starts at version 1 with the owner, and can fill steps from the lessons', () => {
    const source = seed.reviews.find((r) => r.status === 'Approved') as LearningReview;
    const draft = { ...emptyPlaybookDraft('', 'STK-001'), title: 'T', summary: 'S', sourceReviewIds: [source.id], stepsText: stepsFromReviews([source, source]) };
    const result = buildPlaybook(draft, seed.reviews, 'STK-011', TODAY);
    expect(result.ok).toBe(true);
    if (result.ok === false) return;
    expect(result.record.versions).toHaveLength(1);
    expect(result.record.versions[0]).toMatchObject({ version: 1, ownerStakeholderId: 'STK-001', steps: source.lessons });
  });

  it('holds maintenance to marketing operations', () => {
    expect(canMaintainPlaybook('CMO')).toBe(true);
    expect(canMaintainPlaybook('Platform Admin')).toBe(false);
    expect(canMaintainPlaybook('Brand Manager')).toBe(false);
  });
});

describe('tiles', () => {
  it('counts each from its own rule', () => {
    const seed = getLearningSeed('default');
    const loop = getLoopSeed('default');
    const kpis = learningKpis(seed.reviews, seed.playbooks, decisionsAwaitingRecord(loop.decisions, loop.stopRecords));
    /* LRN-003: only approved reviews are published; a submitted one counts once, under awaiting. */
    expect(kpis.published).toBe(seed.reviews.filter((r) => r.status === 'Approved').length);
    expect(kpis.awaitingApproval).toBeGreaterThan(0);
    expect(kpis.stopRecordsNeeded).toBe(1);
    expect(kpis.playbooksDue).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* The acceptance checks on the real page                              */
/* ------------------------------------------------------------------ */

describe('the learning page', { timeout: 30_000 }, () => {
  const db = getPackDB('default');
  const edb = getEnterpriseDB('default');
  const seed = getLearningSeed('default');
  const loop = getLoopSeed('default');
  const [pendingDecision] = decisionsAwaitingRecord(loop.decisions, loop.stopRecords);
  const pendingProgram = loop.programs.find((p) => p.id === pendingDecision.programId) as Program;
  const agencyBrands = db.stakeholders.find((s) => s.role === 'Agency User')?.brandIds as string[];

  beforeAll(() => {
    class Observer {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = Observer as unknown as typeof ResizeObserver;
    /* Current Chromium returns a promise here, so an effect must not pass it back. */
    Element.prototype.scrollIntoView = (() => Promise.resolve()) as unknown as typeof Element.prototype.scrollIntoView;
    Element.prototype.hasPointerCapture = () => false;
  });

  beforeEach(() => {
    localStorage.clear();
    vi.mocked(exportCsv).mockClear();
  });

  afterEach(cleanup);

  function ScopeTo({ brandId }: { brandId?: string }) {
    const { setScope } = useScope();
    useEffect(() => setScope({ brandId }), [brandId, setScope]);
    return null;
  }

  function mount(role: AppRole, { path = '/learning', brandId, page = LearningPage }: { path?: string; brandId?: string; page?: () => ReactNode } = {}) {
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
            createElement(DataProvider, null, createElement(page)),
          ),
        ),
      ),
    );
  }

  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
  const type = (id: string, value: string) =>
    fireEvent.change(document.getElementById(id) as HTMLElement, { target: { value } });
  const pickOption = (id: string, option: RegExp | string) => {
    fireEvent.keyDown(document.getElementById(id) as HTMLElement, { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const search = (label: string, value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
  const count = () => screen.getByText(/^\d+ of \d+$/).textContent;

  /** Reads the store the way a sibling page would. */
  function storeWrapper(role: AppRole) {
    localStorage.setItem('marcomm-role', role);
    return ({ children }: { children: ReactNode }) =>
      createElement(RoleProvider, null, createElement(DataProvider, null, children));
  }
  const storedReviews = () =>
    renderHook(() => useCollection<LearningReview>(LEARNING_COLLECTIONS.reviews, seed.reviews), { wrapper: storeWrapper('CMO') }).result.current.records;
  const storedStops = () =>
    renderHook(() => useCollection<StopRecord>(LOOP_COLLECTIONS.stopRecords, loop.stopRecords), { wrapper: storeWrapper('CMO') }).result.current.records;

  const fillNarrative = () => {
    type('review-title', 'Live review for intake');
    type('review-worked', 'One owner kept the plan honest.');
    type('review-slipped', 'Legal started late.');
    type('review-change', 'Book legal when the brief lands.');
  };

  it('moves between the tabs', () => {
    mount('CMO');
    openTab('Stop records');
    expect(screen.getByRole('textbox', { name: 'Search stop records' })).toBeTruthy();
    openTab('Playbooks');
    expect(screen.getByRole('textbox', { name: 'Search playbooks' })).toBeTruthy();
    openTab('Post-launch reviews');
    expect(screen.getByRole('textbox', { name: 'Search reviews and tags' })).toBeTruthy();
  });

  it('shows the active scope in the header', () => {
    mount('CMO', { brandId: db.brands[0].id });
    expect(screen.getByText(new RegExp(`for ${db.brands[0].name} · All business units · All regions$`))).toBeTruthy();
  });

  it('FR-9.3.01: blocks submission until there is a lesson and a tag, keeping what was typed', () => {
    mount('Campaign Manager');
    click('New review');
    fillNarrative();

    click('Submit review');
    expect(within(screen.getByRole('alert')).getByText('Add at least one lesson.')).toBeTruthy();
    expect(within(screen.getByRole('alert')).getByText(/Add at least one tag/)).toBeTruthy();
    expect(screen.getAllByText('Add at least one lesson.')).toHaveLength(2);
    expect((document.getElementById('review-title') as HTMLInputElement).value).toBe('Live review for intake');

    type('review-lesson-0', 'Book legal early.');
    click('Submit review');
    expect(within(screen.getByRole('alert')).queryByText('Add at least one lesson.')).toBeNull();
    expect(within(screen.getByRole('alert')).getByText(/Add at least one tag/)).toBeTruthy();
    cleanup();
    expect(storedReviews().some((r) => r.title === 'Live review for intake')).toBe(false);
  });

  it('FR-7.1.05: a close-out link opens the review form for that campaign', () => {
    const campaign = db.campaigns[0];
    mount('Campaign Manager', { path: `/learning?tab=reviews&campaign=${campaign.id}` });
    expect((document.getElementById('review-title') as HTMLInputElement).value).toBe(`${campaign.name} post-launch review`);
  });

  it('opens no form from that link for a role that cannot write reviews', () => {
    mount('Legal/Compliance Reviewer', { path: `/learning?tab=reviews&campaign=${db.campaigns[0].id}` });
    expect(document.getElementById('review-title')).toBeNull();
  });

  it('FR-9.3.01: submits once both are there, and the seeded draft stays blocked', () => {
    const draft = seed.reviews.find((r) => r.status === 'Draft') as LearningReview;
    mount('Campaign Manager');
    click(draft.title);
    click('Continue');
    click('Submit review');
    expect(within(screen.getByRole('alert')).getByText('Add at least one lesson.')).toBeTruthy();
    click('Cancel');

    click('New review');
    fillNarrative();
    type('review-lesson-0', 'Book legal early.');
    pickOption('review-tag-stage', 'Comply');
    click('Submit review');
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    const stored = storedReviews().find((r) => r.title === 'Live review for intake') as LearningReview;
    expect(stored).toMatchObject({ status: 'Submitted', lessons: ['Book legal early.'], completedOn: TODAY });
    expect(stored.tags.stage).toHaveLength(1);
    expect(stored.id).toBe(`PLR-0${seed.reviews.length + 1}`);
  });

  it('FR-9.3.02, LRN-003: a review submitted here is suggested on intake once its approver approves it', () => {
    holdEveryBrand('Campaign Manager');
    const request = edb.intakeRequests.find((r) => r.status === 'Draft') as (typeof edb.intakeRequests)[number];
    const focus = edb.focusAreas.find((f) => f.id === request.focusAreaId)?.name as string;
    const channel = edb.channelProfiles.find((c) => c.kind === request.channelKind)?.name as string;

    mount('Campaign Manager');
    click('New review');
    fillNarrative();
    type('review-lesson-0', 'Book legal early.');
    pickOption('review-tag-channel', channel);
    pickOption('review-tag-focusArea', focus);
    click('Submit review');
    cleanup();

    /* The Campaign Manager's review waits on the CMO, who approves it. */
    const submitted = storedReviews().find((r) => r.title === 'Live review for intake') as LearningReview;
    expect(submitted).toMatchObject({ status: 'Submitted', approverStakeholderId: db.stakeholders.find((s) => s.role === 'CMO')?.id });
    expect(suggestForIntake(storedReviews(), request.focusAreaId, request.channelKind).map((r) => r.id)).not.toContain(submitted.id);
    mount('CMO');
    fireEvent.click(screen.getByRole('button', { name: 'Live review for intake' }));
    click('Approve');
    cleanup();

    mount('Campaign Manager', { path: '/planning', page: PlanningPage });
    const draftRow = screen.getAllByText(request.name).map((e) => e.closest('li')).find(Boolean) as HTMLElement;
    fireEvent.click(within(draftRow).getByRole('button', { name: 'Continue' }));
    const suggestions = screen.getByRole('region', { name: 'Past post-launch reviews' });
    expect(within(suggestions).getByText(/Live review for intake/)).toBeTruthy();
    fireEvent.click(within(suggestions).getAllByRole('button', { name: 'Open and attach' })[0]);
    expect(within(suggestions).getByText('One owner kept the plan honest.')).toBeTruthy();
    expect(within(suggestions).getByText('Attached: Live review for intake')).toBeTruthy();
  });

  it('FR-9.3.02: a draft saved here is not suggested anywhere', () => {
    const brandId = db.brands[0].id;
    mount('Campaign Manager', { brandId });
    click('New review');
    type('review-title', 'Half written');
    click('Save draft');
    cleanup();
    const stored = storedReviews().find((r) => r.title === 'Half written') as LearningReview;
    expect(stored.status).toBe('Draft');
    expect(suggestForCampaign([stored], { brandId })).toEqual([]);
  });

  it('FR-9.3.02: searching a tag on the page lists every review carrying it, drafts included', () => {
    const channel = edb.channelProfiles.find((c) => c.kind === 'email')?.name as string;
    const carrying = seed.reviews.filter((r) => r.tags.channel.includes('email'));
    mount('CMO');
    search('Search reviews and tags', channel);
    expect(count()).toBe(`${carrying.length} of ${seed.reviews.length}`);
    expect(document.querySelectorAll('tbody tr')).toHaveLength(carrying.length);
  });

  it('FR-9.3.02: clicking a tag chip filters to it, and the CSV follows the screen and the columns', () => {
    const channel = edb.channelProfiles.find((c) => c.kind === 'email')?.name as string;
    const carrying = seed.reviews.filter((r) => r.tags.channel.includes('email'));
    mount('CMO');
    fireEvent.click(screen.getAllByRole('button', { name: channel })[0]);
    expect(count()).toBe(`${carrying.length} of ${seed.reviews.length}`);
    expect(within(screen.getByLabelText('Chosen tags')).getByText(channel)).toBeTruthy();
    click('Export CSV');
    const rows = vi.mocked(exportCsv).mock.calls[0][1];
    expect(rows).toHaveLength(carrying.length);
    expect(Object.keys(rows[0])).not.toContain('Campaign');
    expect(String(rows[0].Tags)).toContain(channel);
  });

  it('shows an enterprise-wide review under every brand scope', () => {
    const shared = seed.reviews.find((r) => !r.brandId) as LearningReview;
    for (const brand of db.brands) {
      mount('CMO', { brandId: brand.id });
      expect(screen.getByRole('button', { name: shared.title })).toBeTruthy();
      expect(document.body.textContent).not.toContain(
        seed.reviews.find((r) => r.brandId && r.brandId !== brand.id)?.title as string,
      );
      cleanup();
    }
  });

  it('approves a submitted review for marketing operations only', () => {
    holdEveryBrand('Campaign Manager');
    /* Seeded titles can repeat within a campaign and channel, so take one that does not. */
    const unique = (r: LearningReview) => seed.reviews.filter((x) => x.title === r.title).length === 1;
    const submitted = seed.reviews.find((r) => r.status === 'Submitted' && unique(r)) as LearningReview;
    mount('Campaign Manager');
    click(submitted.title);
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    cleanup();

    mount('CMO');
    click(submitted.title);
    click('Approve');
    cleanup();
    expect(storedReviews().find((r) => r.id === submitted.id)?.status).toBe('Approved');
  });

  it('asks before deleting a draft', () => {
    const draft = seed.reviews.find((r) => r.status === 'Draft') as LearningReview;
    mount('CMO');
    click(draft.title);
    click('Delete draft');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Keep it' }));
    cleanup();
    expect(storedReviews().some((r) => r.id === draft.id)).toBe(true);
  });

  it('FR-9.3.03: the M9.2 link opens the form prefilled and the record clears the block', () => {
    mount('CMO', { path: stopRecordPath(pendingProgram.id) });
    expect(screen.getByRole('dialog', { name: `Stop record for ${pendingProgram.name}` })).toBeTruthy();
    expect((document.getElementById('stop-reason') as HTMLTextAreaElement).value).toBe(pendingDecision.reason);
    expect((document.getElementById('stop-evidence') as HTMLInputElement).value).toBe(pendingDecision.evidenceLink);
    expect((document.getElementById('stop-budget') as HTMLInputElement).value).toBe(String(unspentBudget(pendingProgram, db)));

    type('stop-budget', '');
    click('Save stop record');
    expect(within(screen.getByRole('alert')).getByText(/Enter the budget released/)).toBeTruthy();
    expect((document.getElementById('stop-reason') as HTMLTextAreaElement).value).toBe(pendingDecision.reason);

    type('stop-budget', '50000');
    click('Save stop record');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Stop decisions waiting for a record')).toBeNull();
    cleanup();
    const records = storedStops();
    const saved = records.find((r) => r.decisionId === pendingDecision.id) as StopRecord;
    expect(saved).toMatchObject({ id: 'STP-002', programId: pendingProgram.id, budgetReleased: 50000, recordedOn: TODAY });
    expect(closeBlockers({ ...pendingProgram, status: 'Active' }, loop.decisions, records)).toEqual([]);
  });

  it('FR-9.3.03: a program with no Stop decision gets a reason, not a form', () => {
    const scale = loop.decisions.find((d) => d.decision === 'Scale') as ProgramDecision;
    const program = loop.programs.find((p) => p.id === scale.programId) as Program;
    mount('CMO', { path: stopRecordPath(program.id) });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain(`${program.name} has no Stop decision`);
  });

  it('FR-9.3.03: shows a Stop decision waiting for its record, from the list too', () => {
    mount('CMO', { path: '/learning?tab=stops' });
    expect(screen.getByText('Stop decisions waiting for a record')).toBeTruthy();
    expect(screen.getByText('Cannot close yet')).toBeTruthy();
    click('Write stop record');
    expect(screen.getByRole('dialog', { name: `Stop record for ${pendingProgram.name}` })).toBeTruthy();
  });

  it('FR-9.3.04: shows the prompt on an old playbook, and a new version clears it', () => {
    const stale = seed.playbooks.find((p) => playbookNeedsReview(p)) as Playbook;
    mount('CMO', { path: '/learning?tab=playbooks' });
    expect(screen.getAllByText('Review due').length).toBeGreaterThan(0);
    click(currentVersion(stale).title);
    expect(within(screen.getByRole('status')).getByText(/more than 12 months ago/)).toBeTruthy();
    click('Review now');
    click('Save new version');
    expect(screen.getAllByText(/Say what changed/).length).toBeGreaterThan(0);
    type('playbook-note', 'Reviewed, still right.');
    click('Save new version');
    expect(screen.queryByText('Review due')).toBeNull();
    click(currentVersion(stale).title);
    expect(screen.getByText(/^Version 2,/)).toBeTruthy();
    expect(screen.getByText(/^Version 1,/)).toBeTruthy();
  });

  it('FR-9.3.04, LRN-004: a Brand Manager drafts a playbook version for its brands, and approves none', () => {
    holdEveryBrand('Brand Manager');
    mount('Brand Manager', { path: '/learning?tab=playbooks' });
    expect(screen.getByRole('button', { name: /New playbook/ })).toBeTruthy();
    click(currentVersion(seed.playbooks[0]).title);
    expect(screen.getByRole('button', { name: 'Edit as new version' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  describe('as an Agency User', () => {
    it('lists only assigned brands and shared lessons, with no write actions', () => {
      const brandId = agencyBrands[0];
      mount('Agency User');
      const visible = seed.reviews.filter((r) => !r.brandId || r.brandId === brandId);
      expect(count()).toBe(`${visible.length} of ${visible.length}`);
      const foreign = seed.reviews.find((r) => r.brandId && r.brandId !== brandId) as LearningReview;
      expect(screen.queryByRole('button', { name: foreign.title })).toBeNull();
      expect(screen.queryByRole('button', { name: 'New review' })).toBeNull();
      /* FR-X4.01: an agency exports nothing. */
      expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    });

    it('does not widen past the assignment when the scope points elsewhere', () => {
      const other = db.brands.find((b) => !agencyBrands.includes(b.id)) as (typeof db.brands)[number];
      mount('Agency User', { brandId: other.id });
      /* FR-X4.03: the scope is refused, so the list stays on what the agency already had. */
      const visible = seed.reviews.filter((r) => !r.brandId || agencyBrands.includes(r.brandId));
      expect(count()).toBe(`${visible.length} of ${visible.length}`);
    });

    it('masks the budget released on the page and from the sort and search, with no export', () => {
      mount('CMO', { path: stopRecordPath(pendingProgram.id) });
      type('stop-budget', '43210');
      click('Save stop record');
      cleanup();

      mount('Agency User', { path: '/learning?tab=stops' });
      expect(agencyBrands).toContain(pendingProgram.brandId);
      expect(document.body.textContent).not.toContain(fmtCurrency(43210));
      expect(document.body.textContent).not.toContain('43210');
      expect(screen.getAllByText(MASKED_LABEL).length).toBeGreaterThan(1);
      expect(within(screen.getByRole('columnheader', { name: 'Budget released' })).queryByRole('button')).toBeNull();

      search('Search stop records', '43210');
      expect(count()).toBe('0 of 1');
      search('Search stop records', '');
      expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    });

    it('shows a role that can see it the real figure', () => {
      mount('CMO', { path: stopRecordPath(pendingProgram.id) });
      type('stop-budget', '43210');
      click('Save stop record');
      expect(screen.getAllByText(fmtCurrency(43210)).length).toBeGreaterThan(0);
    });

    it('never opens the form from the M9.2 link', () => {
      mount('Agency User', { path: stopRecordPath(pendingProgram.id) });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('status').textContent).toContain('can read stop records');
    });

    it('hides the source reviews of an enterprise playbook from other brands', () => {
      const other = seed.reviews.find((r) => r.status === 'Approved' && r.brandId && !agencyBrands.includes(r.brandId)) as LearningReview;
      const shared = seed.playbooks.find((p) => !p.brandId) as Playbook;
      const version = currentVersion(shared);
      const wide: Playbook = { ...shared, versions: [{ ...version, sourceReviewIds: [...version.sourceReviewIds, other.id] }] };
      const { result } = renderHook(() => useCollection<Playbook>(LEARNING_COLLECTIONS.playbooks, seed.playbooks), { wrapper: storeWrapper('CMO') });
      act(() => result.current.updateIn(shared.id, { versions: wide.versions }));
      cleanup();

      mount('Agency User', { path: '/learning?tab=playbooks' });
      click(version.title);
      expect(screen.queryByText(other.title)).toBeNull();
      expect(screen.getByText('1 further review outside your assigned brands.')).toBeTruthy();
    });
  });

  describe('LessonSuggestions in campaign setup', () => {
    it('shows in the New campaign dialog and follows the draft\'s brand', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', { path: '/campaigns', page: CampaignList, brandId: db.brands[0].id });
      click('New campaign');
      const section = screen.getByRole('region', { name: 'Lessons from past reviews' });
      const expected = suggestForCampaign(seed.reviews, { brandId: db.brands[0].id });
      expect(expected.length).toBeGreaterThan(0);
      for (const r of expected) expect(within(section).getByText(new RegExp(r.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy();
      fireEvent.click(within(section).getAllByRole('button', { name: 'Lessons' })[0]);
      expect(within(section).getByText(expected[0].lessons[0])).toBeTruthy();
    });

    it('updates at once when a review is approved in the same store (LRN-003)', () => {
      const campaign: Campaign = db.campaigns[0];
      const brandId = campaign.brandId;
      localStorage.setItem('marcomm-role', 'Campaign Manager');
      function Writer() {
        const col = useCollection<LearningReview>(LEARNING_COLLECTIONS.reviews, seed.reviews);
        const submit = () => {
          const result = buildReview(completeDraft({ title: 'Fresh lesson', brandId }), 'Submitted', [], '2026-08-13');
          if (result.ok) col.createIn({ ...result.record, status: 'Approved' }, 'PLR-');
        };
        return createElement('button', { type: 'button', onClick: submit }, 'Submit fresh');
      }
      render(
        createElement(
          MemoryRouter,
          null,
          createElement(
            RoleProvider,
            null,
            createElement(DataProvider, null, createElement(Writer), createElement(LessonSuggestions, { brandId })),
          ),
        ),
      );
      expect(screen.queryByText(/Fresh lesson/)).toBeNull();
      click('Submit fresh');
      expect(screen.getByText(/Fresh lesson/)).toBeTruthy();
    });
  });
});
