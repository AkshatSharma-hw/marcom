/**
 * X6 People and Capability: the capability map, the gap report, the hiring plan,
 * development plans and career paths. Every rule is a pure function here; the page
 * only calls them.
 *
 * People are the pack's stakeholders, less agency staff, plus a small seeded team
 * per brand. `Stakeholder` has no manager field, so the line-manager map is seeded
 * here too.
 *
 * Plan content sits in one nested `content` object on purpose: the audit trail
 * renders a nested value as `{…}`, so an edit logs that the plan changed and never
 * what it says. A flat `goals` string would put the goal text in front of everyone
 * who can read the audit trail.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { Notification, SeedDB } from '@/data/types';
import { reasonProblem } from '@/lib/decisionConfirm';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate, plural } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { notifyEach } from '@/lib/notify';
import type { AppRole } from '@/lib/rbac';
import { businessModelOf, getEnterpriseDB } from './index';
import { scopedBrandIds } from './privacy';
import { addDays, type DraftErrors } from './programs';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { BusinessModel } from './types';
import { brandLabel } from '@/data/enterprise/accessUsers';

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's people roles do not exist, so each maps to its nearest `AppRole`. */
export const TALENT_LEAD_ROLE: AppRole = 'Campaign Manager';
export const HR_PARTNER_ROLE: AppRole = 'Executive';
export const FUNCTIONAL_HEAD_ROLES: readonly AppRole[] = ['CMO', 'Brand Manager'];
export const RECRUITER_ROLE: AppRole = 'Corporate Comms Manager';
/** The talent lead edits everything in the module, so hiring included. */
export const HIRING_ROLES: readonly AppRole[] = [RECRUITER_ROLE, TALENT_LEAD_ROLE];

export const ROLE_NOTE =
  'The talent lead is the Campaign Manager, the HR business partner is the Executive, functional heads are the CMO and Brand Manager, and recruiters are the Corporate Comms Manager.';

export const PEOPLE_COLLECTIONS = {
  capability: 'people.capability',
  personSkills: 'people.personSkills',
  roles: 'people.roles',
  plans: 'people.plans',
} as const;

/** SC-16: a role counts only on the brands the person holds. */
export interface PeopleActor {
  role: AppRole;
  personId: string | null;
  brandIds: readonly string[];
}

/**
 * PEOPLE-003. Targets are set by the functional heads on the roster (the CMO and the Head
 * of Brand, as the seed shows). A brand's own Brand Manager is not on the roster (the
 * access overlay seats them), so it suggests a target instead of setting one.
 */
export const canSetNeeds = (actor: PeopleActor, brandId: string): boolean =>
  FUNCTIONAL_HEAD_ROLES.includes(actor.role) && actor.personId !== null && actor.brandIds.includes(brandId);

/** PEOPLE-003. A functional-head role off the roster (a one-brand Brand Manager) suggests a target. */
export const canSuggestTarget = (actor: PeopleActor, brandId: string): boolean =>
  FUNCTIONAL_HEAD_ROLES.includes(actor.role) && actor.personId === null && actor.brandIds.includes(brandId);

export const canEditLevels = (actor: PeopleActor, brandId: string): boolean =>
  actor.role === TALENT_LEAD_ROLE && actor.brandIds.includes(brandId);

export const canManageHiring = (actor: PeopleActor, brandId: string): boolean =>
  HIRING_ROLES.includes(actor.role) && actor.brandIds.includes(brandId);

/** A functional head raises a role for their own team, as its hiring manager. */
export const canRaiseRole = (actor: PeopleActor, brandId: string): boolean =>
  canManageHiring(actor, brandId) || (FUNCTIONAL_HEAD_ROLES.includes(actor.role) && actor.brandIds.includes(brandId));

/* ------------------------------------------------------------------ */
/* Catalogues                                                          */
/* ------------------------------------------------------------------ */

/** The spec's nine stages, the unit a stage need is set against. */
export const STAGES = [
  'Strategy to focus',
  'Customer understanding and targeting',
  'Market analysis, STP and behaviour',
  'Brand architecture',
  'Channel strategy',
  'Creative suite',
  'Execution and tracking',
  'Analysis and learning',
  'Optimization and learning',
] as const;
export type Stage = (typeof STAGES)[number];

export const DISCIPLINES = [
  { id: 'strategy', name: 'Strategy and planning', noun: 'strategist' },
  { id: 'brand', name: 'Brand and creative', noun: 'brand marketer' },
  { id: 'channels', name: 'Channels and execution', noun: 'channel marketer' },
  { id: 'data', name: 'Data and optimization', noun: 'marketing analyst' },
  { id: 'accounts', name: 'Account and solution marketing', noun: 'account marketer' },
  { id: 'consumer', name: 'Consumer and retail marketing', noun: 'consumer marketer' },
] as const;
export type DisciplineId = (typeof DISCIPLINES)[number]['id'];

export const disciplineName = (id: string): string => DISCIPLINES.find((d) => d.id === id)?.name ?? id;

export interface Skill {
  id: string;
  name: string;
  disciplineId: DisciplineId;
  stage: Stage;
  /** The business model this skill is stressed for. Null means every brand. */
  model: 'B2B' | 'B2C' | null;
}

export const SKILLS: readonly Skill[] = [
  { id: 'SKL-GOAL', name: 'Goal setting and planning', disciplineId: 'strategy', stage: STAGES[0], model: null },
  { id: 'SKL-MKT', name: 'Market analysis', disciplineId: 'strategy', stage: STAGES[2], model: null },
  { id: 'SKL-POS', name: 'Brand positioning', disciplineId: 'brand', stage: STAGES[3], model: null },
  { id: 'SKL-CRE', name: 'Creative direction', disciplineId: 'brand', stage: STAGES[5], model: null },
  { id: 'SKL-CHN', name: 'Channel planning', disciplineId: 'channels', stage: STAGES[4], model: null },
  { id: 'SKL-EXE', name: 'Campaign execution', disciplineId: 'channels', stage: STAGES[6], model: null },
  { id: 'SKL-ANA', name: 'Marketing analytics', disciplineId: 'data', stage: STAGES[7], model: null },
  { id: 'SKL-OPT', name: 'Testing and optimization', disciplineId: 'data', stage: STAGES[8], model: null },
  { id: 'SKL-ACC', name: 'Account management', disciplineId: 'accounts', stage: STAGES[1], model: 'B2B' },
  { id: 'SKL-SOL', name: 'Solution marketing', disciplineId: 'accounts', stage: STAGES[2], model: 'B2B' },
  { id: 'SKL-CON', name: 'Consumer insight', disciplineId: 'consumer', stage: STAGES[1], model: 'B2C' },
  { id: 'SKL-RET', name: 'Retail marketing', disciplineId: 'consumer', stage: STAGES[6], model: 'B2C' },
];

export const skillOf = (id: string): Skill | undefined => SKILLS.find((s) => s.id === id);
export const skillName = (id: string): string => skillOf(id)?.name ?? id;

/** B2B stresses account and solution skills, B2C consumer and retail ones, mixed both. */
export function skillsForModel(model: BusinessModel): Skill[] {
  return SKILLS.filter((s) => s.model === null || model === 'mixed' || s.model === model);
}

export const LEVELS = [1, 2, 3, 4, 5] as const;
const LEVEL_NAMES = ['Not held', 'Aware', 'Working', 'Skilled', 'Advanced', 'Expert'];
export const levelLabel = (level: number): string => `${level} ${LEVEL_NAMES[level] ?? ''}`.trim();

/* ------------------------------------------------------------------ */
/* FR-X6.05 Career paths                                               */
/* ------------------------------------------------------------------ */

export interface LadderLevel {
  level: number;
  title: string;
  requires: { skillId: string; level: number }[];
}

export interface RoleLadder {
  id: string;
  disciplineId: DisciplineId;
  name: string;
  levels: LadderLevel[];
}

const RUNGS = ['Associate', 'Specialist', 'Senior', 'Lead', 'Principal'];

/** One ladder per discipline. Each rung asks for the lead skill at that level and the second one below it. */
export const LADDERS: readonly RoleLadder[] = DISCIPLINES.map((discipline) => {
  const [lead, second] = SKILLS.filter((s) => s.disciplineId === discipline.id);
  return {
    id: `LAD-${discipline.id}`,
    disciplineId: discipline.id,
    name: discipline.name,
    levels: RUNGS.map((rung, index) => ({
      level: index + 1,
      title: `${rung} ${discipline.noun}`,
      requires: [
        { skillId: lead.id, level: index + 1 },
        ...(index > 0 ? [{ skillId: second.id, level: index }] : []),
      ],
    })),
  };
});

export const ladderOf = (disciplineId: string): RoleLadder | undefined =>
  LADDERS.find((l) => l.disciplineId === disciplineId);

/** A ladder shows only where one of the brands in view uses its skills. */
export function laddersForBrands(brandIds: readonly string[], modelOf: (brandId: string) => BusinessModel): RoleLadder[] {
  const used = new Set(brandIds.flatMap((id) => skillsForModel(modelOf(id)).map((s) => s.disciplineId)));
  return LADDERS.filter((l) => used.has(l.disciplineId));
}

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

export interface Person {
  id: string;
  name: string;
  title: string;
  email: string;
  /** Null for a seeded team member, who has no app identity. */
  appRole: AppRole | null;
  businessUnitId: string;
  regionId: string;
  brandIds: string[];
  disciplineId: DisciplineId;
  /** The person's rung on their discipline's ladder, 1 to 5. */
  level: number;
}

/** Person id to line manager id. The top of the tree has no entry. */
export type LineManagerMap = Readonly<Record<string, string>>;

/** One person's level in one skill on one brand. Zero means no longer held. */
export interface PersonSkill {
  id: string;
  personId: string;
  brandId: string;
  skillId: string;
  level: number;
}

/** The highest level a person holds in a skill on any brand. */
export function heldLevel(personId: string, skillId: string, skills: readonly PersonSkill[]): number {
  return Math.max(0, ...skills.filter((s) => s.personId === personId && s.skillId === skillId).map((s) => s.level));
}

export interface LevelRequirement {
  skillId: string;
  name: string;
  required: number;
  held: number;
  met: boolean;
}

export interface NextLevelView {
  ladder: RoleLadder | null;
  current: LadderLevel | null;
  /** Null at the top of the ladder. */
  next: LadderLevel | null;
  requirements: LevelRequirement[];
  ready: boolean;
}

/** FR-X6.05: what the next rung asks for, against what the person holds today. */
export function nextLevelView(person: Pick<Person, 'id' | 'disciplineId' | 'level'>, skills: readonly PersonSkill[]): NextLevelView {
  const ladder = ladderOf(person.disciplineId) ?? null;
  const next = ladder?.levels.find((l) => l.level === person.level + 1) ?? null;
  const requirements = (next?.requires ?? []).map((need) => {
    const held = heldLevel(person.id, need.skillId, skills);
    return { skillId: need.skillId, name: skillName(need.skillId), required: need.level, held, met: held >= need.level };
  });
  return {
    ladder,
    current: ladder?.levels.find((l) => l.level === person.level) ?? null,
    next,
    requirements,
    ready: requirements.length > 0 && requirements.every((r) => r.met),
  };
}

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

export interface PeopleScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** SC-04: the brands the person holds, narrowed by the scope switcher. */
export function peopleBrandIds(
  heldBrandIds: readonly string[],
  scope: PeopleScope,
  db: Pick<SeedDB, 'brands' | 'campaigns'>,
): string[] {
  return scopedBrandIds(scope, db).filter((id) => heldBrandIds.includes(id));
}

export function personInScope(
  person: Pick<Person, 'brandIds' | 'businessUnitId' | 'regionId'>,
  brandIds: readonly string[],
  scope: PeopleScope,
): boolean {
  return (
    person.brandIds.some((id) => brandIds.includes(id)) &&
    (!scope.businessUnitId || person.businessUnitId === scope.businessUnitId) &&
    (!scope.regionId || person.regionId === scope.regionId)
  );
}

export function roleInScope(
  role: Pick<OpenRole, 'brandId' | 'businessUnitId' | 'regionId'>,
  brandIds: readonly string[],
  scope: PeopleScope,
): boolean {
  return (
    brandIds.includes(role.brandId) &&
    (!scope.businessUnitId || role.businessUnitId === scope.businessUnitId) &&
    (!scope.regionId || role.regionId === scope.regionId)
  );
}

/* ------------------------------------------------------------------ */
/* FR-X6.01 Capability map                                             */
/* ------------------------------------------------------------------ */

/** A skill on a brand. The target comes from what the skill's stage needs. */
export interface CapabilityRow {
  id: string;
  brandId: string;
  skillId: string;
  /** Null until a functional head sets it, and then the skill counts for nothing. */
  targetLevel: number | null;
  stageNeed: string;
  targetSetById: string | null;
  targetSetOn: string | null;
}

export interface CapabilityView extends CapabilityRow {
  skill: Skill;
  /** The holders' mean, rounded down: a team counts only a level it has reached. Zero with no holder. */
  currentLevel: number;
  holders: number;
  gap: number;
  /** False with no target level. Such a skill stays out of every gap total. */
  counted: boolean;
  /** Holders below the target. */
  peopleBelow: string[];
}

/** FR-X6.01: no target level, no gap. A surplus never offsets another skill's gap. */
export function skillGap(targetLevel: number | null, currentLevel: number): number {
  return targetLevel === null ? 0 : Math.max(0, targetLevel - currentLevel);
}

export function capabilityView(row: CapabilityRow, skills: readonly PersonSkill[]): CapabilityView | null {
  const skill = skillOf(row.skillId);
  if (!skill) return null;
  const holders = skills.filter((s) => s.brandId === row.brandId && s.skillId === row.skillId && s.level > 0);
  const total = holders.reduce((sum, s) => sum + s.level, 0);
  const currentLevel = holders.length > 0 ? Math.floor(total / holders.length) : 0;
  const { targetLevel } = row;
  return {
    ...row,
    skill,
    currentLevel,
    holders: holders.length,
    gap: skillGap(targetLevel, currentLevel),
    counted: targetLevel !== null,
    peopleBelow: targetLevel === null ? [] : holders.filter((s) => s.level < targetLevel).map((s) => s.personId),
  };
}

/**
 * The map in scope. Levels read the people in the active region, and a brand with
 * no holder there drops out rather than showing every skill as a full gap.
 */
export function capabilityInScope(input: {
  rows: readonly CapabilityRow[];
  skills: readonly PersonSkill[];
  people: readonly Pick<Person, 'id' | 'regionId'>[];
  brandIds: readonly string[];
  regionId?: string;
}): CapabilityView[] {
  const { rows, skills, people, brandIds, regionId } = input;
  const local = new Set(people.filter((p) => !regionId || p.regionId === regionId).map((p) => p.id));
  const held = skills.filter((s) => s.level > 0 && local.has(s.personId));
  const present = new Set(held.map((s) => s.brandId));
  return rows
    .filter((r) => brandIds.includes(r.brandId) && (!regionId || present.has(r.brandId)))
    .flatMap((r) => capabilityView(r, held) ?? []);
}

export interface TargetDraft {
  /** Empty means no target level. */
  targetLevel: string;
  stageNeed: string;
}

export function validateTargetDraft(draft: TargetDraft): DraftErrors {
  const level = Number(draft.targetLevel);
  return {
    targetLevel: draft.targetLevel && !LEVELS.includes(level as (typeof LEVELS)[number]) ? 'Choose a level from 1 to 5.' : undefined,
    stageNeed: draft.targetLevel && !draft.stageNeed.trim() ? 'Say what the stage needs from this skill.' : undefined,
  };
}

export function targetPatch(draft: TargetDraft, actorId: string, today: string = TODAY): Partial<CapabilityRow> {
  const set = draft.targetLevel !== '';
  return {
    targetLevel: set ? Number(draft.targetLevel) : null,
    stageNeed: set ? draft.stageNeed.trim() : '',
    targetSetById: set ? actorId : null,
    targetSetOn: set ? today : null,
  };
}

/* ------------------------------------------------------------------ */
/* FR-X6.03 Hiring plan                                                */
/* ------------------------------------------------------------------ */

export const ROLE_STATUSES = ['Requisition', 'Approved', 'Sourcing', 'Interviewing', 'Offer', 'Start date set'] as const;
export type RoleStatus = (typeof ROLE_STATUSES)[number];

export interface OpenRole {
  id: string;
  title: string;
  brandId: string;
  disciplineId: DisciplineId;
  businessUnitId: string;
  regionId: string;
  /** The capability row this role closes. */
  gapId: string | null;
  hiringManagerId: string;
  status: RoleStatus;
  requisitionDate: string;
  startDate: string | null;
  justification: string;
  /** Only the hiring manager's own words count, so the author is kept. */
  justifiedById: string | null;
}

/** A role stops being open on the day its starter arrives. */
export function isOpenRole(role: Pick<OpenRole, 'status' | 'startDate'>, today: string = TODAY): boolean {
  return !(role.status === 'Start date set' && role.startDate !== null && role.startDate <= today);
}

/** The gap a role closes, if that gap is still open. A closed gap is no gap. */
export function liveGap(role: Pick<OpenRole, 'gapId'>, views: readonly CapabilityView[]): CapabilityView | null {
  return views.find((v) => v.id === role.gapId && v.gap > 0) ?? null;
}

/** FR-X6.03: a role with no live gap behind it needs its hiring manager's justification. */
export function needsJustification(
  role: Pick<OpenRole, 'gapId' | 'justification' | 'justifiedById' | 'hiringManagerId'>,
  views: readonly CapabilityView[],
): boolean {
  if (liveGap(role, views)) return false;
  return !role.justification.trim() || role.justifiedById !== role.hiringManagerId;
}

export const nextRoleStatus = (status: RoleStatus): RoleStatus | null =>
  ROLE_STATUSES[ROLE_STATUSES.indexOf(status) + 1] ?? null;

/** Why this person cannot move this role on, or null when they can. */
export function advanceBlocker(
  role: OpenRole,
  ctx: { actor: PeopleActor; views: readonly CapabilityView[]; managerName: string },
): string | null {
  const { actor, views, managerName } = ctx;
  const next = nextRoleStatus(role.status);
  if (!next) return 'This role already has a start date.';
  if (needsJustification(role, views)) return `No linked gap. ${managerName} needs to justify this role before it moves on.`;
  if (next === 'Approved') {
    return actor.role === HR_PARTNER_ROLE ? null : 'Only the HR business partner can approve a requisition.';
  }
  return canManageHiring(actor, role.brandId) ? null : 'Only a recruiter or the talent lead on this brand can move this role on.';
}

/** The last step records the date itself, so it needs one. */
export function startDateError(role: Pick<OpenRole, 'requisitionDate'>, startDate: string): string | undefined {
  if (!startDate) return 'Enter the start date.';
  return startDate < role.requisitionDate ? 'The start date cannot be before the requisition date.' : undefined;
}

export function advancePatch(role: OpenRole, startDate?: string): Partial<OpenRole> {
  const status = nextRoleStatus(role.status) ?? role.status;
  return status === 'Start date set' ? { status, startDate: startDate ?? null } : { status };
}

export interface RoleDraft {
  title: string;
  brandId: string;
  disciplineId: string;
  gapId: string;
  hiringManagerId: string;
  justification: string;
}

export const emptyRoleDraft = (brandId: string, hiringManagerId: string): RoleDraft => ({
  title: '', brandId, disciplineId: '', gapId: '', hiringManagerId, justification: '',
});

export const draftFromRole = (role: OpenRole): RoleDraft => ({
  title: role.title,
  brandId: role.brandId,
  disciplineId: role.disciplineId,
  gapId: role.gapId ?? '',
  hiringManagerId: role.hiringManagerId,
  justification: role.justification,
});

/** The gaps a role on this brand can link to. */
export function linkableGaps(views: readonly CapabilityView[], brandId: string): CapabilityView[] {
  return views.filter((v) => v.brandId === brandId && v.gap > 0);
}

/** Someone who can move a role on after HR approves it. A pack can leave a brand with nobody. */
export function hasHiringCover(people: readonly Pick<Person, 'appRole' | 'brandIds'>[], brandId: string): boolean {
  return people.some((p) => p.appRole && HIRING_ROLES.includes(p.appRole) && p.brandIds.includes(brandId));
}

/** A hiring manager is a functional head who holds the brand. */
export function hiringManagers(people: readonly Person[], brandId: string): Person[] {
  return people.filter((p) => p.appRole && FUNCTIONAL_HEAD_ROLES.includes(p.appRole) && p.brandIds.includes(brandId));
}

/** A signed-in person off the roster, read as a person of the module (a one-brand Brand Manager). */
export function personFromStakeholder(s: { id: string; name: string; role: AppRole; email: string; businessUnitId: string; regionId: string; brandIds: readonly string[] }): Person {
  const profile = s.role === 'Agency User' ? { disciplineId: 'brand' as DisciplineId, level: 3 } : ROLE_PROFILES[s.role];
  return {
    id: s.id, name: s.name, title: s.role, email: s.email, appRole: s.role,
    businessUnitId: s.businessUnitId, regionId: s.regionId, brandIds: [...s.brandIds], ...profile,
  };
}

/**
 * CAMP-002, the owner rule on "Raise a role". The hiring managers of a brand's role: its own
 * Brand Managers (the one-brand people the access overlay seats, off the roster) first, then
 * the functional heads on the roster (the Head of Brand, the CMO). The signed-in Brand Manager
 * is the default and can name itself for its own brand's role.
 */
export function hiringManagerOptions(
  people: readonly Person[],
  brandManagers: readonly Person[],
  brandId: string,
): Person[] {
  const own = brandManagers
    .filter((p) => p.appRole === 'Brand Manager' && p.brandIds.includes(brandId) && !people.some((x) => x.id === p.id))
    .sort((a, b) => a.brandIds.length - b.brandIds.length || a.name.localeCompare(b.name, DEFAULT_LOCALE));
  return [...own, ...hiringManagers(people, brandId)];
}

/* ------------------------------------------------------------------ */
/* Notices (PEOPLE-001, PEOPLE-003, PEOPLE-004)                        */
/* ------------------------------------------------------------------ */

/** The id prefix the bell routes to People & capability. */
export const PEOPLE_NOTICE_PREFIX = 'NTF-PPL-';

const peopleNotice = (key: string, to: string, subjectId: string, message: string, at: string): Notification => ({
  id: `${PEOPLE_NOTICE_PREFIX}${key}-${to}-${at}`,
  recipientStakeholderId: to,
  notifKind: 'approval-due',
  subjectEntity: 'Stakeholder',
  subjectId,
  message,
  read: false,
  at,
  createdAt: at,
  updatedAt: at,
});

/** PEOPLE-004. The business unit a brand sits in, by the rule the seed files the brand teams under. */
export function businessUnitOfBrand(brandId: string, db: Pick<SeedDB, 'brands' | 'campaigns' | 'businessUnits'>): string | undefined {
  return db.businessUnits.find((u) => scopedBrandIds({ businessUnitId: u.id }, db).includes(brandId))?.id;
}

/** The functional head who sets a brand's targets: its roster Brand Manager (the Head of Brand), else the CMO. */
export function targetHeadOf(people: readonly Person[], brandId: string): Person | undefined {
  return hiringManagers(people, brandId).find((p) => p.appRole === 'Brand Manager') ?? people.find((p) => p.appRole === 'CMO');
}

const levelText = (level: number | null): string => (level === null ? 'no target' : levelLabel(level));
const withStop = (text: string): string => `${text}${/[.!?]$/.test(text) ? '' : '.'}`;

/**
 * PEOPLE-003. "Brand Manager, Home Care suggests Market analysis, Sparkle Dish: target 3
 * Skilled → 4 Advanced. Reason: …" to the brand's functional head.
 */
export function suggestTargetNotice(input: {
  row: Pick<CapabilityRow, 'id' | 'brandId' | 'targetLevel'>;
  skillName: string;
  brandName: string;
  actorName: string;
  newLevel: number | null;
  reason: string;
  people: readonly Person[];
  at?: string;
}): Notification | null {
  const head = targetHeadOf(input.people, input.row.brandId);
  if (!head) return null;
  const at = input.at ?? DEMO_NOW_ISO;
  const message = `${input.actorName} suggests ${input.skillName}, ${input.brandName}: target ${levelText(input.row.targetLevel)} → ${levelText(input.newLevel)}. Reason: ${withStop(input.reason.trim())}`;
  return peopleNotice(`TGS-${input.row.id}`, head.id, head.id, message, at);
}

/**
 * PEOPLE-003. When one functional head changes a target another set, the other is told:
 * "<actor> changed the Market analysis target for Silk Hair on Oct 31, 2026: 3 Skilled → 4 Advanced."
 */
export function targetChangedNotices(input: {
  before: Pick<CapabilityRow, 'id' | 'targetLevel' | 'targetSetById'>;
  actorId: string;
  skillName: string;
  brandName: string;
  newLevel: number | null;
  people: readonly Person[];
  at?: string;
}): Notification[] {
  const setter = input.before.targetSetById;
  if (!setter || setter === input.actorId || input.before.targetLevel === input.newLevel) return [];
  const at = input.at ?? DEMO_NOW_ISO;
  const actor = input.people.find((p) => p.id === input.actorId)?.name ?? 'Someone';
  const message = `${actor} changed the ${input.skillName} target for ${input.brandName} on ${fmtDate(at)}: ${levelText(input.before.targetLevel)} → ${levelText(input.newLevel)}.`;
  return [peopleNotice(`TGC-${input.before.id}`, setter, setter, message, at)];
}

/** PEOPLE-001. Who approves a plan sent to HR: the HR partner (the Chief Executive here). */
export const planApproverOf = (people: readonly Person[]): Person | undefined => people.find((p) => p.appRole === HR_PARTNER_ROLE);

/**
 * PEOPLE-001. "Send to HR" tells the approver ("Development plan for <person> from <sender>
 * is waiting on your approval.") and the person, when they sign in ("Your development plan
 * was sent to HR for approval on Oct 31, 2026.").
 */
export function planSentNotices(input: {
  plan: Pick<DevelopmentPlan, 'id' | 'personId'>;
  senderId: string | null;
  people: readonly Person[];
  at?: string;
}): Notification[] {
  const at = input.at ?? DEMO_NOW_ISO;
  const nameOf = (id: string | null) => input.people.find((p) => p.id === id)?.name ?? 'Someone';
  const approver = planApproverOf(input.people);
  const subject = input.people.find((p) => p.id === input.plan.personId);
  const out: Notification[] = [];
  if (approver && approver.id !== input.senderId) {
    out.push(peopleNotice(`PLS-${input.plan.id}`, approver.id, input.plan.personId,
      `Development plan for ${nameOf(input.plan.personId)} from ${nameOf(input.senderId)} is waiting on your approval.`, at));
  }
  /* A seeded team member has no app identity, so has no bell to tell. */
  if (subject?.appRole && subject.id !== input.senderId) {
    out.push(peopleNotice(`PLS-${input.plan.id}`, subject.id, subject.id, `Your development plan was sent to HR for approval on ${fmtDate(at)}.`, at));
  }
  return out;
}

/**
 * U-73. HR approving a plan closes the loop PEOPLE-001 opened: the line manager who sent
 * it ("Development plan for <person> was approved by <HR> on Oct 31, 2026.") and the
 * person, when they sign in ("Your development plan was approved by <HR> on …"). Never
 * the approver.
 */
export function planApprovedNotices(input: {
  plan: Pick<DevelopmentPlan, 'id' | 'personId'>;
  approverId: string | null;
  lineManagers: LineManagerMap;
  people: readonly Person[];
  at?: string;
}): Notification[] {
  const at = input.at ?? DEMO_NOW_ISO;
  const nameOf = (id: string | null) => input.people.find((p) => p.id === id)?.name ?? 'HR';
  const by = `${nameOf(input.approverId)} on ${fmtDate(at)}`;
  const out: Notification[] = [];
  const managerId = input.lineManagers[input.plan.personId];
  if (managerId && managerId !== input.approverId) {
    out.push(peopleNotice(`PLA-${input.plan.id}`, managerId, input.plan.personId,
      `Development plan for ${nameOf(input.plan.personId)} was approved by ${by}.`, at));
  }
  const subject = input.people.find((p) => p.id === input.plan.personId);
  if (subject?.appRole && subject.id !== input.approverId) {
    out.push(peopleNotice(`PLA-${input.plan.id}`, subject.id, subject.id, `Your development plan was approved by ${by}.`, at));
  }
  return out;
}

/** Gap noted 7 Dec (U-73). A hiring role moved on, or handed to another hiring manager, opens the hiring plan. */
export const HIRING_MOVE_PREFIX = 'NTF-HIR-';

/**
 * Gap noted 7 Dec (U-73). Moving a hiring role tells the people it moves: the hiring manager
 * (both of them when the role changes hands, the one moved in and the one moved out), each
 * one's line manager, and HR (the Chief Executive), who approves requisitions. Never the
 * person who moved it, and never a seeded team member with no bell. For example
 * "Corporate Communications Lead, Meridian moved the role 'Sparkle Dish shopper insights
 * manager' (Sparkle Dish) from Sourcing to Interviewing on Oct 31, 2026."
 */
export function hiringMoveNotices(input: {
  before: Pick<OpenRole, 'id' | 'title' | 'status' | 'hiringManagerId'>;
  after: Pick<OpenRole, 'status' | 'startDate' | 'hiringManagerId' | 'title'>;
  actorId: string | null;
  actorName: string;
  brandName: string;
  people: readonly Person[];
  lineManagers: LineManagerMap;
  nameOf: (id: string) => string;
  at?: string;
}): Notification[] {
  const { before, after, people, lineManagers } = input;
  const at = input.at ?? DEMO_NOW_ISO;
  const handedOver = before.hiringManagerId !== after.hiringManagerId;
  const movedOn = before.status !== after.status;
  if (!handedOver && !movedOn) return [];
  const role = `the role '${after.title}' (${input.brandName})`;
  const parts: string[] = [];
  if (movedOn) {
    const starts = after.status === 'Start date set' && after.startDate ? `, starting ${fmtDate(after.startDate)}` : '';
    parts.push(`${input.actorName} moved ${role} from ${before.status} to ${after.status}${starts} on ${fmtDate(at)}.`);
  }
  if (handedOver) {
    const from = before.hiringManagerId ? ` in place of ${input.nameOf(before.hiringManagerId)}` : '';
    parts.push(`${input.actorName} made ${input.nameOf(after.hiringManagerId)} the hiring manager of ${role}${from} on ${fmtDate(at)}.`);
  }
  const moved = [after.hiringManagerId, handedOver ? before.hiringManagerId : null].filter((id): id is string => !!id);
  /* A roster member with no app identity has no bell; someone off the roster (a brand's own Brand Manager) does. */
  const hasBell = (id: string): boolean => people.find((p) => p.id === id)?.appRole !== null;
  const recipients = [...moved, ...moved.map((id) => lineManagers[id]), planApproverOf(people)?.id].filter(
    (id): id is string => !!id && hasBell(id),
  );
  const key = movedOn ? after.status.replace(/\s+/g, '') : `HM-${after.hiringManagerId}`;
  return notifyEach(recipients, input.actorId, (to) => `${HIRING_MOVE_PREFIX}${before.id}-${key}-${to}`, {
    subjectEntity: 'Stakeholder',
    subjectId: before.id,
    message: parts.join(' '),
    kind: 'assignment',
    at,
  });
}

/**
 * PEOPLE-004. "Brand Manager, Home Care raised the role 'Sparkle Dish shopper insights
 * manager' for Sparkle Dish on Oct 31, 2026; it needs your justification." to the hiring manager.
 */
export function roleRaisedNotice(input: {
  roleId: string;
  title: string;
  brandName: string;
  hiringManagerId: string;
  actorId: string | null;
  actorName: string;
  justified: boolean;
  at?: string;
}): Notification | null {
  if (!input.hiringManagerId || input.hiringManagerId === input.actorId) return null;
  const at = input.at ?? DEMO_NOW_ISO;
  const ask = input.justified ? 'it waits on your review.' : 'it needs your justification.';
  return peopleNotice(`ROL-${input.roleId}`, input.hiringManagerId, input.hiringManagerId,
    `${input.actorName} raised the role '${input.title}' for ${input.brandName} on ${fmtDate(at)}; ${ask}`, at);
}

interface RoleDraftContext {
  views: readonly CapabilityView[];
  people: readonly Person[];
  actorId: string | null;
  previous?: OpenRole;
}

/** The draft's justification stands if the hiring manager is writing it, or wrote these words before. */
function justifiedBy(draft: RoleDraft, ctx: RoleDraftContext): string | null {
  const text = draft.justification.trim();
  if (!text) return null;
  if (ctx.actorId === draft.hiringManagerId) return ctx.actorId;
  const { previous } = ctx;
  return previous?.justifiedById === draft.hiringManagerId && previous.justification === text ? draft.hiringManagerId : null;
}

export function validateRoleDraft(draft: RoleDraft, ctx: RoleDraftContext): DraftErrors {
  const linked = liveGap({ gapId: draft.gapId || null }, ctx.views);
  const manager = ctx.people.find((p) => p.id === draft.hiringManagerId);
  const blank = !draft.justification.trim();
  return {
    title: draft.title.trim() ? undefined : 'Enter a role title.',
    brandId: draft.brandId ? undefined : 'Choose a brand.',
    hiringManagerId: manager ? undefined : 'Choose the hiring manager.',
    disciplineId: linked || draft.disciplineId ? undefined : 'Choose a discipline.',
    gapId: draft.gapId && !linked ? 'That gap has closed. Link another or justify the role.' : undefined,
    justification:
      /* PEOPLE-004: a Brand Manager off the roster can never be the hiring manager, so its new
         role saves without the words and waits on the hiring manager's justification. */
      linked || (draft.gapId && blank) || justifiedBy(draft, ctx) || (ctx.actorId === null && !ctx.previous && blank)
        ? undefined
        : blank
          ? "A role with no linked gap needs the hiring manager's justification."
          : `Only ${manager?.name ?? 'the hiring manager'} can justify this role.`,
  };
}

export function roleFromDraft(draft: RoleDraft, ctx: RoleDraftContext, today: string = TODAY): Omit<OpenRole, 'id'> {
  const linked = liveGap({ gapId: draft.gapId || null }, ctx.views);
  const manager = ctx.people.find((p) => p.id === draft.hiringManagerId);
  const { previous } = ctx;
  return {
    title: draft.title.trim(),
    brandId: draft.brandId,
    disciplineId: (linked?.skill.disciplineId ?? draft.disciplineId) as DisciplineId,
    businessUnitId: previous?.businessUnitId ?? manager?.businessUnitId ?? '',
    regionId: previous?.regionId ?? manager?.regionId ?? '',
    gapId: linked?.id ?? null,
    hiringManagerId: draft.hiringManagerId,
    status: previous?.status ?? 'Requisition',
    requisitionDate: previous?.requisitionDate ?? today,
    startDate: previous?.startDate ?? null,
    justification: draft.justification.trim(),
    justifiedById: justifiedBy(draft, ctx),
  };
}

/* ------------------------------------------------------------------ */
/* FR-X6.02 Gap report                                                 */
/* ------------------------------------------------------------------ */

export interface GapLine {
  id: string;
  name: string;
  gap: number;
  /** Distinct people below target on this line's gaps. */
  people: number;
  /** Open roles linked to this line's gaps. */
  openRoles: number;
}

export interface GapReport {
  byDiscipline: GapLine[];
  byStage: GapLine[];
  /** Discipline by stage. Every cell that holds a gap, keyed `discipline|stage`. */
  cells: Record<string, number>;
  /** Always `gapTotal(byDiscipline)`. Every surface reads this one number. */
  total: number;
  /** Distinct, so it can be lower than the sum of the lines. */
  people: number;
  linkedRoles: number;
  unlinkedRoles: number;
  notCounted: number;
}

/** FR-X6.02: the one place a gap total is made. */
export function gapTotal(lines: readonly Pick<GapLine, 'gap'>[]): number {
  return lines.reduce((sum, line) => sum + line.gap, 0);
}

export const cellKey = (disciplineId: string, stage: string): string => `${disciplineId}|${stage}`;

function gapLine(id: string, name: string, views: readonly CapabilityView[], roles: readonly OpenRole[]): GapLine {
  const open = views.filter((v) => v.gap > 0);
  const ids = new Set(open.map((v) => v.id));
  return {
    id,
    name,
    gap: open.reduce((sum, v) => sum + v.gap, 0),
    people: new Set(open.flatMap((v) => v.peopleBelow)).size,
    openRoles: roles.filter((r) => r.gapId !== null && ids.has(r.gapId)).length,
  };
}

/**
 * `views` is what is in scope. `allViews` is the brand-level map a role's link is
 * judged against, so a region filter cannot make a linked role look unlinked.
 */
export function gapReport(
  views: readonly CapabilityView[],
  roles: readonly OpenRole[],
  options: { allViews?: readonly CapabilityView[]; today?: string } = {},
): GapReport {
  const { allViews = views, today = TODAY } = options;
  const open = roles.filter((r) => isOpenRole(r, today));
  const linked = open.filter((r) => liveGap(r, views));
  const byDiscipline = DISCIPLINES.filter((d) => views.some((v) => v.skill.disciplineId === d.id)).map((d) =>
    gapLine(d.id, d.name, views.filter((v) => v.skill.disciplineId === d.id), linked),
  );
  const byStage = STAGES.filter((s) => views.some((v) => v.skill.stage === s)).map((s) =>
    gapLine(s, s, views.filter((v) => v.skill.stage === s), linked),
  );
  const cells: Record<string, number> = {};
  for (const view of views) {
    if (view.gap === 0) continue;
    const key = cellKey(view.skill.disciplineId, view.skill.stage);
    cells[key] = (cells[key] ?? 0) + view.gap;
  }
  return {
    byDiscipline,
    byStage,
    cells,
    total: gapTotal(byDiscipline),
    people: new Set(views.filter((v) => v.gap > 0).flatMap((v) => v.peopleBelow)).size,
    linkedRoles: linked.length,
    unlinkedRoles: open.filter((r) => !liveGap(r, allViews)).length,
    notCounted: views.filter((v) => !v.counted).length,
  };
}

/* ------------------------------------------------------------------ */
/* FR-X6.04 Development plans                                          */
/* ------------------------------------------------------------------ */

export type PlanStatus = 'Draft' | 'In approval' | 'Approved';

/** Nested so the audit trail logs `{…}` and never the words. See the file header. */
export interface PlanContent {
  goals: string[];
  skillsToBuild: string[];
  reviewDate: string;
}

export interface DevelopmentPlan {
  id: string;
  personId: string;
  status: PlanStatus;
  approvedById: string | null;
  approvedOn: string | null;
  /** A record of who was sent it. It grants nothing: `canViewPlan` never reads it. */
  sharedWithIds: string[];
  content: PlanContent;
  /**
   * PEOPLE-002. Why the last edit took the plan back out of HR approval. Nested, like
   * `content`, so the audit trail logs that it changed and never the words.
   */
  lastReturn?: { reason: string; byId: string | null; at: string };
  /** PEOPLE-001. Who the plan waits on once sent to HR. */
  approverId?: string;
}

type PlanViewer = Pick<PeopleActor, 'role' | 'personId'>;

/** FR-X6.04: HR and the person's line manager, and nobody else. */
export function canViewPlan(
  viewer: PlanViewer,
  plan: Pick<DevelopmentPlan, 'personId'>,
  lineManagers: LineManagerMap,
): boolean {
  if (viewer.role === HR_PARTNER_ROLE) return true;
  return viewer.personId !== null && lineManagers[plan.personId] === viewer.personId;
}

/** The only way a surface gets at a plan, so a locked plan never reaches the DOM. */
export function readPlan(
  plan: DevelopmentPlan | undefined,
  viewer: PlanViewer,
  lineManagers: LineManagerMap,
): DevelopmentPlan | null {
  return plan && canViewPlan(viewer, plan, lineManagers) ? plan : null;
}

export function readablePlans(
  plans: readonly DevelopmentPlan[],
  viewer: PlanViewer,
  lineManagers: LineManagerMap,
): DevelopmentPlan[] {
  return plans.filter((p) => canViewPlan(viewer, p, lineManagers));
}

export const SHARE_REFUSED = 'A development plan can only be shared with HR and the line manager.';

/** Why this plan cannot go to this person, or null when it can. */
export function shareBlocker(
  plan: Pick<DevelopmentPlan, 'personId'>,
  recipient: Pick<Person, 'id' | 'appRole'> | undefined,
  lineManagers: LineManagerMap,
): string | null {
  if (!recipient) return 'Choose who to share it with.';
  const allowed = recipient.appRole === HR_PARTNER_ROLE || lineManagers[plan.personId] === recipient.id;
  return allowed ? null : SHARE_REFUSED;
}

export const canEditPlan = (
  viewer: PlanViewer,
  plan: Pick<DevelopmentPlan, 'personId'>,
  lineManagers: LineManagerMap,
): boolean => viewer.personId !== null && lineManagers[plan.personId] === viewer.personId;

export const canApprovePlan = (viewer: PlanViewer, plan: Pick<DevelopmentPlan, 'status'>): boolean =>
  viewer.role === HR_PARTNER_ROLE && plan.status === 'In approval';

/** PEOPLE-002. The line manager and the HR partner may pass a plan on; nobody else holds it to share. */
export const canSharePlan = (
  viewer: PlanViewer,
  plan: Pick<DevelopmentPlan, 'personId'>,
  lineManagers: LineManagerMap,
): boolean => viewer.role === HR_PARTNER_ROLE || canEditPlan(viewer, plan, lineManagers);

export const PLAN_EDIT_REFUSED = "Only the person's line manager can change this plan.";
export const PLAN_SHARE_REFUSED = "Only the person's line manager and HR can share this plan.";

/** Why this viewer cannot share this plan with this recipient, or null when they can. */
export function sharePlanBlock(
  viewer: PlanViewer,
  plan: Pick<DevelopmentPlan, 'personId'>,
  recipient: Pick<Person, 'id' | 'appRole'> | undefined,
  lineManagers: LineManagerMap,
): string | null {
  return canSharePlan(viewer, plan, lineManagers) ? shareBlocker(plan, recipient, lineManagers) : PLAN_SHARE_REFUSED;
}

/** PEOPLE-002. Only the line manager sends a draft to HR. */
export function submitPlanBlock(
  viewer: PlanViewer,
  plan: Pick<DevelopmentPlan, 'personId' | 'status'>,
  lineManagers: LineManagerMap,
): string | null {
  if (!canEditPlan(viewer, plan, lineManagers)) return PLAN_EDIT_REFUSED;
  return plan.status === 'Draft' ? null : 'Only a draft plan goes to HR.';
}

/** A save that takes an "Approved" or "In approval" plan back to draft needs a reason. */
export const editReturnsToDraft = (plan: Pick<DevelopmentPlan, 'status'>): boolean => plan.status !== 'Draft';

export const planReturnedNoticeId = (planId: string, recipientId: string, at: string): string =>
  `NTF-PLAN-${planId}-${recipientId}-${at}`;

export type SavePlanResult =
  | { ok: true; patch: Partial<DevelopmentPlan>; notifications: Notification[] }
  | { ok: false; reason: string };

/**
 * PEOPLE-002. The line manager's save. Pulling a plan out of HR approval says why, and the
 * line manager and HR are told; the person saving is not told their own act.
 */
export function savePlan(input: {
  plan: DevelopmentPlan;
  draft: PlanDraft;
  viewer: PlanViewer;
  lineManagers: LineManagerMap;
  people: readonly Pick<Person, 'id' | 'name' | 'appRole'>[];
  reason?: string;
  today?: string;
  at?: string;
}): SavePlanResult {
  const { plan, draft, viewer, lineManagers, people, today = TODAY, at = DEMO_NOW_ISO } = input;
  if (!canEditPlan(viewer, plan, lineManagers)) return { ok: false, reason: PLAN_EDIT_REFUSED };
  const errors = validatePlanDraft(draft, today);
  const first = Object.values(errors).find(Boolean);
  if (first) return { ok: false, reason: first };
  const patch = planPatch(draft);
  if (!editReturnsToDraft(plan)) return { ok: true, patch, notifications: [] };
  const reason = (input.reason ?? '').trim();
  const problem = reasonProblem(reason, true);
  if (problem) return { ok: false, reason: problem };
  const nameOf = (id: string | null | undefined) => people.find((p) => p.id === id)?.name ?? 'Someone';
  const message = `${nameOf(viewer.personId)} edited ${nameOf(plan.personId)}'s development plan on ${fmtDate(at)}; it is back in draft and needs HR approval again: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}`;
  const recipients = [
    lineManagers[plan.personId],
    ...people.filter((p) => p.appRole === HR_PARTNER_ROLE).map((p) => p.id),
  ].filter((id): id is string => !!id && id !== viewer.personId);
  const notifications = [...new Set(recipients)].map((recipientId): Notification => ({
    id: planReturnedNoticeId(plan.id, recipientId, at),
    recipientStakeholderId: recipientId,
    notifKind: 'approval-due',
    subjectEntity: 'Stakeholder',
    subjectId: plan.personId,
    message,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  }));
  return { ok: true, patch: { ...patch, lastReturn: { reason, byId: viewer.personId, at } }, notifications };
}

export interface PlanDraft {
  /** One goal per line. */
  goals: string;
  skillsToBuild: string[];
  reviewDate: string;
}

export const draftFromPlan = (plan: DevelopmentPlan): PlanDraft => ({
  goals: plan.content.goals.join('\n'),
  skillsToBuild: plan.content.skillsToBuild,
  reviewDate: plan.content.reviewDate,
});

const goalLines = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);

export function validatePlanDraft(draft: PlanDraft, today: string = TODAY): DraftErrors {
  return {
    goals: goalLines(draft.goals).length > 0 ? undefined : 'Add at least one goal.',
    skillsToBuild: draft.skillsToBuild.length > 0 ? undefined : 'Choose at least one skill to build.',
    reviewDate: !draft.reviewDate
      ? 'Set a review date.'
      : draft.reviewDate < today
        ? 'The review date cannot be in the past.'
        : undefined,
  };
}

/** Any edit sends the plan back to draft, because HR approved the old words. */
export function planPatch(draft: PlanDraft): Partial<DevelopmentPlan> {
  return {
    status: 'Draft',
    approvedById: null,
    approvedOn: null,
    content: { goals: goalLines(draft.goals), skillsToBuild: draft.skillsToBuild, reviewDate: draft.reviewDate },
  };
}

export type ReviewState = 'Overdue' | 'Due soon' | 'Scheduled';
export const REVIEW_SOON_DAYS = 30;

export function reviewState(reviewDate: string, today: string = TODAY): ReviewState {
  if (reviewDate < today) return 'Overdue';
  return reviewDate <= addDays(today, REVIEW_SOON_DAYS) ? 'Due soon' : 'Scheduled';
}

/* ------------------------------------------------------------------ */
/* KPI tiles                                                           */
/* ------------------------------------------------------------------ */

export function peopleTiles(input: {
  report: GapReport;
  roles: readonly OpenRole[];
  /** The brand-level map, the same one the roles are judged against. */
  allViews: readonly CapabilityView[];
  today?: string;
}): GovernedTileView[] {
  const { report, roles, allViews, today = TODAY } = input;
  const open = roles.filter((r) => isOpenRole(r, today));
  const unjustified = open.filter((r) => needsJustification(r, allViews)).length;
  const base = {
    trend: null,
    confidence: 'Judgement',
    periodLabel: `As of ${fmtDate(today)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    stale: false,
  } as const;
  return [
    {
      ...base,
      name: 'Capability gap',
      definition: 'Levels below target, summed across skills and brands. It equals the sum of the discipline gaps, and a skill with no target level does not count.',
      formula: 'sum of discipline gaps',
      unitLabel: `levels, ${plural(report.people, 'person', 'people')} below target`,
      valueText: String(report.total),
      status: 'No target',
      sourceLabel: 'Seeded skill levels',
    },
    {
      ...base,
      name: 'Skills with no target',
      definition: 'Skills a functional head has not yet set a target level for. They stay out of the gap total until they have one.',
      unitLabel: 'skills on brands',
      valueText: String(report.notCounted),
      status: report.notCounted > 0 ? 'At risk' : 'On track',
      sourceLabel: 'Seeded stage needs',
    },
    {
      ...base,
      name: 'Open roles',
      definition: 'Roles from requisition until the starter arrives.',
      unitLabel: `roles, ${report.unlinkedRoles} with no linked gap`,
      valueText: String(open.length),
      status: 'No target',
      sourceLabel: 'Seeded hiring plan',
    },
    {
      ...base,
      name: 'Roles needing justification',
      definition: "Open roles with no linked gap and no justification from the hiring manager. They cannot move on until they have one.",
      unitLabel: 'roles',
      valueText: String(unjustified),
      status: unjustified > 0 ? 'At risk' : 'On track',
      sourceLabel: 'Seeded hiring plan',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

/* Invented for this demo, and kept apart per pack. */
const TEAM_NAMES: Record<DemoPackId, readonly string[]> = {
  default: ['Nora Lindqvist', 'Callum Adeyemi', 'Tess Moreau', 'Ravi Castellano', 'Hana Novakova', 'Emil Ferraro', 'Zoe Takeda', 'Marek Osei', 'Lucia Brandt', 'Owen Sandoval', 'Priti Holm', 'Jarek Mbeki'],
  renewable: ['Astrid Mwangi', 'Bruno Salas', 'Cleo Hartmann', 'Dev Iyer', 'Esme Nordin', 'Felix Tanaka', 'Gita Larsen', 'Hugo Amadi', 'Ines Kowalik', 'Jude Petrov', 'Kira Solberg', 'Leon Achebe'],
  cloud: ['Mina Vasquez', 'Nikhil Aalto', 'Olive Sato', 'Pavel Mensah', 'Quinn Harlow', 'Rosa Lindgren', 'Stefan Okoye', 'Tara Wexler', 'Umar Fontaine', 'Vera Kaplan', 'Wes Nakagawa', 'Xenia Doyle'],
  lifesciences: ['Anya Reinholt', 'Bashir Cole', 'Carmen Ito', 'Dmitri Vale', 'Elif Sorensen', 'Farah Lund', 'Gareth Obi', 'Helga Marin', 'Ivo Tran', 'Jana Quist', 'Kofi Elston', 'Lina Barros'],
  /* Meridian Consumer Group names no employees, so the team carries role-based names: three per brand, in brand order. */
  cpg: [
    'Sparkle Dish Trade Account Lead', 'Sparkle Dish Consumer Marketer', 'Sparkle Dish Data Analyst',
    'Glow Pure Consumer Marketer', 'Glow Pure Channel Marketer', 'Glow Pure Data Analyst',
    'Hearth Tea Consumer Marketer', 'Hearth Tea Channel Marketer', 'Hearth Tea Data Analyst',
    'Brightwash Consumer Marketer', 'Brightwash Channel Marketer', 'Brightwash Data Analyst',
    'Silk Hair Consumer Marketer', 'Silk Hair Channel Marketer', 'Silk Hair Data Analyst',
  ],
  /* Harbourline names no individual, so the brand teams carry role-based names, three per brand in brand order. */
  hospitality: [
    'Lumen guest marketing specialist', 'Lumen channel marketing specialist', 'Lumen guest data analyst',
    'Tidewater guest marketing specialist', 'Tidewater channel marketing specialist', 'Tidewater guest data analyst',
    'Aster corporate accounts marketer', 'Aster resident marketing specialist', 'Aster guest data analyst',
    'Meridian account marketing specialist', 'Meridian channel marketing specialist', 'Meridian event data analyst',
  ],
  /* Halvern names people by role only (data set, Identity), so the team is named by brand and role. */
  itservices: ['Halvern Managed Account Marketer', 'Halvern Managed Channel Marketer', 'Halvern Managed Marketing Analyst', 'Halvern Cloud Account Marketer', 'Halvern Cloud Channel Marketer', 'Halvern Cloud Marketing Analyst', 'Halvern Secure Account Marketer', 'Halvern Secure Channel Marketer', 'Halvern Secure Marketing Analyst', 'Tidemark Account Marketer', 'Tidemark Consumer Marketer', 'Tidemark Marketing Analyst'],
};

const ROLE_PROFILES: Record<Exclude<AppRole, 'Agency User'>, { disciplineId: DisciplineId; level: number }> = {
  CMO: { disciplineId: 'strategy', level: 5 },
  Executive: { disciplineId: 'strategy', level: 5 },
  'Legal/Compliance Reviewer': { disciplineId: 'strategy', level: 4 },
  'Corporate Comms Manager': { disciplineId: 'brand', level: 4 },
  'Brand Manager': { disciplineId: 'brand', level: 4 },
  'Content Manager': { disciplineId: 'brand', level: 3 },
  'PR Manager': { disciplineId: 'brand', level: 3 },
  'Campaign Manager': { disciplineId: 'channels', level: 4 },
  'Internal Comms Manager': { disciplineId: 'channels', level: 3 },
  'Platform Admin': { disciplineId: 'data', level: 4 },
  'Sales Executive': { disciplineId: 'channels', level: 3 },
  'Account Executive': { disciplineId: 'channels', level: 3 },
  'Regional Marketing Lead': { disciplineId: 'channels', level: 4 },
  'Trade Marketer': { disciplineId: 'channels', level: 3 },
  'Field and Store Team': { disciplineId: 'channels', level: 2 },
  'Finance Analyst': { disciplineId: 'data', level: 3 },
  'Customer Success Manager': { disciplineId: 'channels', level: 3 },
  /* The organizational structure. Level follows the reporting line: a VP, a lead, a specialist. */
  'VP of Retail': { disciplineId: 'channels', level: 5 },
  'VP of Brand': { disciplineId: 'brand', level: 5 },
  'VP of Digital Marketing': { disciplineId: 'channels', level: 5 },
  'Regional Retail Manager': { disciplineId: 'channels', level: 4 },
  'Store Marketing Manager': { disciplineId: 'channels', level: 4 },
  'Store Manager': { disciplineId: 'channels', level: 3 },
  'Visual Merchandiser': { disciplineId: 'brand', level: 2 },
  'Customer Relationship Specialist': { disciplineId: 'channels', level: 2 },
  'Local Promotions Coordinator': { disciplineId: 'channels', level: 2 },
  'Event Executive': { disciplineId: 'channels', level: 2 },
  'Trade Marketing Specialist': { disciplineId: 'channels', level: 3 },
  'Distributor Account Lead': { disciplineId: 'channels', level: 3 },
  'POS Material Designer': { disciplineId: 'brand', level: 2 },
  'Assistant Brand Manager': { disciplineId: 'brand', level: 3 },
  'Product Marketing Associate': { disciplineId: 'brand', level: 2 },
  'Digital Marketing Specialist': { disciplineId: 'channels', level: 3 },
  'Creative Lead': { disciplineId: 'brand', level: 4 },
  Copywriter: { disciplineId: 'brand', level: 2 },
  'Graphic Designer': { disciplineId: 'brand', level: 2 },
  'Multimedia Specialist': { disciplineId: 'brand', level: 2 },
  'Market Research Analyst': { disciplineId: 'data', level: 3 },
  'Junior Analyst': { disciplineId: 'data', level: 2 },
  'Survey Coordinator': { disciplineId: 'data', level: 2 },
  'SEO Manager': { disciplineId: 'channels', level: 4 },
  'SEO Specialist': { disciplineId: 'channels', level: 3 },
  'Content Creator': { disciplineId: 'brand', level: 2 },
  'Social Media Manager': { disciplineId: 'channels', level: 4 },
  'Social Media Specialist': { disciplineId: 'channels', level: 3 },
  'Content Strategist / Copywriter': { disciplineId: 'brand', level: 3 },
  'Paid Media Manager': { disciplineId: 'channels', level: 4 },
  'Media Buyer': { disciplineId: 'channels', level: 3 },
  'Performance Marketing Analyst': { disciplineId: 'data', level: 3 },
  'PR Lead / Corporate Communications Manager': { disciplineId: 'brand', level: 4 },
  'MarTech / Marketing Automation Specialist': { disciplineId: 'data', level: 4 },
  'Corporate Event Manager': { disciplineId: 'channels', level: 4 },
  'AI Ops Lead': { disciplineId: 'data', level: 4 },
};

const REPORTS_TO_HR: readonly AppRole[] = ['CMO', 'Executive', 'Legal/Compliance Reviewer', 'Platform Admin'];
const NO_TARGET_SKILL = 'SKL-OPT';
const SEED_TARGET_DATE = addDays(TODAY, -60);

function buildPeople(pack: DemoPackId): Person[] {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const staff: Person[] = db.stakeholders.flatMap((s) => {
    if (s.role === 'Agency User' || s.agencyId) return [];
    const { role } = s;
    return [{
      id: s.id,
      name: s.name,
      title: role,
      email: s.email,
      appRole: role,
      businessUnitId: s.businessUnitId,
      regionId: s.regionId,
      brandIds: s.brandIds,
      ...ROLE_PROFILES[role],
    }];
  });
  const domain = staff[0].email.split('@')[1];
  const unitOf = (brandId: string): string =>
    db.businessUnits.find((u) => scopedBrandIds({ businessUnitId: u.id }, db).includes(brandId))?.id ?? db.businessUnits[0].id;

  const team = db.brands.flatMap((brand, brandIndex) => {
    const model = businessModelOf(brand.id, edb);
    const slots: DisciplineId[] = [model === 'B2C' ? 'consumer' : 'accounts', model === 'mixed' ? 'consumer' : 'channels', 'data'];
    return slots.map((disciplineId, slot): Person => {
      const index = brandIndex * slots.length + slot;
      const name = TEAM_NAMES[pack][index % TEAM_NAMES[pack].length];
      const level = 2 + Math.floor(stableFraction(`${pack}|rung|${name}`) * 2);
      return {
        id: `TM-${String(index + 1).padStart(3, '0')}`,
        name,
        title: ladderOf(disciplineId)?.levels[level - 1].title ?? disciplineName(disciplineId),
        email: `${name.toLowerCase().replace(/\s+/g, '.')}@${domain}`,
        appRole: null,
        businessUnitId: unitOf(brand.id),
        regionId: db.regions[index % db.regions.length].id,
        brandIds: [brand.id],
        disciplineId,
        level,
      };
    });
  });
  return [...staff, ...team];
}

function buildLineManagers(people: readonly Person[]): LineManagerMap {
  const hr = people.find((p) => p.appRole === HR_PARTNER_ROLE);
  const cmo = people.find((p) => p.appRole === 'CMO');
  const pairs = people.flatMap((person): [string, string][] => {
    const head = hiringManagers(people, person.brandIds[0]).find((p) => p.appRole === 'Brand Manager') ?? cmo;
    const manager = person.appRole === null ? head : REPORTS_TO_HR.includes(person.appRole) ? hr : cmo;
    return manager && manager.id !== person.id ? [[person.id, manager.id]] : [];
  });
  return Object.fromEntries(pairs);
}

function buildPersonSkills(pack: DemoPackId, people: readonly Person[], modelOf: (id: string) => BusinessModel): PersonSkill[] {
  const brandIds = getPackDB(pack).brands.map((b) => b.id);
  return people.flatMap((person) => {
    /* Someone who holds every brand works from one, or they would flatten every brand's level. */
    const home = brandIds[Math.floor(stableFraction(`${pack}|home|${person.id}`) * brandIds.length)];
    const worksOn = person.brandIds.length >= brandIds.length ? [home] : person.brandIds;
    return worksOn.flatMap((brandId) =>
      skillsForModel(modelOf(brandId)).flatMap((skill): PersonSkill[] => {
        const key = `${pack}|${person.id}|${brandId}|${skill.id}`;
        const own = skill.disciplineId === person.disciplineId;
        if (!own && stableFraction(key) > 0.3) return [];
        const roll = stableFraction(`${key}|level`);
        const level = own ? Math.max(1, person.level - (roll < 0.5 ? 1 : 0)) : 2 + Math.floor(roll * 2);
        return [{ id: `PSK-${person.id}-${brandId}-${skill.id}`, personId: person.id, brandId, skillId: skill.id, level }];
      }),
    );
  });
}

function buildCapability(pack: DemoPackId, people: readonly Person[], modelOf: (id: string) => BusinessModel): CapabilityRow[] {
  const { brands } = getPackDB(pack);
  return brands.flatMap((brand) =>
    skillsForModel(modelOf(brand.id)).map((skill): CapabilityRow => {
      const id = `CAP-${brand.id}-${skill.id}`;
      /* FR-X6.01: one skill still waits for its target, on a brand where people hold it. */
      if (brand.id === brands[0].id && skill.id === NO_TARGET_SKILL) {
        return { id, brandId: brand.id, skillId: skill.id, targetLevel: null, stageNeed: '', targetSetById: null, targetSetOn: null };
      }
      const targetLevel = skill.model ? 4 : 3 + (stableFraction(`${pack}|target|${id}`) < 0.5 ? 1 : 0);
      return {
        id,
        brandId: brand.id,
        skillId: skill.id,
        targetLevel,
        stageNeed: `${brand.name} needs level ${targetLevel} for ${skill.stage.toLowerCase()}.`,
        targetSetById: hiringManagers(people, brand.id)[0]?.id ?? null,
        targetSetOn: SEED_TARGET_DATE,
      };
    }),
  );
}

const LINKED_ROLE_STATUSES: readonly RoleStatus[] = ['Requisition', 'Sourcing', 'Interviewing', 'Offer', 'Start date set'];

function buildRoles(pack: DemoPackId, people: readonly Person[], views: readonly CapabilityView[]): OpenRole[] {
  const { brands } = getPackDB(pack);
  const brandName = (id: string): string => brandLabel(brands, id);
  /* Seeded roles sit where someone can work them, so every one can move on first load. */
  const covered = brands.filter((b) => hasHiringCover(people, b.id));
  const gaps = views.filter((v) => v.gap > 0).sort((a, b) => b.gap - a.gap || a.id.localeCompare(b.id, DEFAULT_LOCALE));
  const used = new Set<string>();

  /* The brand's own manager hires for it where there is one, otherwise the CMO. */
  const managerOf = (brandId: string): Person => {
    const heads = hiringManagers(people, brandId);
    return heads.find((p) => p.appRole === 'Brand Manager') ?? heads[0];
  };

  const role = (index: number, brandId: string, disciplineId: DisciplineId, patch: Partial<OpenRole>): OpenRole => {
    const manager = managerOf(brandId);
    const title = ladderOf(disciplineId)?.levels[2].title ?? disciplineName(disciplineId);
    return {
      id: `ROL-${String(index + 1).padStart(3, '0')}`,
      title: `${title}, ${brandName(brandId)}`,
      brandId,
      disciplineId,
      businessUnitId: manager.businessUnitId,
      regionId: manager.regionId,
      gapId: null,
      hiringManagerId: manager.id,
      status: 'Requisition',
      requisitionDate: addDays(TODAY, -(7 + index * 6)),
      startDate: null,
      justification: '',
      justifiedById: null,
      ...patch,
    };
  };

  const linked = LINKED_ROLE_STATUSES.flatMap((status, index) => {
    const brandId = covered[index % covered.length].id;
    const gap = gaps.find((v) => v.brandId === brandId && !used.has(v.id));
    if (!gap) return [];
    used.add(gap.id);
    return [role(index, gap.brandId, gap.skill.disciplineId, {
      gapId: gap.id,
      status,
      startDate: status === 'Start date set' ? addDays(TODAY, 28) : null,
    })];
  });

  const first = covered[0].id;
  const second = covered[1 % covered.length].id;
  return [
    ...linked,
    role(linked.length, first, 'brand', {
      status: 'Sourcing',
      justification: `Maternity cover for the ${brandName(first)} brand team. The skill level holds, the capacity does not.`,
      justifiedById: managerOf(first).id,
    }),
    /* FR-X6.03: raised with neither a gap nor a reason, so it waits at requisition. */
    role(linked.length + 1, second, 'channels', {}),
  ];
}

function buildPlans(pack: DemoPackId, people: readonly Person[], skills: readonly PersonSkill[]): DevelopmentPlan[] {
  const db = getPackDB(pack);
  const hr = people.find((p) => p.appRole === HR_PARTNER_ROLE);
  return people.map((person, index) => {
    const { next, ladder, requirements } = nextLevelView(person, skills);
    const unmet = requirements.filter((r) => !r.met).map((r) => r.skillId);
    const skillsToBuild = unmet.length > 0 ? unmet : (ladder?.levels[0].requires ?? []).map((r) => r.skillId);
    const campaign = db.campaigns.find((c) => person.brandIds.includes(c.brandId));
    const status: PlanStatus = index % 7 === 3 ? 'In approval' : index % 7 === 5 ? 'Draft' : 'Approved';
    const roll = stableFraction(`${pack}|review|${person.id}`);
    const approved = status === 'Approved';
    return {
      id: `DVP-${person.id}`,
      personId: person.id,
      status,
      approvedById: approved ? hr?.id ?? null : null,
      approvedOn: approved ? addDays(TODAY, -(20 + Math.floor(roll * 30))) : null,
      sharedWithIds: [],
      content: {
        goals: [
          `Lead the ${skillName(skillsToBuild[0]).toLowerCase()} work on ${campaign?.name ?? 'the next campaign'}`,
          next ? `Meet the requirements for ${next.title.toLowerCase()}` : `Mentor one person on the ${ladder?.name.toLowerCase()} ladder`,
        ],
        skillsToBuild,
        reviewDate: index % 7 === 1 ? addDays(TODAY, -(5 + Math.floor(roll * 20))) : addDays(TODAY, 15 + Math.floor(roll * 120)),
      },
    };
  });
}

export interface PeopleSeed {
  people: Person[];
  lineManagers: LineManagerMap;
  personSkills: PersonSkill[];
  capability: CapabilityRow[];
  roles: OpenRole[];
  plans: DevelopmentPlan[];
}

const cache = new Map<DemoPackId, PeopleSeed>();

export function getPeopleSeed(pack: DemoPackId = activeDemoPackId()): PeopleSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const edb = getEnterpriseDB(pack);
  const modelOf = (id: string): BusinessModel => businessModelOf(id, edb);
  const people = buildPeople(pack);
  const personSkills = buildPersonSkills(pack, people, modelOf);
  const capability = buildCapability(pack, people, modelOf);
  const views = capability.flatMap((row) => capabilityView(row, personSkills) ?? []);
  const seed: PeopleSeed = {
    people,
    lineManagers: buildLineManagers(people),
    personSkills,
    capability,
    roles: buildRoles(pack, people, views),
    plans: buildPlans(pack, people, personSkills),
  };
  cache.set(pack, seed);
  return seed;
}
