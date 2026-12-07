/**
 * M2.1 Customer Research and Insights: the record types, the per-pack seed and
 * every rule behind /research. The page calls these functions and restates none
 * of them, so each acceptance check is provable without rendering anything.
 *
 * Determinism: variation comes from `stableFraction`, dates from the demo clock.
 * There is no randomness here and no live connector: Qualtrics, SurveyMonkey and
 * Salesforce are simulated, and a sync only ever writes a local record.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Classification, SeedDB } from '@/data/types';
import { DEMO_PACKS, activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { orgRoleOf, withOrgRights } from '@/lib/orgRoles';
import {
  businessModelOf,
  channelsForBrand,
  getEnterpriseDB,
  showsAccounts,
  showsHouseholds,
  type BusinessModel,
  type EnterpriseDB,
  type Goal,
} from '@/data/enterprise';
import {
  OWN_DECISION_REFUSAL,
  decideLeadReview,
  isOwnDecision,
  leadDecisionBlock,
  narrowestHolder,
  type LeadReview,
} from './orgApproval';
import { linkableGoals, splitExact, stableFraction } from './strategy';

/**
 * `stableFraction` for keys that differ only at the end, such as INS-001 and
 * INS-002 or a scale's 1 to 5. A hash barely moves on its last characters, so
 * those keys came out almost equal and every seeded figure looked the same.
 */
const varied = (key: string): number => stableFraction([...key].reverse().join(''));

/* ------------------------------------------------------------------ */
/* Access: the one rule every mask on the page reads                   */
/* ------------------------------------------------------------------ */

const ALL_ROLES: readonly AppRole[] = [
  'CMO',
  'Campaign Manager',
  'Corporate Comms Manager',
  'Content Manager',
  'Brand Manager',
  'PR Manager',
  'Internal Comms Manager',
  'Legal/Compliance Reviewer',
  'Executive',
  'Agency User',
  'Platform Admin',
];

/**
 * Who may read a study's evidence, by its classification. `Restricted` matches
 * the roles BoardPackPage and CommunicationsPage already unmask for.
 */
export const STUDY_READ_ROLES: Readonly<Record<Classification, readonly AppRole[]>> = {
  Public: withOrgRights<AppRole>(ALL_ROLES, 'research', 'V'),
  Internal: withOrgRights<AppRole>(ALL_ROLES.filter((role) => role !== 'Agency User'), 'research', 'V'),
  /* The Junior Analyst reads survey results only, so a confidential study stays closed. */
  Confidential: withOrgRights<AppRole>(
    [
      'CMO',
      'Campaign Manager',
      'Corporate Comms Manager',
      'Brand Manager',
      'Legal/Compliance Reviewer',
      'Executive',
      'Platform Admin',
      'VP of Brand',
    ],
    'research', 'C', 'E',
  ),
  Restricted: ['CMO', 'Corporate Comms Manager', 'Executive', 'Platform Admin'],
};

/** FR-2.1.06. Keyed on role and study classification, and on nothing else. */
export function canAccessStudy(role: AppRole, classification: Classification): boolean {
  return STUDY_READ_ROLES[classification].includes(role);
}

/**
 * The role matrix has no VP Customer Insights, research manager, analyst, sales
 * or customer success role, so the spec's M2.1 roles map to the nearest ones.
 */
const EDIT_BASE: readonly AppRole[] = ['CMO', 'Campaign Manager', 'Brand Manager'];
const EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>(EDIT_BASE, 'research', 'C', 'E');
/**
 * RES-001. Who puts a study into field on their own say: the roles that already did,
 * and a structure role holding research A. Anyone else who edits sends it for approval.
 */
const SETUP_APPROVE_ROLES: readonly AppRole[] = withOrgRights<AppRole>(EDIT_BASE, 'research', 'A');
/** XC-020: the Platform Admin reads research; studies, codes and readouts are their owners'. */
const APPROVE_ROLES: readonly AppRole[] = ['CMO'];
const WIN_LOSS_ROLES: readonly AppRole[] = [...EDIT_ROLES, 'Executive'];

export const canEditResearch = (role: AppRole): boolean => EDIT_ROLES.includes(role);
export const canApproveResearch = (role: AppRole): boolean => APPROVE_ROLES.includes(role);
export const canContributeWinLoss = (role: AppRole): boolean => WIN_LOSS_ROLES.includes(role);
export const canApproveStudySetup = (role: AppRole): boolean => SETUP_APPROVE_ROLES.includes(role);
/** The Survey Coordinator: edits studies, and "cannot approve study setup". */
export const needsSetupApproval = (role: AppRole): boolean => canEditResearch(role) && !canApproveStudySetup(role);

/* ------------------------------------------------------------------ */
/* FR-2.1.01 Study setup                                               */
/* ------------------------------------------------------------------ */

export type StudyMethod = 'survey' | 'interview' | 'win-loss' | 'usability';
export type StudyStatus = 'Draft' | 'Awaiting setup approval' | 'In field' | 'Completed';

export const METHOD_LABELS: Record<StudyMethod, string> = {
  survey: 'Survey',
  interview: 'Interview',
  'win-loss': 'Win-loss',
  usability: 'Usability',
};

/** The StatusBadge word for each state, so tone follows the taxonomy. */
export const STUDY_BADGE: Record<StudyStatus, string> = {
  Draft: 'Draft',
  'Awaiting setup approval': 'in review',
  'In field': 'In Progress',
  Completed: 'Completed',
};

export interface ResearchStudy {
  id: string;
  name: string;
  researchQuestion: string;
  /** '' until linked. */
  goalId: string;
  method: StudyMethod;
  /** The B2B or B2C form the method takes, from `designsFor`. */
  design: string;
  sampleDefinition: string;
  sampleSize: number;
  segmentIds: string[];
  /** ISO date */
  fieldStart: string;
  /** ISO date */
  fieldEnd: string;
  ownerStakeholderId: string;
  status: StudyStatus;
  classification: Classification;
  /** Absent means enterprise-wide. */
  brandId?: string;
  businessUnitId?: string;
  /** Empty means every region. */
  regionIds: string[];
  /** RES-001. A setup sent for approval, and where its decision stands. */
  leadReview?: LeadReview;
  /** RES-002. The Survey Coordinator or Junior Analyst who runs the fieldwork. */
  assigneeStakeholderId?: string;
}

export type StudyDraft = Omit<ResearchStudy, 'id' | 'status'>;

/**
 * RES-004, XC-B2B. A company that sells through retailers (its config names what Attribution
 * credits) has shoppers and retail partners, not buying committees: a brand the data set
 * marks "mixed" researches as a consumer brand, as FIN-011 budgets it.
 */
export const researchesRetail = (pack: DemoPackId = activeDemoPackId()): boolean => !!DEMO_PACKS[pack].attributionWording;
export function researchModel(model: BusinessModel, pack: DemoPackId = activeDemoPackId()): BusinessModel {
  return model === 'mixed' && researchesRetail(pack) ? 'B2C' : model;
}

/** RES-004. The retail partners' view of a range, read from their portals. */
export const RETAILER_LISTING_DESIGN = 'Retailer listing review';

/** SC-01. Each design states which business models it belongs to. */
const STUDY_DESIGNS: { method: StudyMethod; label: string; audience: 'B2B' | 'B2C' | 'both'; retailOnly?: boolean }[] = [
  { method: 'survey', label: 'Brand tracker', audience: 'both' },
  { method: 'survey', label: 'Consumer survey', audience: 'B2C' },
  { method: 'survey', label: 'Household survey', audience: 'B2C' },
  { method: 'survey', label: 'Diary study', audience: 'B2C' },
  { method: 'survey', label: 'Account survey', audience: 'B2B' },
  { method: 'interview', label: 'Buying committee interview', audience: 'B2B' },
  { method: 'interview', label: 'Consumer interview', audience: 'B2C' },
  { method: 'win-loss', label: 'Win-loss study', audience: 'B2B' },
  { method: 'usability', label: 'Moderated usability test', audience: 'both' },
  { method: 'interview', label: RETAILER_LISTING_DESIGN, audience: 'both', retailOnly: true },
];

/** An enterprise-wide study has no brand, so it reads as mixed. */
export function designsFor(method: StudyMethod, model: BusinessModel, pack: DemoPackId = activeDemoPackId()): string[] {
  const retail = researchesRetail(pack);
  /* An enterprise-wide study of a retail company still reads in consumer terms. */
  const read = retail ? 'B2C' : model;
  return STUDY_DESIGNS.filter(
    (d) => d.method === method && (!d.retailOnly || retail) && (read === 'mixed' || d.audience === 'both' || d.audience === read),
  ).map((d) => d.label);
}

export function methodsForModel(model: BusinessModel): StudyMethod[] {
  return (Object.keys(METHOD_LABELS) as StudyMethod[]).filter(
    (method) => designsFor(method, model).length > 0,
  );
}

/** Scenario coverage: enterprise-wide and brand studies share these sample rules. */
export const SAMPLE_MINIMUMS: Record<StudyMethod, number> = {
  survey: 100,
  interview: 8,
  'win-loss': 10,
  usability: 5,
};

export function sampleProblem(method: StudyMethod, size: number): string | null {
  const minimum = SAMPLE_MINIMUMS[method];
  return size >= minimum ? null : `A ${METHOD_LABELS[method].toLowerCase()} study needs at least ${minimum} in sample.`;
}

export type StudyErrors = Partial<Record<keyof StudyDraft, string>>;

/** A blank study in the active scope. Survey and tracker work for every model. */
export function emptyStudyDraft(
  fields: Pick<StudyDraft, 'ownerStakeholderId' | 'brandId' | 'businessUnitId' | 'regionIds'>,
): StudyDraft {
  return {
    name: '',
    researchQuestion: '',
    goalId: '',
    method: 'survey',
    design: 'Brand tracker',
    sampleDefinition: '',
    sampleSize: SAMPLE_MINIMUMS.survey,
    segmentIds: [],
    fieldStart: TODAY,
    fieldEnd: TODAY,
    classification: 'Internal',
    ...fields,
  };
}

/** Moves a draft to another brand, keeping what that brand is able to run. */
export function studyDraftForBrand(
  draft: StudyDraft,
  brandId: string | undefined,
  model: BusinessModel,
): StudyDraft {
  const methods = methodsForModel(model);
  const method = methods.includes(draft.method) ? draft.method : methods[0];
  const designs = designsFor(method, model);
  return { ...draft, brandId, method, design: designs.includes(draft.design) ? draft.design : designs[0] };
}

/**
 * What a study needs before it can be saved. A goal and segments are deliberately
 * absent: a draft may be saved without them, and starting is what they gate.
 */
export function validateStudyDraft(draft: StudyDraft, model: BusinessModel): StudyErrors {
  const errors: StudyErrors = {};
  if (!draft.name.trim()) errors.name = 'Name the study.';
  if (!draft.researchQuestion.trim()) errors.researchQuestion = 'State the research question.';
  if (!designsFor(draft.method, model).includes(draft.design)) {
    errors.design = 'Choose a design this brand can run.';
  }
  if (!draft.sampleDefinition.trim()) errors.sampleDefinition = 'Define the sample.';
  const sample = sampleProblem(draft.method, draft.sampleSize);
  if (sample) errors.sampleSize = sample;
  if (!draft.fieldStart) errors.fieldStart = 'Set the field start date.';
  if (!draft.fieldEnd) errors.fieldEnd = 'Set the field end date.';
  else if (draft.fieldStart && draft.fieldEnd < draft.fieldStart) {
    errors.fieldEnd = 'The field end date falls before the start date.';
  }
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Name an owner.';
  return errors;
}

/**
 * RES-003. A draft is meant to be incomplete: saving one needs only a name. The full
 * check (`validateStudyDraft`) runs when the study is sent for setup approval or started.
 */
export function validateStudyDraftSave(draft: Pick<StudyDraft, 'name'>): StudyErrors {
  return draft.name.trim() ? {} : { name: 'Name the study.' };
}

/**
 * FR-2.1.01. Why a study cannot start. A retired goal no longer counts as linked
 * and a segment that has gone from the pack no longer counts as a segment. RES-003: a
 * draft saved without a sample definition needs one before it starts.
 */
export function studyStartBlockers(
  study: Pick<ResearchStudy, 'goalId' | 'segmentIds'> & { sampleDefinition?: string },
  goals: Goal[],
  segmentIds: string[],
): string[] {
  const blockers: string[] = [];
  if (!linkableGoals(goals).some((g) => g.id === study.goalId)) blockers.push('a linked goal');
  if (!study.segmentIds.some((id) => segmentIds.includes(id))) blockers.push('at least one segment');
  if (study.sampleDefinition !== undefined && !study.sampleDefinition.trim()) blockers.push('a sample definition');
  return blockers;
}

export function canStartStudy(
  study: Pick<ResearchStudy, 'goalId' | 'segmentIds' | 'status'>,
  goals: Goal[],
  segmentIds: string[],
): boolean {
  return study.status === 'Draft' && studyStartBlockers(study, goals, segmentIds).length === 0;
}

/* ------------------------------------------------------------------ */
/* RES-001 Setup approval                                              */
/* ------------------------------------------------------------------ */

interface StudyPerson {
  id: string;
  role: string;
  brandIds: readonly string[];
}

/**
 * Who a study's setup goes to: the nearest role up the submitter's line that approves
 * study setup, and of its people the narrowest who holds the study's brand. Nobody is
 * routed their own setup. An enterprise-wide study needs no brand held.
 */
/* ------------------------------------------------------------------ */
/* RES-002 Study requests and assignment                               */
/* ------------------------------------------------------------------ */

/** RES-002. A brand asks insights for a study; it lands with the Market Research Analyst. */
export interface StudyRequest {
  id: string;
  brandId: string;
  question: string;
  /** ISO date */
  dueDate: string;
  requestedBy: string;
  /** The analyst whose queue it lands in. */
  analystStakeholderId: string;
  /** ISO timestamp */
  requestedOn: string;
  status: 'Open' | 'Planned';
  /** The study planned from it. */
  studyId?: string;
}

export type StudyRequestDraft = Pick<StudyRequest, 'brandId' | 'question' | 'dueDate'>;
export type StudyRequestErrors = Partial<Record<keyof StudyRequestDraft | 'analyst', string>>;

export const STUDY_REQUEST_COLLECTION = 'research.requests';
/** RES-002. The insights team's analyst, who takes requests and plans the studies. */
export const STUDY_ANALYST_ROLE = 'Market Research Analyst';
/** RES-002. Who a study can be assigned to for fieldwork. */
export const STUDY_ASSIGNEE_ROLES: readonly string[] = ['Survey Coordinator', 'Junior Analyst'];

/** RES-002. Brand Managers (the Head of Brand included) ask insights for a study. */
export const canRequestStudy = (role: AppRole): boolean => role === 'Brand Manager';

/**
 * RES-002. The narrowest Market Research Analyst holding the brand; where none holds it,
 * the insights team's analyst still takes the request (Meridian's one analyst holds Silk Hair).
 */
export function studyAnalystFor<T extends StudyPerson>(brandId: string, people: readonly T[]): T | undefined {
  const analysts = people.filter((p) => p.role === STUDY_ANALYST_ROLE);
  return narrowestHolder(analysts.filter((p) => p.brandIds.includes(brandId))) ?? analysts[0];
}

/** RES-002. The Survey Coordinators and Junior Analysts who hold the study's brand (any, for an enterprise-wide study). */
export function studyAssigneeOptions<T extends StudyPerson>(brandId: string | undefined, people: readonly T[]): T[] {
  return people.filter((p) => STUDY_ASSIGNEE_ROLES.includes(p.role) && (!brandId || p.brandIds.includes(brandId)));
}

export function validateStudyRequest<T extends StudyPerson>(draft: StudyRequestDraft, people: readonly T[], today: string = TODAY): StudyRequestErrors {
  const errors: StudyRequestErrors = {};
  if (!draft.brandId) errors.brandId = 'Choose the brand.';
  if (!draft.question.trim()) errors.question = 'State the question the study should answer.';
  if (!draft.dueDate) errors.dueDate = 'Set a due date.';
  else if (draft.dueDate < today) errors.dueDate = 'The due date has passed.';
  if (draft.brandId && !studyAnalystFor(draft.brandId, people)) errors.analyst = 'No Market Research Analyst can take this request.';
  return errors;
}

export function buildStudyRequest<T extends StudyPerson>(
  draft: StudyRequestDraft,
  requesterId: string,
  people: readonly T[],
  at: string,
): Omit<StudyRequest, 'id'> {
  return {
    brandId: draft.brandId,
    question: draft.question.trim(),
    dueDate: draft.dueDate,
    requestedBy: requesterId,
    analystStakeholderId: studyAnalystFor(draft.brandId, people)?.id ?? '',
    requestedOn: at,
    status: 'Open',
  };
}

export function setupApproverFor<T extends StudyPerson>(
  submitter: { id: string; role: string },
  brandId: string | undefined,
  people: readonly T[],
): T | undefined {
  const up = (role: string) => orgRoleOf(role)?.reportsTo ?? undefined;
  for (let role = up(submitter.role); role; role = up(role)) {
    if (!canApproveStudySetup(role as AppRole)) continue;
    const found = narrowestHolder(
      people.filter((p) => p.role === role && p.id !== submitter.id && (!brandId || p.brandIds.includes(brandId))),
    );
    if (found) return found;
  }
  return undefined;
}

export type StudyStartOutcome =
  | { ok: true; patch: Pick<ResearchStudy, 'status' | 'leadReview'>; message: string }
  | { ok: false; error: string };

/**
 * FR-2.1.01 and RES-001. Starting a study. A role that approves setup puts it in field;
 * a role that cannot sends it to its approver, and it stays out of field until then.
 */
export function startStudy(
  study: Pick<ResearchStudy, 'name' | 'goalId' | 'segmentIds' | 'status' | 'brandId' | 'leadReview'>,
  actor: { id: string; role: AppRole },
  people: readonly StudyPerson[],
  goals: Goal[],
  segmentIds: string[],
  at: string,
): StudyStartOutcome {
  if (!canEditResearch(actor.role)) return { ok: false, error: 'Your role cannot start a study.' };
  if (study.status !== 'Draft') return { ok: false, error: 'Only a draft study can start.' };
  const blockers = studyStartBlockers(study, goals, segmentIds);
  if (blockers.length > 0) return { ok: false, error: `Before this can start, add ${blockers.join(' and ')}.` };
  if (canApproveStudySetup(actor.role)) {
    return { ok: true, patch: { status: 'In field', leadReview: study.leadReview }, message: `${study.name} is in field` };
  }
  const approver = setupApproverFor(actor, study.brandId, people);
  if (!approver) return { ok: false, error: 'No one on your reporting line can approve this study setup.' };
  const leadReview: LeadReview = {
    submittedBy: actor.id,
    submittedAt: at,
    leadRole: approver.role,
    leadStakeholderId: approver.id,
    state: 'Waiting',
  };
  return {
    ok: true,
    patch: { status: 'Awaiting setup approval', leadReview },
    message: `${study.name} is waiting on the ${approver.role} to approve its setup`,
  };
}

/** The approvals inbox line, as the fix list words it. */
export const studySetupTitle = (name: string): string => `Study setup ${name} is waiting on your approval`;

/** Why this person cannot decide this setup, or null. The submitter never decides their own. */
export function studySetupDecisionBlock(
  study: Pick<ResearchStudy, 'status' | 'leadReview'>,
  actor: { id: string; role: AppRole },
): string | null {
  if (study.status !== 'Awaiting setup approval' || !study.leadReview) return 'This study is not waiting on a setup approval.';
  if (isOwnDecision(actor.id, study.leadReview.submittedBy)) return OWN_DECISION_REFUSAL;
  if (!canApproveStudySetup(actor.role)) return 'Your role cannot approve study setup.';
  return leadDecisionBlock(study.leadReview, actor.id);
}

export type StudySetupDecision =
  | { ok: true; patch: Pick<ResearchStudy, 'status' | 'leadReview'> }
  | { ok: false; error: string };

/** Approved goes into field. Changes requested goes back to draft, with the note. */
export function decideStudySetup(
  study: Pick<ResearchStudy, 'status' | 'leadReview'>,
  decision: 'Approved' | 'Changes requested',
  actor: { id: string; role: AppRole },
  note: string,
  at: string,
): StudySetupDecision {
  const blocked = studySetupDecisionBlock(study, actor);
  if (blocked) return { ok: false, error: blocked };
  if (decision === 'Changes requested' && !note.trim()) return { ok: false, error: 'Say what needs to change.' };
  const leadReview = decideLeadReview(study.leadReview as LeadReview, decision, actor.id, note, at);
  return { ok: true, patch: { status: decision === 'Approved' ? 'In field' : 'Draft', leadReview } };
}

export interface ResearchScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** A record with no brand, unit or region is shared, so it stays in every scope. */
export function inResearchScope(
  record: { brandId?: string; businessUnitId?: string; regionIds: string[] },
  scope: ResearchScope,
): boolean {
  if (scope.brandId && record.brandId && record.brandId !== scope.brandId) return false;
  if (scope.businessUnitId && record.businessUnitId && record.businessUnitId !== scope.businessUnitId) {
    return false;
  }
  if (scope.regionId && record.regionIds.length > 0 && !record.regionIds.includes(scope.regionId)) {
    return false;
  }
  return true;
}

/** SC-01. An enterprise-wide win-loss study is hidden when a B2C brand is scoped. */
export function studyInScope(
  study: ResearchStudy,
  scope: ResearchScope,
  edb: EnterpriseDB = getEnterpriseDB(),
): boolean {
  if (!inResearchScope(study, scope)) return false;
  if (!scope.brandId) return true;
  return designsFor(study.method, businessModelOf(scope.brandId, edb)).includes(study.design);
}

/* ------------------------------------------------------------------ */
/* FR-2.1.02 Survey builder                                            */
/* ------------------------------------------------------------------ */

export type QuestionType = 'single' | 'multiple' | 'scale' | 'open';
export type SurveyProvider = 'Qualtrics' | 'SurveyMonkey';
export type SurveyStatus = 'Draft' | 'Open' | 'Closed';

export const QUESTION_LABELS: Record<QuestionType, string> = {
  single: 'Single choice',
  multiple: 'Multiple choice',
  scale: 'Scale',
  open: 'Open text',
};

export const SURVEY_PROVIDERS: SurveyProvider[] = ['Qualtrics', 'SurveyMonkey'];

export const SURVEY_BADGE: Record<SurveyStatus, string> = {
  Draft: 'Draft',
  Open: 'In Progress',
  Closed: 'Completed',
};

const SCALE_OPTIONS = ['1', '2', '3', '4', '5'];
export const SKIP_TO_END = 'end';

export interface SkipRule {
  whenOption: string;
  /** A later question id, or `SKIP_TO_END`. */
  goTo: string;
}

export interface SurveyQuestion {
  id: string;
  type: QuestionType;
  text: string;
  /** Answer choices for single and multiple choice. */
  options: string[];
  skip?: SkipRule;
}

/** Scenario coverage: quotas are set per persona. */
export interface SurveyQuota {
  id: string;
  personaId: string;
  limit: number;
  completes: number;
}

export interface SyncRun {
  /** ISO timestamp */
  at: string;
  status: 'Succeeded' | 'Failed';
  accepted: number;
  rejected: number;
  note: string;
}

export interface Survey {
  id: string;
  studyId: string;
  title: string;
  provider: SurveyProvider;
  /** The study id the provider knows this survey by. */
  externalStudyId: string;
  status: SurveyStatus;
  questions: SurveyQuestion[];
  quotas: SurveyQuota[];
  /** Oldest first. */
  syncLog: SyncRun[];
}

export const answerOptions = (question: SurveyQuestion): string[] =>
  question.type === 'scale' ? SCALE_OPTIONS : question.options;

/** Skip logic only reads a single answer. */
export const canSkipFrom = (question: SurveyQuestion): boolean =>
  question.type === 'single' || question.type === 'scale';

export function moveQuestion(questions: SurveyQuestion[], from: number, to: number): SurveyQuestion[] {
  if (from === to || from < 0 || to < 0 || from >= questions.length || to >= questions.length) {
    return questions;
  }
  const next = [...questions];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** A reorder or a removal can strand a rule, so each one is checked against the order. */
export function skipProblems(questions: SurveyQuestion[]): { questionId: string; message: string }[] {
  const problems: { questionId: string; message: string }[] = [];
  questions.forEach((question, index) => {
    if (!question.skip) return;
    const flag = (message: string) => problems.push({ questionId: question.id, message });
    if (!canSkipFrom(question)) flag('Skip logic needs a single choice or scale question.');
    else if (!answerOptions(question).includes(question.skip.whenOption)) {
      flag('The answer this rule reads no longer exists.');
    }
    if (question.skip.goTo === SKIP_TO_END) return;
    const target = questions.findIndex((q) => q.id === question.skip?.goTo);
    if (target < 0) flag('The question this rule jumps to was removed.');
    else if (target <= index) flag('A skip must jump forward.');
  });
  return problems;
}

/** The next question for an answer; null ends the survey. */
export function nextQuestionId(
  questions: SurveyQuestion[],
  currentId: string,
  answer: string | null,
): string | null {
  const index = questions.findIndex((q) => q.id === currentId);
  if (index < 0) return null;
  const { skip } = questions[index];
  if (skip && answer === skip.whenOption) {
    if (skip.goTo === SKIP_TO_END) return null;
    return questions.some((q) => q.id === skip.goTo) ? skip.goTo : null;
  }
  return questions[index + 1]?.id ?? null;
}

export const reachedQuotas = (survey: Pick<Survey, 'quotas'>): SurveyQuota[] =>
  survey.quotas.filter((quota) => quota.completes >= quota.limit);

export const surveyCompletes = (survey: Pick<Survey, 'quotas'>): number =>
  survey.quotas.reduce((total, quota) => total + quota.completes, 0);

export const acceptsResponses = (survey: Pick<Survey, 'status' | 'quotas'>): boolean =>
  survey.status === 'Open' && reachedQuotas(survey).length === 0;

/** FR-2.1.02. The notice a closed survey shows; null while it is not quota-closed. */
export function quotaNotice(
  survey: Pick<Survey, 'status' | 'quotas'>,
  personaName: (personaId: string) => string,
): string | null {
  const reached = reachedQuotas(survey);
  if (reached.length === 0 || survey.status === 'Draft') return null;
  const names = reached.map((q) => `${personaName(q.personaId)} (${q.completes} of ${q.limit})`);
  return `Quota reached for ${names.join(', ')}. This survey is closed to new responses.`;
}

export function surveyOpenBlockers(survey: Survey, study: ResearchStudy | undefined): string[] {
  const blockers: string[] = [];
  if (study?.status !== 'In field') blockers.push('Start the study first.');
  if (survey.questions.length === 0) blockers.push('Add at least one question.');
  if (survey.quotas.length === 0) blockers.push('Set a quota for at least one persona.');
  if (survey.quotas.some((quota) => !(quota.limit > 0))) blockers.push('Give every quota a limit above zero.');
  if (skipProblems(survey.questions).length > 0) blockers.push('Fix the skip logic.');
  if (!survey.externalStudyId.trim()) blockers.push('Enter the provider study ID.');
  return blockers;
}

/** A blank question with the next free id, so skip rules keep pointing at the right one. */
export function newQuestion(questions: SurveyQuestion[], type: QuestionType): SurveyQuestion {
  const highest = Math.max(0, ...questions.map((q) => Number(q.id.slice(1)) || 0));
  const needsOptions = type === 'single' || type === 'multiple';
  return { id: `Q${highest + 1}`, type, text: '', options: needsOptions ? ['Option 1', 'Option 2'] : [] };
}

export function newQuota(quotas: SurveyQuota[], personaId: string): SurveyQuota {
  const highest = Math.max(0, ...quotas.map((q) => Number(q.id.split('-')[1]) || 0));
  return { id: `QTA-${highest + 1}`, personaId, limit: 100, completes: 0 };
}

/** Trims what the form allows while typing, ready to save. */
export function cleanQuestions(questions: SurveyQuestion[]): SurveyQuestion[] {
  return questions.map((q) => ({
    ...q,
    text: q.text.trim(),
    options: q.options.map((o) => o.trim()).filter(Boolean),
  }));
}

/** What the next simulated sync would pull, per persona. Stable for a given run. */
export function simulatedBatch(survey: Survey): Record<string, number> {
  return Object.fromEntries(
    survey.quotas.map((quota) => [
      quota.personaId,
      8 + Math.floor(varied(`${survey.externalStudyId}:${survey.syncLog.length}:${quota.personaId}`) * 24),
    ]),
  );
}

/**
 * FR-2.1.02. Lands a batch one response at a time, taking personas in turn. The
 * first quota reached closes the survey, so everything after it is rejected.
 */
export function applySyncBatch(
  survey: Survey,
  batch: Record<string, number>,
  at: string,
): { survey: Survey; run: SyncRun } {
  const quotas = survey.quotas.map((quota) => ({ ...quota }));
  const waiting = { ...batch };
  const total = Object.values(batch).reduce((sum, count) => sum + count, 0);
  let accepted = 0;
  let open = acceptsResponses(survey);
  while (open && Object.values(waiting).some((count) => count > 0)) {
    for (const quota of quotas) {
      if (!open || (waiting[quota.personaId] ?? 0) <= 0) continue;
      waiting[quota.personaId] -= 1;
      quota.completes += 1;
      accepted += 1;
      if (quota.completes >= quota.limit) open = false;
    }
    if (!quotas.some((quota) => (waiting[quota.personaId] ?? 0) > 0)) break;
  }
  const closes = survey.status === 'Open' && !open;
  const run: SyncRun = {
    at,
    status: 'Succeeded',
    accepted,
    rejected: total - accepted,
    note: closes ? 'Quota reached, survey closed' : survey.status === 'Closed' ? 'Survey closed, nothing accepted' : 'Responses added',
  };
  return {
    survey: {
      ...survey,
      quotas,
      status: closes ? 'Closed' : survey.status,
      syncLog: [...survey.syncLog, run],
    },
    run,
  };
}

/** Global conventions: a failed integration shows its last good sync and a retry. */
export function syncHealth(survey: Pick<Survey, 'syncLog'>): {
  lastSuccessAt: string | null;
  failed: boolean;
} {
  const success = [...survey.syncLog].reverse().find((run) => run.status === 'Succeeded');
  return {
    lastSuccessAt: success?.at ?? null,
    failed: survey.syncLog[survey.syncLog.length - 1]?.status === 'Failed',
  };
}

export interface QuestionResult {
  questionId: string;
  text: string;
  type: QuestionType;
  /** Respondents the skip logic let through to this question. */
  reached: number;
  answers: { option: string; count: number; share: number }[];
}

/** Results from the synced counts. A skip lowers `reached` on what it jumps over. */
export function surveyResults(survey: Pick<Survey, 'questions' | 'quotas'>): QuestionResult[] {
  const { questions } = survey;
  const reached = questions.map(() => surveyCompletes(survey));
  return questions.map((question, index) => {
    const count = reached[index];
    const options = answerOptions(question);
    const key = (option: string) => `${question.id}:${option}`;
    const counts =
      question.type === 'multiple'
        ? options.map((o) => Math.round(count * (0.15 + 0.7 * varied(key(o)))))
        : question.type === 'open'
          ? []
          : splitExact(count, options.map((o) => 0.25 + varied(key(o))), 1);
    const answers = counts.map((value, i) => ({
      option: options[i],
      count: value,
      share: count > 0 ? value / count : 0,
    }));
    if (question.skip) {
      const moved = answers.find((a) => a.option === question.skip?.whenOption)?.count ?? 0;
      const target = questions.findIndex((q) => q.id === question.skip?.goTo);
      const stop = target < 0 ? questions.length : target;
      for (let next = index + 1; next < stop; next += 1) {
        reached[next] = Math.max(0, reached[next] - moved);
      }
    }
    return { questionId: question.id, text: question.text, type: question.type, reached: count, answers };
  });
}

/* ------------------------------------------------------------------ */
/* FR-2.1.03 Interview coding                                          */
/* ------------------------------------------------------------------ */

export interface TranscriptLine {
  id: string;
  speaker: string;
  text: string;
}

export interface Transcript {
  id: string;
  studyId: string;
  title: string;
  participant: string;
  /** ISO date */
  heldOn: string;
  lines: TranscriptLine[];
}

export interface ResearchCode {
  id: string;
  studyId: string;
  name: string;
  theme: string;
}

export interface CodedExcerpt {
  id: string;
  transcriptId: string;
  lineId: string;
  start: number;
  end: number;
  text: string;
  codeIds: string[];
}

export interface CodingLogEntry {
  id: string;
  /** ISO timestamp */
  at: string;
  actor: string;
  codeName: string;
  excerptsChanged: number;
  excerptsRemoved: number;
}

export interface TextSelection {
  transcriptId: string;
  lineId: string;
  start: number;
  end: number;
  text: string;
}

export const UNTHEMED = 'Unthemed';

/** Pulls stray whitespace off a highlight; null when nothing is left. */
export function normaliseSelection(
  lineText: string,
  start: number,
  end: number,
): { start: number; end: number; text: string } | null {
  let from = Math.max(0, Math.min(start, end));
  let to = Math.min(lineText.length, Math.max(start, end));
  while (from < to && /\s/.test(lineText[from])) from += 1;
  while (to > from && /\s/.test(lineText[to - 1])) to -= 1;
  return from < to ? { start: from, end: to, text: lineText.slice(from, to) } : null;
}

/**
 * Where a browser selection sits inside a `[data-line-id]` element. An excerpt
 * links back to one source line, so a selection crossing lines is refused.
 */
export function locateSelection(
  selection: Selection | null,
): { lineId: string; start: number; end: number } | 'across-lines' | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const lineOf = (node: Node) =>
    (node instanceof Element ? node : node.parentElement)?.closest('[data-line-id]');
  const line = lineOf(range.startContainer);
  if (!line) return null;
  if (line !== lineOf(range.endContainer)) return 'across-lines';
  const before = range.cloneRange();
  before.selectNodeContents(line);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  return {
    lineId: line.getAttribute('data-line-id') ?? '',
    start,
    end: start + range.toString().length,
  };
}

/** Cuts a line where highlights begin and end, so overlaps render without nesting. */
export function lineSegments(
  text: string,
  excerpts: Pick<CodedExcerpt, 'id' | 'start' | 'end'>[],
): { text: string; start: number; excerptIds: string[] }[] {
  const cuts = [...new Set([0, text.length, ...excerpts.flatMap((e) => [e.start, e.end])])]
    .filter((cut) => cut >= 0 && cut <= text.length)
    .sort((a, b) => a - b);
  return cuts.slice(0, -1).map((start, index) => ({
    text: text.slice(start, cuts[index + 1]),
    start,
    excerptIds: excerpts.filter((e) => e.start <= start && e.end > start).map((e) => e.id),
  }));
}

export function codeNameProblem(name: string, codes: ResearchCode[]): string | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return 'Name the code.';
  return codes.some((c) => c.name.toLowerCase() === wanted) ? 'This study already has that code.' : null;
}

/** The same span takes the extra code; a new span becomes a new excerpt. */
export function applyCode(
  excerpts: CodedExcerpt[],
  selection: TextSelection,
  codeId: string,
): { kind: 'create'; excerpt: Omit<CodedExcerpt, 'id'> } | { kind: 'update'; id: string; codeIds: string[] } | { kind: 'none' } {
  const existing = excerpts.find(
    (e) =>
      e.transcriptId === selection.transcriptId &&
      e.lineId === selection.lineId &&
      e.start === selection.start &&
      e.end === selection.end,
  );
  if (!existing) return { kind: 'create', excerpt: { ...selection, codeIds: [codeId] } };
  if (existing.codeIds.includes(codeId)) return { kind: 'none' };
  return { kind: 'update', id: existing.id, codeIds: [...existing.codeIds, codeId] };
}

/**
 * FR-2.1.03. Takes a code off every excerpt. An excerpt left with no code has
 * nothing to say, so it goes too; the caller logs both counts.
 */
export function removeCode(
  excerpts: CodedExcerpt[],
  codeId: string,
): { next: CodedExcerpt[]; updates: { id: string; codeIds: string[] }[]; removedIds: string[] } {
  const updates: { id: string; codeIds: string[] }[] = [];
  const removedIds: string[] = [];
  const next: CodedExcerpt[] = [];
  for (const excerpt of excerpts) {
    if (!excerpt.codeIds.includes(codeId)) {
      next.push(excerpt);
      continue;
    }
    const codeIds = excerpt.codeIds.filter((id) => id !== codeId);
    if (codeIds.length === 0) {
      removedIds.push(excerpt.id);
    } else {
      updates.push({ id: excerpt.id, codeIds });
      next.push({ ...excerpt, codeIds });
    }
  }
  return { next, updates, removedIds };
}

export interface ThemeGroup {
  theme: string;
  /** Distinct excerpts, so one carrying two of the theme's codes counts once. */
  count: number;
  excerpts: (CodedExcerpt & { codeNames: string[] })[];
}

/** FR-2.1.03. Excerpts under each theme, with a count. */
export function themeRollup(codes: ResearchCode[], excerpts: CodedExcerpt[]): ThemeGroup[] {
  const themes = [...new Set(codes.map((c) => c.theme))].sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
  return themes.map((theme) => {
    const themed = codes.filter((c) => c.theme === theme);
    const rows = excerpts.flatMap((excerpt) => {
      const codeNames = themed.filter((c) => excerpt.codeIds.includes(c.id)).map((c) => c.name);
      return codeNames.length > 0 ? [{ ...excerpt, codeNames }] : [];
    });
    return { theme, count: rows.length, excerpts: rows };
  });
}

/** The link an excerpt or a piece of evidence uses to reach its source line. */
export const sourceLinePath = (transcriptId: string, lineId: string): string =>
  `/research?tab=coding&transcript=${transcriptId}&line=${lineId}`;

/* ------------------------------------------------------------------ */
/* FR-2.1.04 Win-loss                                                  */
/* ------------------------------------------------------------------ */

export type DealStage = 'Closed won' | 'Closed lost';

/** A closed opportunity as the simulated Salesforce view shows it. */
export interface ClosedDeal {
  id: string;
  name: string;
  accountName: string;
  brandId: string;
  businessUnitId: string;
  regionIds: string[];
  stage: DealStage;
  amount: number;
  /** ISO date */
  closedOn: string;
  ownerStakeholderId: string;
  /** The win-loss study this deal feeds. */
  studyId: string;
}

export interface WinLossRecord {
  id: string;
  dealId: string;
  outcome: 'Won' | 'Lost';
  buyerRole: string;
  /** Top three, most important first. */
  reasons: string[];
  competitor: string;
  /** The transcript the interview link opens; '' when there is none. */
  interviewTranscriptId: string;
}

export const MAX_REASONS = 3;
export const BUYER_ROLES = ['Buyer', 'Champion', 'Technical evaluator', 'End user'];
export const DEAL_REASONS = [
  'Proof of value',
  'Price',
  'Implementation timeline',
  'Integration risk',
  'Compliance evidence',
  'Incumbent relationship',
  'Named delivery lead',
  'Executive sponsor',
];

/** SC-01. Win-loss is an account record, so it never appears for a B2C brand. */
export const winLossApplies = (model: BusinessModel, pack: DemoPackId = activeDemoPackId()): boolean => showsAccounts(researchModel(model, pack));

export interface DealRow extends ClosedDeal {
  record?: WinLossRecord;
  missing: string[];
}

export function winLossMissing(record: WinLossRecord | undefined): string[] {
  if (!record) return ['Win-loss record'];
  const missing: string[] = [];
  if (!record.buyerRole) missing.push('Buyer role');
  if (record.reasons.length === 0) missing.push('Reasons');
  if (!record.competitor) missing.push('Competitor');
  if (!record.interviewTranscriptId) missing.push('Interview link');
  return missing;
}

export function dealRows(deals: ClosedDeal[], records: WinLossRecord[]): DealRow[] {
  return deals.map((deal) => {
    const record = records.find((r) => r.dealId === deal.id);
    return { ...deal, record, missing: winLossMissing(record) };
  });
}

/** SC-01 and the scope switcher, applied once for the tab and the header tile. */
export function scopedDealRows(
  deals: ClosedDeal[],
  records: WinLossRecord[],
  scope: ResearchScope,
  edb: EnterpriseDB = getEnterpriseDB(),
): DealRow[] {
  const applicable = deals.filter(
    (deal) => inResearchScope(deal, scope) && winLossApplies(businessModelOf(deal.brandId, edb)),
  );
  return dealRows(applicable, records);
}

/** FR-2.1.04. A lost deal with no record at all has no reason either. */
export const isMissingLossReason = (row: DealRow): boolean =>
  row.stage === 'Closed lost' && (row.record?.reasons.length ?? 0) === 0;

export const MISSING_LOSS_REASON = 'Missing loss reason';

export const missingLossReason = (rows: DealRow[]): DealRow[] => rows.filter(isMissingLossReason);

export const newWinLossRecord = (deal: ClosedDeal): Omit<WinLossRecord, 'id'> => ({
  dealId: deal.id,
  outcome: deal.stage === 'Closed won' ? 'Won' : 'Lost',
  buyerRole: '',
  reasons: [],
  competitor: '',
  interviewTranscriptId: '',
});

export function reasonsProblem(reasons: string[]): string | null {
  if (reasons.length > MAX_REASONS) return `Keep the top ${MAX_REASONS} reasons.`;
  return new Set(reasons).size === reasons.length ? null : 'Each reason can appear once.';
}

/* ------------------------------------------------------------------ */
/* FR-2.1.05 Repository                                                */
/* ------------------------------------------------------------------ */

export type Confidence = 'High' | 'Medium' | 'Low';
export type TagKind = 'segment' | 'stage' | 'channel' | 'brand' | 'date';

export const TAG_KINDS: TagKind[] = ['segment', 'stage', 'channel', 'brand', 'date'];
export const CUSTOMER_STAGES = ['Awareness', 'Consideration', 'Decision', 'Onboarding', 'Retention'];
export const REVIEW_AFTER_MONTHS = 18;

export interface EvidenceItem {
  id: string;
  kind: 'Excerpt' | 'Survey result' | 'Win-loss' | 'Usability finding';
  text: string;
  transcriptId?: string;
  lineId?: string;
}

export interface Insight {
  id: string;
  title: string;
  implication: string;
  studyId: string;
  confidence: Confidence;
  /** ISO date */
  capturedOn: string;
  segmentIds: string[];
  stages: string[];
  channelIds: string[];
  brandIds: string[];
  evidence: EvidenceItem[];
  /** Campaign plans that used this insight. */
  usedInCampaignIds: string[];
}

export const tagKey = (kind: TagKind, value: string): string => `${kind}:${value}`;

export function dateTag(iso: string): string {
  const [year, month] = iso.split('-').map(Number);
  return `${year} Q${Math.ceil(month / 3)}`;
}

/** The date tag comes from the capture date, so the two can never disagree. */
export function insightTagKeys(insight: Insight): string[] {
  return [
    ...insight.segmentIds.map((id) => tagKey('segment', id)),
    ...insight.stages.map((stage) => tagKey('stage', stage)),
    ...insight.channelIds.map((id) => tagKey('channel', id)),
    ...insight.brandIds.map((id) => tagKey('brand', id)),
    tagKey('date', dateTag(insight.capturedOn)),
  ];
}

/** Masked evidence is left out, so a search for a masked value returns no match. */
export function insightSearchText(insight: Insight, studyName: string, evidenceVisible: boolean): string {
  const parts = [insight.title, insight.implication, studyName];
  if (evidenceVisible) parts.push(...insight.evidence.map((e) => e.text));
  return parts.join(' ').toLowerCase();
}

/** FR-2.1.05. Tags combine with AND: an insight must carry every selected one. */
export function filterInsights(
  insights: Insight[],
  query: {
    tags: string[];
    search: string;
    studyName: (studyId: string) => string;
    evidenceVisible: (insight: Insight) => boolean;
  },
): Insight[] {
  const needle = query.search.trim().toLowerCase();
  return insights.filter((insight) => {
    const carried = insightTagKeys(insight);
    if (!query.tags.every((tag) => carried.includes(tag))) return false;
    if (!needle) return true;
    const text = insightSearchText(insight, query.studyName(insight.studyId), query.evidenceVisible(insight));
    return text.includes(needle);
  });
}

/** Each tag value on offer for a kind, with how many insights carry it. */
export function tagValues(insights: Insight[], kind: TagKind): { key: string; value: string; count: number }[] {
  const prefix = `${kind}:`;
  const counts = new Map<string, number>();
  for (const key of insights.flatMap(insightTagKeys)) {
    if (key.startsWith(prefix)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => ({ key, value: key.slice(prefix.length), count }))
    .sort((a, b) => a.value.localeCompare(b.value, DEFAULT_LOCALE));
}

/** The date `months` before a moment, clamped so 31 August does not spill over. */
export function isoMonthsBefore(nowMs: number, months: number): string {
  const now = new Date(nowMs);
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(now.getUTCDate(), lastDay));
  return first.toISOString().slice(0, 10);
}

/** FR-2.1.05. Exactly 18 months old is not yet older than 18 months. */
export const needsReview = (insight: Pick<Insight, 'capturedOn'>, nowMs: number = DEMO_NOW_MS): boolean =>
  insight.capturedOn < isoMonthsBefore(nowMs, REVIEW_AFTER_MONTHS);

/* ------------------------------------------------------------------ */
/* FR-2.1.06 Readouts                                                  */
/* ------------------------------------------------------------------ */

export const MAX_SUMMARY_LENGTH = 140;

export interface ReadoutItem {
  insightId: string;
  summary: string;
  implication: string;
}

export interface Readout {
  id: string;
  title: string;
  status: 'Draft' | 'Shared';
  items: ReadoutItem[];
  /** The roles the read-only link opens for. */
  shareRoles: AppRole[];
  ownerStakeholderId: string;
  /** ISO date */
  createdOn: string;
  /** Absent means enterprise-wide. */
  brandId?: string;
}

export const readoutItemsFrom = (insights: Insight[]): ReadoutItem[] =>
  insights.map((insight) => ({
    insightId: insight.id,
    summary: insight.title,
    implication: insight.implication,
  }));

export function summaryProblem(summary: string): string | null {
  if (!summary.trim()) return 'Write the one-line summary.';
  if (/\r|\n/.test(summary)) return 'Keep the summary to one line.';
  return summary.length > MAX_SUMMARY_LENGTH ? `Keep the summary under ${MAX_SUMMARY_LENGTH} characters.` : null;
}

export interface ReadoutErrors {
  title?: string;
  items?: string;
  /** By insight id. */
  summaries: Record<string, string>;
  implications: Record<string, string>;
}

export function validateReadout(draft: Pick<Readout, 'title' | 'items'>): ReadoutErrors {
  const errors: ReadoutErrors = { summaries: {}, implications: {} };
  if (!draft.title.trim()) errors.title = 'Name the readout.';
  if (draft.items.length === 0) errors.items = 'Select at least one insight.';
  for (const item of draft.items) {
    const problem = summaryProblem(item.summary);
    if (problem) errors.summaries[item.insightId] = problem;
    if (!item.implication.trim()) errors.implications[item.insightId] = 'State the implication.';
  }
  return errors;
}

export const readoutHasErrors = (errors: ReadoutErrors): boolean =>
  Boolean(errors.title || errors.items) ||
  Object.keys(errors.summaries).length > 0 ||
  Object.keys(errors.implications).length > 0;

export function readoutShareBlockers(readout: Readout, role: AppRole): string[] {
  const blockers: string[] = [];
  if (!canApproveResearch(role)) blockers.push('Only an approver can share a readout.');
  if (readout.items.length === 0) blockers.push('Add at least one insight.');
  if (readout.shareRoles.length === 0) blockers.push('Choose the roles it opens for.');
  return blockers;
}

/** A draft is work in progress; once shared, the link follows the named roles only. */
export function canOpenReadout(readout: Pick<Readout, 'status' | 'shareRoles'>, role: AppRole): boolean {
  return readout.status === 'Draft' ? canEditResearch(role) : readout.shareRoles.includes(role);
}

export const readoutPath = (readoutId: string): string => `/research?readout=${readoutId}`;

/** The full link to share. The app is served under a base path, which `to` props get from the router. */
export const readoutLink = (origin: string, basePath: string, readoutId: string): string =>
  `${origin}${basePath.replace(/\/$/, '')}${readoutPath(readoutId)}`;

export interface ReadoutView {
  insightId: string;
  summary: string;
  implication: string;
  confidence?: Confidence;
  studyName: string;
  evidenceCount: number;
  evidenceMasked: boolean;
  /** Empty when masked: the text never leaves this function. */
  evidence: EvidenceItem[];
}

/**
 * FR-2.1.06. What a role may see of a readout. `previewRole` narrows and can
 * never widen, so "view as" cannot lift a mask off the signed-in user.
 */
export function projectReadout(
  readout: Pick<Readout, 'items'>,
  insights: Insight[],
  studies: ResearchStudy[],
  role: AppRole,
  previewRole: AppRole = role,
): ReadoutView[] {
  return readout.items.map((item) => {
    const insight = insights.find((i) => i.id === item.insightId);
    const study = studies.find((s) => s.id === insight?.studyId);
    const classification = study?.classification ?? 'Restricted';
    const allowed = canAccessStudy(role, classification) && canAccessStudy(previewRole, classification);
    return {
      insightId: item.insightId,
      summary: item.summary,
      implication: item.implication,
      confidence: insight?.confidence,
      studyName: study?.name ?? 'Source study removed',
      evidenceCount: insight?.evidence.length ?? 0,
      evidenceMasked: !allowed,
      evidence: allowed ? (insight?.evidence ?? []) : [],
    };
  });
}

/* ------------------------------------------------------------------ */
/* List helpers                                                        */
/* ------------------------------------------------------------------ */

export function sortRows<T>(rows: T[], value: (row: T) => string | number, direction: 'asc' | 'desc'): T[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (typeof x === 'number' && typeof y === 'number') return sign * (x - y);
    const [left, right] = [String(x), String(y)];
    return sign * left.localeCompare(right, DEFAULT_LOCALE);
  });
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface ResearchSeed {
  studies: ResearchStudy[];
  surveys: Survey[];
  transcripts: Transcript[];
  codes: ResearchCode[];
  excerpts: CodedExcerpt[];
  deals: ClosedDeal[];
  winLossRecords: WinLossRecord[];
  insights: Insight[];
  readouts: Readout[];
}

/** A brand to write records about, with the names those records read in. */
interface BrandPick {
  id: string;
  name: string;
  product: string;
  competitor: string;
  model: BusinessModel;
  businessUnitId?: string;
  regionIds: string[];
}

interface SeedContext {
  db: SeedDB;
  edb: EnterpriseDB;
  goals: Goal[];
  business: BrandPick;
  consumer: BrandPick;
}

function shiftDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function brandPick(db: SeedDB, edb: EnterpriseDB, brandId: string): BrandPick {
  const brand = db.brands.find((b) => b.id === brandId) ?? db.brands[0];
  const campaigns = db.campaigns.filter((c) => c.brandId === brand.id);
  const rival = db.competitors.find((c) => c.focusBrandIds.includes(brand.id)) ?? db.competitors[0];
  const product = edb.products.find((p) => p.brandId === brand.id && p.status === 'Active');
  return {
    id: brand.id,
    name: brand.name,
    product: product?.name ?? brand.name,
    competitor: rival.name,
    model: businessModelOf(brand.id, edb),
    businessUnitId: campaigns[0]?.businessUnitId,
    regionIds: [...new Set(campaigns.flatMap((c) => c.regionIds))].sort(),
  };
}

/** The first brand of the wanted model, preferring one that has a live product. */
function pickBrand(
  db: SeedDB,
  edb: EnterpriseDB,
  strict: BusinessModel,
  fallback: (model: BusinessModel) => boolean,
): BrandPick {
  const withProduct = (id: string) => edb.products.some((p) => p.brandId === id && p.status === 'Active');
  const strictBrands = db.brands.filter((b) => businessModelOf(b.id, edb) === strict);
  const looseBrands = db.brands.filter((b) => fallback(businessModelOf(b.id, edb)));
  const pool = strictBrands.length > 0 ? strictBrands : looseBrands;
  const brand = pool.find((b) => withProduct(b.id)) ?? pool[0] ?? db.brands[0];
  return brandPick(db, edb, brand.id);
}

const NOT_RESEARCHABLE = /employee|press|analyst|investor|holder|talent/i;

/** Segments for a study: the brand's own first, then by size for its audience. */
function pickSegments(c: SeedContext, brand: BrandPick, audience: 'B2B' | 'B2C', count: number): string[] {
  const stem = brand.name.split(' ')[0].toLowerCase();
  const scored = c.db.segments
    .filter((s) => !NOT_RESEARCHABLE.test(s.name))
    .map((s) => ({
      id: s.id,
      own: s.name.toLowerCase().includes(stem) ? 0 : 1,
      size: audience === 'B2B' ? s.population : -s.population,
    }))
    .sort((a, b) => a.own - b.own || a.size - b.size);
  return scored.slice(0, count).map((s) => s.id);
}

function pickGoal(c: SeedContext, brand: BrandPick, salt: string): string {
  const named = c.goals.find((g) => g.title.includes(brand.name));
  return (named ?? c.goals[Math.floor(stableFraction(salt) * c.goals.length)]).id;
}

const ownerOf = (db: SeedDB, role: AppRole): string =>
  (db.stakeholders.find((s) => s.role === role) ?? db.stakeholders[0]).id;

function buildStudies(c: SeedContext): ResearchStudy[] {
  const { db, business: b, consumer: k } = c;
  const inBrand = (brand: BrandPick) => ({
    brandId: brand.id,
    businessUnitId: brand.businessUnitId,
    regionIds: brand.regionIds,
  });
  const shared = { regionIds: [] };
  const insights = ownerOf(db, 'Brand Manager');
  const manager = ownerOf(db, 'Campaign Manager');
  const householdBrand = k.model === 'B2C';

  return [
    {
      id: 'RST-001',
      name: `${b.product} buying committee interviews`,
      researchQuestion: `What moves a buying committee to shortlist ${b.product} over ${b.competitor}?`,
      goalId: pickGoal(c, b, 'RST-001'),
      method: 'interview',
      design: 'Buying committee interview',
      sampleDefinition: 'Recent evaluators, at least two committee roles per account',
      sampleSize: 12,
      segmentIds: pickSegments(c, b, 'B2B', 2),
      fieldStart: shiftDays(TODAY, -40),
      fieldEnd: shiftDays(TODAY, 20),
      ownerStakeholderId: insights,
      status: 'In field',
      classification: 'Confidential',
      ...inBrand(b),
    },
    {
      id: 'RST-002',
      name: `${db.org.name} win-loss programme`,
      researchQuestion: 'Why do closed deals go the way they do, in the words of the people who decided?',
      goalId: pickGoal(c, b, 'RST-002'),
      method: 'win-loss',
      design: 'Win-loss study',
      sampleDefinition: 'Every closed deal on a B2B or mixed brand in the last two quarters',
      sampleSize: 24,
      segmentIds: pickSegments(c, b, 'B2B', 1),
      fieldStart: shiftDays(TODAY, -120),
      fieldEnd: shiftDays(TODAY, 60),
      ownerStakeholderId: manager,
      status: 'In field',
      classification: 'Confidential',
      ...shared,
    },
    {
      id: 'RST-003',
      name: `${k.product} ${householdBrand ? 'household' : 'customer'} survey`,
      researchQuestion: `What would make ${k.product} the first choice over ${k.competitor}?`,
      goalId: pickGoal(c, k, 'RST-003'),
      method: 'survey',
      design: householdBrand ? 'Household survey' : 'Consumer survey',
      sampleDefinition: 'Decision makers who bought or considered in the last 12 months',
      sampleSize: 400,
      segmentIds: pickSegments(c, k, 'B2C', 2),
      fieldStart: shiftDays(TODAY, -21),
      fieldEnd: shiftDays(TODAY, 14),
      ownerStakeholderId: insights,
      status: 'In field',
      classification: 'Internal',
      ...inBrand(k),
    },
    {
      id: 'RST-004',
      name: `${db.org.name} brand tracker`,
      researchQuestion: `How do trust and preference for ${db.org.name} move quarter on quarter?`,
      goalId: pickGoal(c, k, 'RST-004'),
      method: 'survey',
      design: 'Brand tracker',
      sampleDefinition: 'A balanced sample across every brand, using the shared sample rules',
      sampleSize: 240,
      segmentIds: pickSegments(c, k, 'B2C', 1),
      fieldStart: shiftDays(TODAY, -60),
      fieldEnd: shiftDays(TODAY, -5),
      ownerStakeholderId: insights,
      status: 'In field',
      classification: 'Internal',
      ...shared,
    },
    {
      id: 'RST-005',
      name: `${k.name} diary study`,
      researchQuestion: `What happens in the two weeks between noticing ${k.product} and choosing?`,
      goalId: pickGoal(c, k, 'RST-005'),
      method: 'survey',
      design: 'Diary study',
      sampleDefinition: 'Participants keeping a two-week diary, with a mid-point check-in',
      sampleSize: 120,
      segmentIds: pickSegments(c, k, 'B2C', 2),
      fieldStart: shiftDays(TODAY, -14),
      fieldEnd: shiftDays(TODAY, 7),
      ownerStakeholderId: manager,
      status: 'In field',
      classification: 'Internal',
      ...inBrand(k),
    },
    {
      id: 'RST-006',
      name: `${b.product} onboarding usability test`,
      researchQuestion: 'Where do new users stall in their first session?',
      goalId: pickGoal(c, b, 'RST-006'),
      method: 'usability',
      design: 'Moderated usability test',
      sampleDefinition: 'First-time users, moderated, 45 minutes each',
      sampleSize: 6,
      segmentIds: pickSegments(c, b, 'B2B', 1),
      fieldStart: shiftDays(TODAY, -560),
      fieldEnd: shiftDays(TODAY, -530),
      ownerStakeholderId: insights,
      status: 'Completed',
      classification: 'Public',
      ...inBrand(b),
    },
    {
      id: 'RST-007',
      name: `${k.name} perception interviews`,
      researchQuestion: `What do people believe about ${k.name} before they try it?`,
      goalId: pickGoal(c, k, 'RST-007'),
      method: 'interview',
      design: 'Consumer interview',
      sampleDefinition: 'Non-customers who know the category',
      sampleSize: 16,
      segmentIds: pickSegments(c, k, 'B2C', 1),
      fieldStart: shiftDays(TODAY, -710),
      fieldEnd: shiftDays(TODAY, -664),
      ownerStakeholderId: insights,
      status: 'Completed',
      classification: 'Internal',
      ...inBrand(k),
    },
    {
      id: 'RST-012',
      name: `${b.name} pricing perception interviews`,
      researchQuestion: 'What do buyers really compare when they say the decision came down to price?',
      goalId: pickGoal(c, b, 'RST-012'),
      method: 'interview',
      design: 'Buying committee interview',
      sampleDefinition: 'Finance and procurement leads from the last four quarters of deals',
      sampleSize: 8,
      segmentIds: pickSegments(c, b, 'B2B', 1),
      fieldStart: shiftDays(TODAY, -90),
      fieldEnd: shiftDays(TODAY, -45),
      ownerStakeholderId: ownerOf(db, 'CMO'),
      status: 'Completed',
      classification: 'Restricted',
      ...inBrand(b),
    },
    {
      id: 'RST-008',
      name: `${k.product} pricing survey`,
      researchQuestion: 'Which price points hold up against the alternatives?',
      goalId: '',
      method: 'survey',
      design: 'Consumer survey',
      sampleDefinition: 'Recent category buyers',
      sampleSize: 300,
      segmentIds: [],
      fieldStart: shiftDays(TODAY, 21),
      fieldEnd: shiftDays(TODAY, 49),
      ownerStakeholderId: manager,
      status: 'Draft',
      classification: 'Internal',
      ...inBrand(k),
    },
    {
      id: 'RST-009',
      name: `${b.product} renewal interviews`,
      researchQuestion: 'What decides a renewal before the commercial conversation starts?',
      goalId: pickGoal(c, b, 'RST-009'),
      method: 'interview',
      design: 'Buying committee interview',
      sampleDefinition: 'Accounts inside 120 days of renewal',
      sampleSize: 10,
      segmentIds: [],
      fieldStart: shiftDays(TODAY, 14),
      fieldEnd: shiftDays(TODAY, 56),
      ownerStakeholderId: insights,
      status: 'Draft',
      classification: 'Confidential',
      ...inBrand(b),
    },
    {
      id: 'RST-010',
      name: `${b.name} account survey`,
      researchQuestion: 'How satisfied are accounts with the service they get after the sale?',
      goalId: '',
      method: 'survey',
      design: 'Account survey',
      sampleDefinition: 'Named contacts at active accounts',
      sampleSize: 150,
      segmentIds: pickSegments(c, b, 'B2B', 1),
      fieldStart: shiftDays(TODAY, 28),
      fieldEnd: shiftDays(TODAY, 70),
      ownerStakeholderId: manager,
      status: 'Draft',
      classification: 'Internal',
      ...inBrand(b),
    },
    {
      id: 'RST-011',
      name: `${k.product} concept survey`,
      researchQuestion: 'Which of three concepts earns the strongest intent to try?',
      goalId: pickGoal(c, k, 'RST-011'),
      method: 'survey',
      design: 'Consumer survey',
      sampleDefinition: 'Category buyers, split evenly across the three concepts',
      sampleSize: 300,
      segmentIds: pickSegments(c, k, 'B2C', 2),
      fieldStart: shiftDays(TODAY, 7),
      fieldEnd: shiftDays(TODAY, 35),
      ownerStakeholderId: insights,
      status: 'Draft',
      classification: 'Internal',
      ...inBrand(k),
    },
  ];
}

function buildSurveys(c: SeedContext): Survey[] {
  const { db, consumer: k } = c;
  /* Large cohorts first: there is no business-model tag on a persona to read. */
  const personas = [...db.customerPersonas].sort((a, b) => b.cohortSize - a.cohortSize).map((p) => p.id);
  const persona = (index: number) => personas[index % personas.length];
  const quota = (id: string, index: number, limit: number, completes: number): SurveyQuota => ({
    id,
    personaId: persona(index),
    limit,
    completes,
  });
  const question = (
    id: string,
    type: QuestionType,
    text: string,
    options: string[] = [],
    skip?: SkipRule,
  ): SurveyQuestion => ({ id, type, text, options, ...(skip ? { skip } : {}) });

  const opening =
    k.model === 'B2C'
      ? question('Q1', 'single', 'Which best describes your household?', [
          'Single adult',
          'Couple',
          'Family with children',
          'Shared household',
        ])
      : question('Q1', 'single', 'Who are you choosing for?', [
          'Myself',
          'My household',
          'My team',
          'My organisation',
        ]);

  return [
    {
      id: 'SVY-001',
      studyId: 'RST-003',
      title: `${k.product} first-choice survey`,
      provider: 'Qualtrics',
      externalStudyId: 'SV_3kQ8zR1mT',
      status: 'Open',
      questions: [
        opening,
        question('Q2', 'single', `Have you considered ${k.product} in the last six months?`, ['Yes', 'No'], {
          whenOption: 'No',
          goTo: 'Q5',
        }),
        question('Q3', 'scale', `How likely are you to choose ${k.product} over ${k.competitor}?`),
        question('Q4', 'multiple', 'What would make you choose it?', [
          'A lower price',
          'Clearer proof',
          'A recommendation',
          'Easier to get started',
        ]),
        question('Q5', 'scale', `How much do you trust ${k.name}?`),
        question('Q6', 'open', `What is the one thing ${k.name} should change?`),
      ],
      quotas: [quota('QTA-1', 0, 150, 146), quota('QTA-2', 1, 200, 128), quota('QTA-3', 2, 80, 41)],
      syncLog: [
        { at: `${shiftDays(TODAY, -7)}T06:00:00Z`, status: 'Succeeded', accepted: 188, rejected: 0, note: 'Responses added' },
        { at: `${shiftDays(TODAY, -3)}T06:00:00Z`, status: 'Succeeded', accepted: 127, rejected: 0, note: 'Responses added' },
        { at: `${shiftDays(TODAY, -1)}T06:00:00Z`, status: 'Failed', accepted: 0, rejected: 0, note: 'Provider timed out (simulated)' },
      ],
    },
    {
      id: 'SVY-002',
      studyId: 'RST-004',
      title: `${db.org.name} quarterly tracker`,
      provider: 'SurveyMonkey',
      externalStudyId: '418820571',
      status: 'Closed',
      questions: [
        question('Q1', 'single', `Have you heard of ${db.org.name}?`, ['Yes', 'No'], {
          whenOption: 'No',
          goTo: SKIP_TO_END,
        }),
        question('Q2', 'scale', `How much do you trust ${db.org.name}?`),
        question('Q3', 'multiple', 'Which words fit best?', ['Reliable', 'Innovative', 'Expensive', 'Distant']),
      ],
      quotas: [quota('QTA-1', 0, 120, 120), quota('QTA-2', 1, 120, 97)],
      syncLog: [
        { at: `${shiftDays(TODAY, -30)}T06:00:00Z`, status: 'Succeeded', accepted: 140, rejected: 0, note: 'Responses added' },
        { at: `${shiftDays(TODAY, -6)}T06:00:00Z`, status: 'Succeeded', accepted: 77, rejected: 12, note: 'Quota reached, survey closed' },
      ],
    },
    {
      id: 'SVY-003',
      studyId: 'RST-011',
      title: `${k.product} concept test`,
      provider: 'Qualtrics',
      externalStudyId: '',
      status: 'Draft',
      questions: [
        question('Q1', 'single', 'Which concept appeals most?', ['Concept A', 'Concept B', 'Concept C', 'None of these'], {
          whenOption: 'None of these',
          goTo: 'Q3',
        }),
        question('Q2', 'scale', 'How likely are you to try it?'),
        question('Q3', 'open', 'What would you change?'),
      ],
      quotas: [quota('QTA-1', 0, 100, 0)],
      syncLog: [],
    },
  ];
}

function buildTranscripts(c: SeedContext): Transcript[] {
  const { business: b, consumer: k } = c;
  const turns = (...texts: string[]): TranscriptLine[] =>
    texts.map((text, index) => ({
      id: `L${index + 1}`,
      speaker: index % 2 === 0 ? 'Interviewer' : 'Participant',
      text,
    }));
  return [
    {
      id: 'TRN-001',
      studyId: 'RST-001',
      title: `Buying committee interview, ${b.product}`,
      participant: 'Technical evaluator',
      heldOn: shiftDays(TODAY, -18),
      lines: turns(
        `Walk me through how ${b.product} reached your shortlist.`,
        `Procurement asked for three vendors and ${b.competitor} was already approved, so we had to prove the case on evidence rather than on price.`,
        'Who had the final word on the buying committee?',
        'The technical evaluator could stop it, but finance signed it. Nobody wanted to be the person who picked the risky option.',
        'What nearly stopped the deal?',
        'The compliance questionnaire took six weeks because nobody could tell us who owned the answers.',
        'What would have shortened the evaluation?',
        'A reference customer in our own sector. One call with a peer is worth more than any brochure.',
        `Anything ${b.name} should do differently next time?`,
        'Show the rollback plan early. Knowing how we get out made it easier to say yes.',
      ),
    },
    {
      id: 'TRN-002',
      studyId: 'RST-002',
      title: `Win-loss interview, ${b.product}`,
      participant: 'Buyer',
      heldOn: shiftDays(TODAY, -32),
      lines: turns(
        `You chose ${b.competitor} in the end. What tipped it?`,
        'Their implementation timeline was shorter by a full quarter and the commercial terms were simpler to approve.',
        `How did ${b.product} come across?`,
        'Strong on substance, but the proposal arrived after our internal deadline and we lost confidence in the follow-through.',
        `Would you evaluate ${b.name} again?`,
        'Yes, if there is a named delivery lead from day one. We never knew who owned our account.',
      ),
    },
    {
      id: 'TRN-003',
      studyId: 'RST-005',
      title: `Diary entries, ${k.name}`,
      participant: 'Diary participant',
      heldOn: shiftDays(TODAY, -6),
      lines: [
        `We compared ${k.product} with ${k.competitor} this evening. The price was fine, but getting started looked like a weekend job.`,
        'We asked what happens if it does not work for us, and could not find the returns policy on a phone.',
        'A neighbour recommended it, and that did more than the adverts.',
        'Decided to wait until the next offer. Nothing is urgent, and a better deal usually turns up.',
      ].map((text, index) => ({ id: `L${index + 1}`, speaker: `Day ${index * 3 + 1}`, text })),
    },
  ];
}

const seedCodes: ResearchCode[] = [
  { id: 'COD-001', studyId: 'RST-001', name: 'Proof before price', theme: 'Trust and proof' },
  { id: 'COD-002', studyId: 'RST-001', name: 'Peer reference', theme: 'Trust and proof' },
  { id: 'COD-003', studyId: 'RST-001', name: 'Exit plan', theme: 'Trust and proof' },
  { id: 'COD-004', studyId: 'RST-001', name: 'Procurement friction', theme: 'Buying friction' },
  { id: 'COD-005', studyId: 'RST-001', name: 'Personal risk', theme: 'Buying friction' },
  { id: 'COD-006', studyId: 'RST-002', name: 'Delivery timeline', theme: 'Commercial' },
  { id: 'COD-007', studyId: 'RST-002', name: 'Named owner', theme: 'Service' },
  { id: 'COD-008', studyId: 'RST-002', name: 'Follow-through', theme: 'Service' },
  { id: 'COD-009', studyId: 'RST-005', name: 'Effort to start', theme: 'Friction' },
  { id: 'COD-010', studyId: 'RST-005', name: 'Reassurance', theme: 'Friction' },
  { id: 'COD-011', studyId: 'RST-005', name: 'Word of mouth', theme: 'Influence' },
];

function excerptOf(
  id: string,
  transcript: Transcript | undefined,
  lineId: string,
  phrase: string,
  codeIds: string[],
): CodedExcerpt {
  const text = transcript?.lines.find((l) => l.id === lineId)?.text ?? '';
  const start = text.indexOf(phrase);
  return { id, transcriptId: transcript?.id ?? '', lineId, start, end: start + phrase.length, text: phrase, codeIds };
}

function buildExcerpts(transcripts: Transcript[]): CodedExcerpt[] {
  const [committee, winLoss, diary] = transcripts;
  return [
    excerptOf('EXC-001', committee, 'L2', 'prove the case on evidence rather than on price', ['COD-001']),
    excerptOf('EXC-002', committee, 'L4', 'Nobody wanted to be the person who picked the risky option', ['COD-005', 'COD-001']),
    excerptOf('EXC-003', committee, 'L6', 'The compliance questionnaire took six weeks', ['COD-004']),
    excerptOf('EXC-004', committee, 'L8', 'One call with a peer is worth more than any brochure', ['COD-002']),
    excerptOf('EXC-005', committee, 'L10', 'Show the rollback plan early', ['COD-003']),
    excerptOf('EXC-006', winLoss, 'L2', 'implementation timeline was shorter by a full quarter', ['COD-006']),
    excerptOf('EXC-007', winLoss, 'L4', 'we lost confidence in the follow-through', ['COD-008']),
    excerptOf('EXC-008', winLoss, 'L6', 'a named delivery lead from day one', ['COD-007']),
    excerptOf('EXC-009', diary, 'L1', 'getting started looked like a weekend job', ['COD-009']),
    excerptOf('EXC-010', diary, 'L2', 'could not find the returns policy on a phone', ['COD-010']),
    excerptOf('EXC-011', diary, 'L3', 'A neighbour recommended it', ['COD-011']),
  ];
}

const ACCOUNT_NAMES = [
  'Harbourline Group',
  'Castellan Holdings',
  'Arden Consortium',
  'Tessera Partners',
  'Ostrava Union',
  'Fenwick Alliance',
  'Larkmoor Group',
  'Quillon Holdings',
  'Sundry Bay Partners',
  'Marlowe Trust',
];

/** How complete each seeded deal's record is. Together they exercise every flag. */
const DEAL_PATTERN: {
  stage: DealStage;
  record: 'full' | 'no reasons' | 'none' | 'no competitor or link' | 'no role';
}[] = [
  { stage: 'Closed lost', record: 'full' },
  { stage: 'Closed lost', record: 'no reasons' },
  { stage: 'Closed lost', record: 'none' },
  { stage: 'Closed won', record: 'full' },
  { stage: 'Closed won', record: 'no competitor or link' },
  { stage: 'Closed lost', record: 'no role' },
  { stage: 'Closed won', record: 'none' },
  { stage: 'Closed won', record: 'full' },
  { stage: 'Closed lost', record: 'full' },
  { stage: 'Closed lost', record: 'none' },
];

function buildDeals(c: SeedContext): { deals: ClosedDeal[]; records: WinLossRecord[] } {
  const { db, edb } = c;
  const brands = db.brands
    /* Built as written; a retail company drops its deals afterwards (RES-004). */
    .filter((brand) => showsAccounts(businessModelOf(brand.id, edb)))
    .map((brand) => brandPick(db, edb, brand.id));
  const deals: ClosedDeal[] = [];
  const records: WinLossRecord[] = [];
  DEAL_PATTERN.forEach(({ stage, record }, index) => {
    const brand = brands[index % brands.length];
    const id = `OPP-${String(index + 1).padStart(3, '0')}`;
    const account = ACCOUNT_NAMES[index % ACCOUNT_NAMES.length];
    deals.push({
      id,
      name: `${account}, ${brand.product}`,
      accountName: account,
      brandId: brand.id,
      businessUnitId: brand.businessUnitId ?? db.businessUnits[0].id,
      regionIds: brand.regionIds.slice(0, 1),
      stage,
      amount: 80_000 + Math.round(varied(id) * 800) * 1000,
      closedOn: shiftDays(TODAY, -(9 + index * 11)),
      ownerStakeholderId: ownerOf(db, 'Campaign Manager'),
      studyId: 'RST-002',
    });
    if (record === 'none') return;
    const first = Math.floor(varied(id) * DEAL_REASONS.length);
    const reasons = [0, 3, 5].map((step) => DEAL_REASONS[(first + step) % DEAL_REASONS.length]);
    records.push({
      id: `WLR-${String(records.length + 1).padStart(3, '0')}`,
      dealId: id,
      outcome: stage === 'Closed won' ? 'Won' : 'Lost',
      buyerRole: record === 'no role' ? '' : BUYER_ROLES[index % BUYER_ROLES.length],
      reasons: record === 'no reasons' ? [] : reasons,
      competitor: record === 'no competitor or link' ? '' : brand.competitor,
      interviewTranscriptId: record === 'full' ? 'TRN-002' : '',
    });
  });
  return { deals, records };
}

function buildInsights(c: SeedContext): Insight[] {
  const { db, edb, business: b, consumer: k } = c;
  const studies = buildStudies(c);
  const segmentsOf = (id: string) => studies.find((s) => s.id === id)?.segmentIds ?? [];
  const channels = (brand: BrandPick, offset: number): string[] => {
    const active = channelsForBrand(brand.id, edb).filter((p) => p.status === 'Active');
    return [active[0].id, active[(offset + 1) % active.length].id];
  };
  const plans = (brand: BrandPick, id: string): string[] => {
    const own = db.campaigns.filter((campaign) => campaign.brandId === brand.id);
    return own.slice(0, Math.floor(varied(id) * Math.min(own.length + 1, 4))).map((campaign) => campaign.id);
  };
  const quote = (id: string, transcriptId: string, lineId: string, text: string): EvidenceItem => ({
    id,
    kind: 'Excerpt',
    text,
    transcriptId,
    lineId,
  });
  const fact = (id: string, kind: EvidenceItem['kind'], text: string): EvidenceItem => ({ id, kind, text });
  const insight = (
    id: string,
    brand: BrandPick,
    fields: Pick<Insight, 'title' | 'implication' | 'studyId' | 'confidence' | 'capturedOn' | 'stages' | 'evidence'>,
    offset: number,
  ): Insight => ({
    id,
    ...fields,
    segmentIds: segmentsOf(fields.studyId),
    channelIds: channels(brand, offset),
    brandIds: [brand.id],
    usedInCampaignIds: plans(brand, id),
  });

  return [
    insight('INS-001', b, {
      title: 'Buying committees want proof of value before they will discuss price',
      implication: `Lead ${b.product} proposals with evidence, and keep commercial terms for the second meeting.`,
      studyId: 'RST-001',
      confidence: 'High',
      capturedOn: shiftDays(TODAY, -12),
      stages: ['Consideration', 'Decision'],
      evidence: [
        quote('EV-1', 'TRN-001', 'L2', 'prove the case on evidence rather than on price'),
        quote('EV-2', 'TRN-001', 'L4', 'Nobody wanted to be the person who picked the risky option'),
      ],
    }, 0),
    insight('INS-002', b, {
      title: 'A peer reference in the same sector outweighs any brochure',
      implication: 'Offer a sector reference call before the shortlist closes.',
      studyId: 'RST-001',
      confidence: 'Medium',
      capturedOn: shiftDays(TODAY, -10),
      stages: ['Decision'],
      evidence: [quote('EV-1', 'TRN-001', 'L8', 'One call with a peer is worth more than any brochure')],
    }, 1),
    insight('INS-003', b, {
      title: 'A visible exit plan makes the yes easier',
      implication: 'Put the rollback plan in the first technical review.',
      studyId: 'RST-001',
      confidence: 'Medium',
      capturedOn: shiftDays(TODAY, -9),
      stages: ['Decision', 'Onboarding'],
      evidence: [quote('EV-1', 'TRN-001', 'L10', 'Show the rollback plan early')],
    }, 2),
    insight('INS-004', b, {
      title: 'Losses trace to late proposals and no named delivery lead',
      implication: 'Name a delivery lead at qualification and hold the proposal date.',
      studyId: 'RST-002',
      confidence: 'High',
      capturedOn: shiftDays(TODAY, -25),
      stages: ['Decision'],
      evidence: [
        quote('EV-1', 'TRN-002', 'L4', 'we lost confidence in the follow-through'),
        quote('EV-2', 'TRN-002', 'L6', 'a named delivery lead from day one'),
        fact('EV-3', 'Win-loss', `${b.competitor} was named in most lost deals reviewed this half.`),
      ],
    }, 0),
    insight('INS-014', b, {
      title: 'Price is rarely the stated reason but often the real one',
      implication: 'Prepare the value case for finance before the final round.',
      studyId: 'RST-012',
      confidence: 'Medium',
      capturedOn: shiftDays(TODAY, -40),
      stages: ['Decision'],
      evidence: [
        fact('EV-1', 'Win-loss', `Finance leads compared total cost against ${b.competitor}, not the list price.`),
        fact('EV-2', 'Win-loss', 'Discounts offered late were read as a sign the first price was not real.'),
      ],
    }, 2),
    insight('INS-005', b, {
      title: `${b.competitor} wins on a shorter implementation timeline`,
      implication: 'Publish a realistic timeline and show where it can be compressed.',
      studyId: 'RST-002',
      confidence: 'Medium',
      capturedOn: shiftDays(TODAY, -28),
      stages: ['Consideration'],
      evidence: [quote('EV-1', 'TRN-002', 'L2', 'implementation timeline was shorter by a full quarter')],
    }, 1),
    insight('INS-006', k, {
      title: 'A recommendation moves more people than a lower price',
      implication: `Give ${k.name} advocates something to pass on before the next offer.`,
      studyId: 'RST-003',
      confidence: 'High',
      capturedOn: shiftDays(TODAY, -8),
      stages: ['Consideration'],
      evidence: [
        fact('EV-1', 'Survey result', 'A recommendation was the most chosen reason among people who considered it.'),
        fact('EV-2', 'Survey result', 'Trust scores run higher among those who heard about it from someone they know.'),
      ],
    }, 0),
    insight('INS-007', k, {
      title: 'Trust is ahead of intent among people who have not considered it yet',
      implication: 'Spend on reasons to consider now, not on more reassurance.',
      studyId: 'RST-003',
      confidence: 'Medium',
      capturedOn: shiftDays(TODAY, -7),
      stages: ['Awareness', 'Consideration'],
      evidence: [fact('EV-1', 'Survey result', 'Trust scores hold among respondents who skipped the consideration questions.')],
    }, 1),
    insight('INS-008', k, {
      title: 'Awareness of the group is uneven across brands',
      implication: `Say plainly which brands belong to ${db.org.name} where the link helps.`,
      studyId: 'RST-004',
      confidence: 'Medium',
      capturedOn: shiftDays(TODAY, -5),
      stages: ['Awareness'],
      evidence: [fact('EV-1', 'Survey result', 'Awareness differs widely between the tracker persona quotas.')],
    }, 2),
    insight('INS-009', k, {
      title: 'People stall when getting started looks like a project',
      implication: `Show the first ten minutes with ${k.product}, not the full feature list.`,
      studyId: 'RST-005',
      confidence: 'Medium',
      capturedOn: shiftDays(TODAY, -4),
      stages: ['Decision', 'Onboarding'],
      evidence: [quote('EV-1', 'TRN-003', 'L1', 'getting started looked like a weekend job')],
    }, 0),
    insight('INS-010', k, {
      title: 'Reassurance has to be findable on a phone',
      implication: 'Move returns and guarantee terms into the mobile buying path.',
      studyId: 'RST-005',
      confidence: 'High',
      capturedOn: shiftDays(TODAY, -3),
      stages: ['Decision'],
      evidence: [
        quote('EV-1', 'TRN-003', 'L2', 'could not find the returns policy on a phone'),
        quote('EV-2', 'TRN-003', 'L3', 'A neighbour recommended it'),
      ],
    }, 1),
    insight('INS-011', b, {
      title: 'New users stall at the first configuration step',
      implication: 'Default the first configuration and let people change it later.',
      studyId: 'RST-006',
      confidence: 'High',
      capturedOn: shiftDays(TODAY, -529),
      stages: ['Onboarding'],
      evidence: [fact('EV-1', 'Usability finding', 'Most participants needed help at the first configuration step.')],
    }, 2),
    insight('INS-012', k, {
      title: `${k.name} is seen as dependable but not as exciting`,
      implication: 'Keep the reliability story and give people a reason to talk about it.',
      studyId: 'RST-007',
      confidence: 'Medium',
      capturedOn: shiftDays(TODAY, -647),
      stages: ['Awareness'],
      evidence: [fact('EV-1', 'Survey result', 'Dependable was the word people reached for first in unprompted description.')],
    }, 0),
    insight('INS-013', k, {
      title: 'Non-customers assume switching is harder than it is',
      implication: 'Answer the switching question on the first page people see.',
      studyId: 'RST-007',
      confidence: 'Low',
      capturedOn: shiftDays(TODAY, -570),
      stages: ['Awareness', 'Consideration'],
      evidence: [fact('EV-1', 'Survey result', 'Switching effort came up unprompted in most interviews.')],
    }, 1),
  ];
}

function buildReadouts(c: SeedContext, insights: Insight[]): Readout[] {
  const { db } = c;
  const pick = (...ids: string[]) => insights.filter((i) => ids.includes(i.id));
  return [
    {
      id: 'RDO-001',
      title: 'Why we win and lose: mid-year readout',
      status: 'Shared',
      items: readoutItemsFrom(pick('INS-001', 'INS-004', 'INS-006', 'INS-014')),
      shareRoles: ['CMO', 'Campaign Manager', 'Brand Manager', 'Content Manager', 'Executive', 'Platform Admin'],
      ownerStakeholderId: ownerOf(db, 'Brand Manager'),
      createdOn: shiftDays(TODAY, -2),
    },
    {
      id: 'RDO-002',
      title: `${c.consumer.name} path to purchase`,
      status: 'Draft',
      items: readoutItemsFrom(pick('INS-009', 'INS-010')),
      shareRoles: [],
      ownerStakeholderId: ownerOf(db, 'Campaign Manager'),
      createdOn: shiftDays(TODAY, -1),
      brandId: c.consumer.id,
    },
  ];
}

/**
 * RES-004, XC-B2B. The research base of a company that sells through retailers: shopper and
 * retail-partner studies in place of the buying committee, renewal, onboarding and account
 * studies, no closed deals (so no Arden Consortium), and insights in shopper terms. Ids stay,
 * so links from other modules keep resolving.
 */
function retailResearch(seed: ResearchSeed, c: SeedContext): ResearchSeed {
  const { db, business: b } = c;
  const dropped = new Set(['RST-006', 'RST-009', 'RST-010']);
  const rewrite: Record<string, Partial<ResearchStudy>> = {
    'RST-001': {
      name: `${b.product} shopper interviews`,
      researchQuestion: `What moves shoppers to pick ${b.product} over ${b.competitor} at the shelf?`,
      design: 'Consumer interview',
      sampleDefinition: 'Recent category buyers, at least two per retail banner',
    },
    'RST-002': {
      name: `${db.org.name} retailer listing outcomes`,
      researchQuestion: "Why did retailers list, hold or delist our products this season, in their category buyers' words?",
      method: 'interview',
      design: RETAILER_LISTING_DESIGN,
      sampleDefinition: 'Every listing review with a retail partner in the last two quarters, from the retailer portals',
    },
    'RST-012': {
      name: `${b.name} price perception interviews`,
      researchQuestion: 'What do shoppers really compare when they say the choice came down to price?',
      design: 'Consumer interview',
      sampleDefinition: 'Shoppers who switched brand or pack size in the last four quarters',
    },
  };
  const studies = seed.studies.filter((s) => !dropped.has(s.id)).map((s) => ({ ...s, ...rewrite[s.id] }));
  const turns = (...texts: string[]): TranscriptLine[] =>
    texts.map((text, index) => ({ id: `L${index + 1}`, speaker: index % 2 === 0 ? 'Interviewer' : 'Participant', text }));
  const shopper: Transcript = {
    ...seed.transcripts[0],
    title: `Shopper interview, ${b.product}`,
    participant: 'Category shopper',
    lines: turns(
      `Walk me through how ${b.product} ended up in your basket.`,
      `I was at the shelf next to ${b.competitor}, and the price per wash on the label made the big pack the obvious choice.`,
      'Who decides what goes on the list at home?',
      'I do the shop, but nobody at home wants to be the one who bought the one that does not work.',
      'What nearly made you pick something else?',
      'The multi-buy was hidden on the bottom shelf, so I almost missed it.',
      'What would have made the choice easier?',
      'A friend telling me it works. One word from someone I know is worth more than any leaflet.',
      `Anything ${b.name} should do differently next time?`,
      'Put the money-back promise on the pack. Knowing I can get my money back made it easier to try.',
    ),
  };
  const buyer: Transcript = {
    ...seed.transcripts[1],
    title: `Retailer category buyer interview, ${b.product}`,
    participant: 'Retailer category buyer',
    lines: turns(
      `You gave the extra facings to ${b.competitor} in the end. What tipped it?`,
      'Their promotion plan reached us a full quarter earlier and the terms were simpler to approve.',
      `How did ${b.product} come across?`,
      'Strong sales per store, but the promotion plan arrived after our range review and we lost confidence in supply.',
      `Would you review ${b.name} again?`,
      'Yes, if there is a named account lead from day one. We never knew who owned our range.',
    ),
  };
  const transcripts = [shopper, buyer, ...seed.transcripts.slice(2)];
  const codeNames: Record<string, Pick<ResearchCode, 'name' | 'theme'>> = {
    'COD-001': { name: 'Price per wash', theme: 'Value' },
    'COD-002': { name: 'Personal recommendation', theme: 'Trust and proof' },
    'COD-003': { name: 'Money-back promise', theme: 'Trust and proof' },
    'COD-004': { name: 'Shelf visibility', theme: 'Shopping friction' },
    'COD-005': { name: 'Fear of a bad buy', theme: 'Shopping friction' },
    'COD-006': { name: 'Promotion timing', theme: 'Retailer terms' },
    'COD-007': { name: 'Named account lead', theme: 'Service' },
    'COD-008': { name: 'Supply confidence', theme: 'Service' },
  };
  const codes = seed.codes.map((code) => ({ ...code, ...codeNames[code.id] }));
  const excerpts = [
    excerptOf('EXC-001', shopper, 'L2', 'the price per wash on the label made the big pack the obvious choice', ['COD-001']),
    excerptOf('EXC-002', shopper, 'L4', 'nobody at home wants to be the one who bought the one that does not work', ['COD-005', 'COD-001']),
    excerptOf('EXC-003', shopper, 'L6', 'The multi-buy was hidden on the bottom shelf', ['COD-004']),
    excerptOf('EXC-004', shopper, 'L8', 'One word from someone I know is worth more than any leaflet', ['COD-002']),
    excerptOf('EXC-005', shopper, 'L10', 'Put the money-back promise on the pack', ['COD-003']),
    excerptOf('EXC-006', buyer, 'L2', 'promotion plan reached us a full quarter earlier', ['COD-006']),
    excerptOf('EXC-007', buyer, 'L4', 'we lost confidence in supply', ['COD-008']),
    excerptOf('EXC-008', buyer, 'L6', 'a named account lead from day one', ['COD-007']),
    ...seed.excerpts.filter((e) => !['TRN-001', 'TRN-002'].includes(e.transcriptId)),
  ];
  const quote = (id: string, transcriptId: string, lineId: string, text: string): EvidenceItem => ({ id, kind: 'Excerpt', text, transcriptId, lineId });
  const insightText: Record<string, Pick<Insight, 'title' | 'implication' | 'stages' | 'evidence'>> = {
    'INS-001': {
      title: 'Shoppers switch to the big pack when the per-wash price is on shelf',
      implication: `Show the per-wash price on ${b.product} shelf labels, and keep the multi-buy at eye level.`,
      stages: ['Consideration', 'Decision'],
      evidence: [
        quote('EV-1', 'TRN-001', 'L2', 'the price per wash on the label made the big pack the obvious choice'),
        quote('EV-2', 'TRN-001', 'L4', 'nobody at home wants to be the one who bought the one that does not work'),
      ],
    },
    'INS-002': {
      title: 'A recommendation from someone they know outweighs any leaflet',
      implication: 'Give happy buyers something to pass on before the next promotion.',
      stages: ['Decision'],
      evidence: [quote('EV-1', 'TRN-001', 'L8', 'One word from someone I know is worth more than any leaflet')],
    },
    'INS-003': {
      title: 'A money-back promise on the pack makes the first try easier',
      implication: 'Put the money-back promise on the front of the pack.',
      stages: ['Decision'],
      evidence: [quote('EV-1', 'TRN-001', 'L10', 'Put the money-back promise on the pack')],
    },
    'INS-004': {
      title: 'Delistings trace to late promotion plans and no named account lead',
      implication: 'Send each retailer the promotion plan before its range review, and name an account lead.',
      stages: ['Decision'],
      evidence: [
        quote('EV-1', 'TRN-002', 'L4', 'we lost confidence in supply'),
        quote('EV-2', 'TRN-002', 'L6', 'a named account lead from day one'),
      ],
    },
    'INS-014': {
      title: 'Shoppers compare the price per wash, not the shelf price',
      implication: `Show the per-wash price against ${b.competitor} before the shopper does the sum.`,
      stages: ['Decision'],
      evidence: [
        { id: 'EV-1', kind: 'Survey result', text: `Shoppers compared the price per wash against ${b.competitor}, not the shelf price.` },
        { id: 'EV-2', kind: 'Survey result', text: 'Promotions that came too often were read as a sign the regular price was not real.' },
      ],
    },
    'INS-005': {
      title: `${b.competitor} wins shelf space with an earlier promotion plan`,
      implication: 'Agree the promotion calendar with each retailer a quarter ahead.',
      stages: ['Consideration'],
      evidence: [quote('EV-1', 'TRN-002', 'L2', 'promotion plan reached us a full quarter earlier')],
    },
  };
  const insights = seed.insights
    .filter((i) => !dropped.has(i.studyId))
    .map((i) => ({ ...i, ...insightText[i.id] }));
  const kept = new Set(insights.map((i) => i.id));
  const readouts = seed.readouts.map((r) => ({
    ...r,
    title: r.id === 'RDO-001' ? 'What moves shoppers and retailers: mid-year readout' : r.title,
    items: readoutItemsFrom(r.items.flatMap((item) => insights.filter((i) => i.id === item.insightId && kept.has(i.id)))),
  }));
  return { ...seed, studies, transcripts, codes, excerpts, deals: [], winLossRecords: [], insights, readouts };
}

const cache = new Map<DemoPackId, ResearchSeed>();

/** The M2.1 seed for a pack, defaulting to the active one. */
export function getResearchSeed(pack: DemoPackId = activeDemoPackId()): ResearchSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const context: SeedContext = {
    db,
    edb,
    goals: linkableGoals(edb.goals),
    business: pickBrand(db, edb, 'B2B', showsAccounts),
    consumer: pickBrand(db, edb, 'B2C', showsHouseholds),
  };
  const transcripts = buildTranscripts(context);
  const { deals, records } = buildDeals(context);
  const insights = buildInsights(context);
  const built: ResearchSeed = {
    studies: buildStudies(context),
    surveys: buildSurveys(context),
    transcripts,
    codes: seedCodes,
    excerpts: buildExcerpts(transcripts),
    deals,
    winLossRecords: records,
    insights,
    readouts: buildReadouts(context, insights),
  };
  const seed = researchesRetail(pack) ? retailResearch(built, context) : built;
  cache.set(pack, seed);
  return seed;
}

/** Every research foreign key against the pack it sits on. Empty means healthy. */
export function assertResearchLinks(seed: ResearchSeed, db: SeedDB, edb: EnterpriseDB): string[] {
  const problems: string[] = [];
  const has = <T extends { id: string }>(rows: T[], id: string) => rows.some((row) => row.id === id);
  for (const study of seed.studies) {
    if (study.goalId && !has(edb.goals, study.goalId)) problems.push(`${study.id} -> goal`);
    if (!has(db.stakeholders, study.ownerStakeholderId)) problems.push(`${study.id} -> owner`);
    if (study.brandId && !has(db.brands, study.brandId)) problems.push(`${study.id} -> brand`);
    for (const id of study.segmentIds) if (!has(db.segments, id)) problems.push(`${study.id} -> ${id}`);
  }
  for (const survey of seed.surveys) {
    if (!has(seed.studies, survey.studyId)) problems.push(`${survey.id} -> study`);
    for (const quota of survey.quotas) {
      if (!has(db.customerPersonas, quota.personaId)) problems.push(`${survey.id} -> persona`);
    }
  }
  for (const transcript of seed.transcripts) {
    if (!has(seed.studies, transcript.studyId)) problems.push(`${transcript.id} -> study`);
  }
  for (const code of seed.codes) if (!has(seed.studies, code.studyId)) problems.push(`${code.id} -> study`);
  for (const excerpt of seed.excerpts) {
    const line = seed.transcripts.find((t) => t.id === excerpt.transcriptId)?.lines.find((l) => l.id === excerpt.lineId);
    if (line?.text.slice(excerpt.start, excerpt.end) !== excerpt.text) problems.push(`${excerpt.id} -> line`);
    for (const id of excerpt.codeIds) if (!has(seed.codes, id)) problems.push(`${excerpt.id} -> ${id}`);
  }
  for (const deal of seed.deals) {
    if (!has(db.brands, deal.brandId)) problems.push(`${deal.id} -> brand`);
    if (!has(seed.studies, deal.studyId)) problems.push(`${deal.id} -> study`);
  }
  for (const record of seed.winLossRecords) {
    if (!has(seed.deals, record.dealId)) problems.push(`${record.id} -> deal`);
  }
  for (const insight of seed.insights) {
    if (!has(seed.studies, insight.studyId)) problems.push(`${insight.id} -> study`);
    for (const id of insight.segmentIds) if (!has(db.segments, id)) problems.push(`${insight.id} -> ${id}`);
    for (const id of insight.channelIds) if (!has(edb.channelProfiles, id)) problems.push(`${insight.id} -> ${id}`);
    for (const id of insight.usedInCampaignIds) if (!has(db.campaigns, id)) problems.push(`${insight.id} -> ${id}`);
  }
  for (const readout of seed.readouts) {
    for (const item of readout.items) {
      if (!has(seed.insights, item.insightId)) problems.push(`${readout.id} -> ${item.insightId}`);
    }
  }
  return problems;
}
