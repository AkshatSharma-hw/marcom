/**
 * M7.4 Social Publishing and Community: the seed and every rule behind `/social`.
 *
 * No social connector exists, so nothing is posted. A scheduled post, a reply and
 * an account sync are local records that carry a simulated label. Times are UTC,
 * and the clock is the demo clock, which never moves, so a response timer gets a
 * labelled simulate control.
 *
 * Three things are read rather than copied:
 *   - media comes from `pickableAssets` over the live asset register
 *   - copy is scanned by `scanProhibitedWording` against the live rule library
 *   - an escalation is written into M3.4's own queue, `listening.escalations`,
 *     through its `buildEscalation`, so corporate communications has one queue
 *
 * Each brand seeds a paid draft with no disclosure tag, a draft that breaks a
 * prohibited wording rule and a draft left at a past time, so every block has a
 * case on any brand of any pack.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign, Notification, SeedDB, Stakeholder } from '@/data/types';
import { freezeOn, freezeRefusal, type FreezeIncident, type FreezeSubject } from '@/lib/crisisFreeze';
import { isAgencyRestricted, type AgencyScope } from '@/lib/agencyScope';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate, fmtDateShort, fmtStamp } from '@/lib/format';
import { notify, type DecisionEvent } from '@/lib/notifyItem';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { orgRoleOf, withOrgRights } from '@/lib/orgRoles';
import { OWN_DECISION_REFUSAL, isOwnDecision, leadReviewFor, narrowestHolder, type LeadReview, decideLeadReview } from './orgApproval';
import { ENTERPRISE_PR_ROLE, INCIDENT_LEAD_ROLE, prMarketOf } from './crisis';
import type { AppRole } from '@/lib/rbac';
import { getBrandMarketSeed, type BrandMarketSeed } from './brandMarket';
import { getChannelCreativeSeed, pickableAssets, type ManagedAsset } from './channelCreative';
import { rulesForAsset, scanProhibitedWording, type RuleRecord } from './guardrails';
import { claimProblems } from './socialClaims';
import { businessModelOf, getEnterpriseDB, type BusinessModel, type EnterpriseDB } from './index';
import {
  DEFAULT_RESPONSE_TARGET_MINUTES, ESCALATION_NOTICE_PREFIX, ROUTED_TEAM, buildEscalation, escalationClock, escalationOwnerFor, fmtMinutes, fmtShare,
  getListeningSeed, responseTimer,
  type Escalation, type ListeningChannelId, type ListeningPost, type ListeningScoped, type ListeningSeed,
  type ResponseTimer, type Sentiment,
} from './listening';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import { term } from './vocabulary';

/* ------------------------------------------------------------------ */
/* Collections and roles                                               */
/* ------------------------------------------------------------------ */

export const SOCIAL_COLLECTIONS = {
  accounts: 'social.accounts',
  posts: 'social.posts',
  inbox: 'social.inbox',
  workingHours: 'social.workingHours',
} as const;

/** M3.4's collections. FR-7.4.04 writes here, so there is no second queue. */
export const ESCALATION_QUEUE = {
  escalations: 'listening.escalations',
  deliveries: 'listening.alertDeliveries',
  link: '/listening?tab=escalations',
} as const;

/** The spec's roles do not exist, so each maps to the nearest `AppRole`. */
export const SOCIAL_MANAGER_ROLES: readonly AppRole[] = ['Campaign Manager', 'Content Manager'];
export const COMMUNITY_MANAGER_ROLES: readonly AppRole[] = ['Brand Manager', 'PR Manager'];
/** Agency users work on assigned campaigns only (`src/lib/agencyScope.ts`). */
export const CREATIVE_TEAM_ROLES: readonly AppRole[] = ['Content Manager', 'Agency User'];
export const DISCLOSURE_REVIEWER_ROLE: AppRole = 'Legal/Compliance Reviewer';
/** M7.4 in the structure: these draft and send for approval, and schedule nothing. */
export const POST_WRITER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'social', 'C', 'E');
const POST_APPROVER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'social', 'A');
const POST_PUBLISHER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'social', 'P');
/** FR-3.4.05: the Social Media Manager takes a crisis post to the PR Lead. */
const CRISIS_ESCALATOR_ROLES: readonly AppRole[] = POST_PUBLISHER_ROLES;
/**
 * M3.4 and M7.4: the Social Media Specialist answers replies. A Content Strategist does not.
 * WF-009 step 4: the Social Media Manager replies too, on the accounts it is assigned.
 */
const REPLY_ROLES: readonly AppRole[] = [...COMMUNITY_MANAGER_ROLES, 'Social Media Specialist', ...POST_PUBLISHER_ROLES];

export interface SocialActor {
  id: string;
  role: AppRole;
  brandIds: readonly string[];
  /** The accounts the directory assigns this person. Read for a role that works by account. */
  accountIds?: readonly string[];
  /** WF-009: the name a notice from this person carries. */
  name?: string;
}

/** SOC-001: the Social Media Manager writes on the accounts the directory assigns it, not the whole brand. */
export const ACCOUNT_ASSIGNED_ROLES: readonly AppRole[] = POST_PUBLISHER_ROLES;

const holds = (actor: SocialActor, brandId: string): boolean => actor.brandIds.includes(brandId);

/**
 * SOC-002: every role the directory assigns social accounts writes on those accounts only
 * (the Social Media Specialist and the Content Strategist as well as the manager).
 */
export const writesByAccount = (role: AppRole): boolean =>
  ACCOUNT_ASSIGNED_ROLES.includes(role) || orgRoleOf(role)?.assignment === 'Social accounts';

/** SC-16: every right is held per brand, so a Solara manager has none on GridWorks. */
export const canEditCalendar = (actor: SocialActor, brandId: string): boolean =>
  SOCIAL_MANAGER_ROLES.includes(actor.role) && holds(actor, brandId);
/** With an account, a role that works by account replies only on the accounts the directory assigns it. */
export const canRespond = (actor: SocialActor, brandId: string, accountId?: string): boolean =>
  REPLY_ROLES.includes(actor.role) && holds(actor, brandId) &&
  (accountId === undefined || !ACCOUNT_ASSIGNED_ROLES.includes(actor.role) || (actor.accountIds ?? []).includes(accountId));
export const canEscalate = (actor: SocialActor, brandId: string): boolean =>
  canRespond(actor, brandId) || canEditCalendar(actor, brandId) || (CRISIS_ESCALATOR_ROLES.includes(actor.role) && holds(actor, brandId));
export const canDraftPost = (actor: SocialActor, brandId: string): boolean =>
  POST_WRITER_ROLES.includes(actor.role) && holds(actor, brandId);
export const canApprovePost = (actor: SocialActor, brandId: string): boolean =>
  POST_APPROVER_ROLES.includes(actor.role) && holds(actor, brandId);
export const canPublishPost = (actor: SocialActor, brandId: string): boolean =>
  POST_PUBLISHER_ROLES.includes(actor.role) && holds(actor, brandId);
export const canReviewDisclosure = (actor: SocialActor, brandId: string): boolean =>
  actor.role === DISCLOSURE_REVIEWER_ROLE && holds(actor, brandId);
export const canSeeAllItems = (role: AppRole): boolean =>
  REPLY_ROLES.includes(role) || POST_APPROVER_ROLES.includes(role);
/** SOC-011: a writer assigned accounts who has no reply right (the Content Strategist) has no inbox. */
export const hasInbox = (role: AppRole): boolean => !(writesByAccount(role) && !REPLY_ROLES.includes(role));
export const canSetWorkingHours = (role: AppRole): boolean =>
  COMMUNITY_MANAGER_ROLES.includes(role) || SOCIAL_MANAGER_ROLES.includes(role);

/**
 * Whether this person may write a post on this account: a writing right on its brand and,
 * for a role that works by account, the directory's assignment to it.
 */
export function canWriteOnAccount(actor: SocialActor, account: Pick<SocialAccount, 'id' | 'brandId'>): boolean {
  if (!canEditCalendar(actor, account.brandId) && !canDraftPost(actor, account.brandId)) return false;
  return !writesByAccount(actor.role) || (actor.accountIds ?? []).includes(account.id);
}

/**
 * SOC-001. The social media manager named on an account: whoever the directory assigns to
 * it with that role and who holds its brand. An account the directory assigns no manager
 * keeps the brand's calendar editors, who are the people working it.
 */
export function accountManagers(
  account: Pick<SocialAccount, 'id' | 'brandId'>,
  stakeholders: readonly Stakeholder[],
  assignees: ReadonlyMap<string, readonly string[]>,
): Stakeholder[] {
  const assigned = assignees.get(account.id) ?? [];
  const named = stakeholders.filter((s) =>
    assigned.includes(s.id) && ACCOUNT_ASSIGNED_ROLES.includes(s.role) && s.brandIds.includes(account.brandId));
  return named.length > 0 ? named : brandHolders(stakeholders, account.brandId, SOCIAL_MANAGER_ROLES);
}

/** The people who hold a set of roles on one brand. Rights follow this, so it can be empty. */
export function brandHolders(
  stakeholders: readonly Stakeholder[],
  brandId: string,
  roles: readonly AppRole[],
): Stakeholder[] {
  return stakeholders.filter((s) => roles.includes(s.role) && s.brandIds.includes(brandId));
}

/** What a role does on the page, shown so a read-only view explains itself. */
export function socialRoleNote(role: AppRole): string {
  if (role === 'Agency User') return 'Creative team: you draft posts and add media on your assigned campaigns. A social media manager schedules them.';
  if (POST_PUBLISHER_ROLES.includes(role)) return 'Social Media Manager: you write posts on your accounts, approve the calendar for them, publish approved content only, and escalate crisis posts to the PR Lead.';
  if (POST_WRITER_ROLES.includes(role)) return 'You draft for your accounts and send each post for approval. The Social Media Manager approves and publishes it.';
  /* SOC-008: the VP sees the plan; the manager approves its team's posts. Only the manager's own posts come to the VP (SOC-001). */
  if (POST_APPROVER_ROLES.includes(role)) return "You see the social plans for your brands. The Social Media Manager approves and publishes; only the manager's own posts come to you.";
  if (role === 'Content Manager') return 'Social media manager and creative team: you edit the calendar and add media for the brands you hold.';
  if (SOCIAL_MANAGER_ROLES.includes(role)) return 'Social media manager: you edit the calendar for the brands you hold.';
  if (COMMUNITY_MANAGER_ROLES.includes(role)) return 'Community manager: you answer the inbox for the brands you hold and can open the all-items view.';
  if (role === DISCLOSURE_REVIEWER_ROLE) return 'Legal: you review disclosures. Everything else here is read only.';
  return 'Read only. The Campaign Manager and Content Manager edit the calendar, the Brand Manager and PR Manager answer the inbox.';
}

/* ------------------------------------------------------------------ */
/* Channels                                                            */
/* ------------------------------------------------------------------ */

export type SocialChannelId = 'professional' | 'community' | 'consumer' | 'reviews' | 'creators';
export type PostKind = 'organic' | 'paid' | 'creator';
export type MediaKind = 'image' | 'video' | 'document' | 'audio' | 'other';

export interface SocialChannel {
  id: SocialChannelId;
  label: string;
  short: string;
  applies: 'B2B' | 'B2C';
  charLimit: number;
  /** Where the feed cuts the copy behind "see more". Zero shows it all. */
  foldAt: number;
  kinds: readonly PostKind[];
  mediaKinds: readonly MediaKind[];
  maxMedia: number;
  mediaRequired: boolean;
}

/**
 * Generic network types, so no real platform's name or limits are implied. SOC-006: a
 * company that sells through retailers reads its B2B networks as trade channels (its
 * trade-facing accounts stay), so no "Professional network" shows there.
 */
const NETWORK_TYPES: readonly SocialChannel[] = [
  { id: 'professional', label: 'Professional network', short: 'Professional', applies: 'B2B', charLimit: 3000, foldAt: 210, kinds: ['organic', 'paid'], mediaKinds: ['image', 'video', 'document'], maxMedia: 9, mediaRequired: false },
  { id: 'community', label: 'Industry community', short: 'Community', applies: 'B2B', charLimit: 2000, foldAt: 300, kinds: ['organic', 'paid'], mediaKinds: ['image', 'document'], maxMedia: 4, mediaRequired: false },
  { id: 'consumer', label: 'Consumer social', short: 'Consumer', applies: 'B2C', charLimit: 280, foldAt: 0, kinds: ['organic', 'paid', 'creator'], mediaKinds: ['image', 'video'], maxMedia: 4, mediaRequired: true },
  { id: 'reviews', label: 'Reviews', short: 'Reviews', applies: 'B2C', charLimit: 1000, foldAt: 0, kinds: ['organic'], mediaKinds: [], maxMedia: 0, mediaRequired: false },
  { id: 'creators', label: 'Creators', short: 'Creators', applies: 'B2C', charLimit: 2200, foldAt: 125, kinds: ['creator'], mediaKinds: ['image', 'video'], maxMedia: 1, mediaRequired: true },
];
export const SOCIAL_CHANNELS: readonly SocialChannel[] = NETWORK_TYPES.map((c) => ({ ...c, label: term(c.label), short: term(c.short) }));

export function channelOf(id: string): SocialChannel {
  return SOCIAL_CHANNELS.find((c) => c.id === id) ?? SOCIAL_CHANNELS[0];
}

/** B2B reads as professional networks and communities, B2C as consumer social, reviews and creators. */
export function channelsForModel(model: BusinessModel): SocialChannel[] {
  return SOCIAL_CHANNELS.filter((c) => model === 'mixed' || c.applies === model);
}

/** SC-07: B2B results roll up to the account, B2C results to the individual. */
export const channelUnit = (channel: SocialChannel): string => (channel.applies === 'B2B' ? 'account' : 'individual');

export function socialUnitLabel(models: readonly BusinessModel[]): string {
  const b2b = models.some((m) => m !== 'B2C');
  const b2c = models.some((m) => m !== 'B2B');
  if (b2b && b2c) return 'per account or individual';
  return b2b ? 'per account' : 'per individual';
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

/** Accounts belong to a brand. The rules over them are shared, so `regionId` is unset. */
export interface SocialAccount extends ListeningScoped {
  id: string;
  brandId: string;
  channelId: SocialChannelId;
  handle: string;
  followers: number;
  /** ISO timestamp of the last simulated sync. */
  lastSyncAt: string;
  simulated: true;
}

/** R48. 'Held': its copy repeats a claim that was withdrawn, so it is off the schedule and the feed. */
export type PostStatus = 'Draft' | 'Scheduled' | 'Published' | 'Held';
export type DisclosureReview = 'Not needed' | 'Awaiting review' | 'Cleared' | 'Returned';

export interface SocialPost extends ListeningScoped {
  id: string;
  accountId: string;
  brandId: string;
  regionId: string;
  channelId: SocialChannelId;
  /** Empty for a post outside any campaign. */
  campaignId: string;
  /** Community segment, by persona. Empty for everyone. */
  personaId: string;
  kind: PostKind;
  copy: string;
  assetIds: string[];
  disclosureTag: string;
  /** ISO timestamp, UTC */
  scheduledAt: string;
  status: PostStatus;
  disclosureReview: DisclosureReview;
  reviewNote: string;
  reviewerStakeholderId: string;
  authorStakeholderId: string;
  /** M7.4 in the structure: what a writer sends for approval. Absent outside that path. */
  leadReview?: LeadReview;
  /** Seeded on a published post, zero otherwise. */
  reach: number;
  engagements: number;
  simulated: true;
}

export type InboxKind = 'comment' | 'message';

export interface InboxItem extends ListeningScoped {
  id: string;
  accountId: string;
  brandId: string;
  regionId: string;
  channelId: SocialChannelId;
  kind: InboxKind;
  /** A public handle, so it needs no masking. Always fictional here. */
  handle: string;
  text: string;
  sentiment: Sentiment;
  /** Community segment, where the source exposes one. */
  personaId: string;
  /** ISO timestamp, UTC */
  receivedAt: string;
  /** Empty while nobody owns it. */
  assignedTo: string;
  targetMinutes: number;
  /** Minutes the presenter has moved this timer forward. */
  clockOffsetMinutes: number;
  repliedAt?: string;
  replyText: string;
  repliedBy: string;
  /** Set once escalated: the id of a record in `listening.escalations`. */
  escalationId: string;
  escalatedAt: string;
  escalationNote: string;
}

export interface WorkingHours {
  id: string;
  /** When on, the response time leaves out messages received outside these hours. */
  excludeOutOfHours: boolean;
  /** 0 to 23, UTC, end exclusive. */
  startHour: number;
  endHour: number;
  /** `Date.getUTCDay` values, Sunday is 0. */
  days: number[];
}

export const WORKING_HOURS_ID = 'SWH-001';

/** Community segments per persona, measured separately for each brand (SC-06). */
export interface CommunitySegment {
  id: string;
  brandId: string;
  personaId: string;
  channelIds: SocialChannelId[];
  members: number;
  /** Share of members active in the last 30 days. */
  activeShare: number;
}

export interface SocialSeed {
  accounts: SocialAccount[];
  posts: SocialPost[];
  inbox: InboxItem[];
  segments: CommunitySegment[];
  workingHours: WorkingHours[];
}

/* ------------------------------------------------------------------ */
/* FR-7.4.01 Calendar                                                  */
/* ------------------------------------------------------------------ */

export type CalendarView = 'month' | 'week' | 'list';

const DAY_MS = 86_400_000;

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Monday first. */
export function weekDays(anchor: string): string[] {
  const offset = (new Date(`${anchor}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(anchor, -offset);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

/** Whole weeks covering the anchor's month. */
export function monthDays(anchor: string): string[] {
  const first = `${anchor.slice(0, 7)}-01`;
  const start = weekDays(first)[0];
  const nextMonth = new Date(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 1));
  const lastDay = addDays(nextMonth.toISOString().slice(0, 10), -1);
  const end = weekDays(lastDay)[6];
  const count = Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) + 1;
  return Array.from({ length: count }, (_, index) => addDays(start, index));
}

export function shiftAnchor(anchor: string, view: CalendarView, direction: 1 | -1): string {
  if (view === 'week') return addDays(anchor, direction * 7);
  const date = new Date(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)) - 1 + direction, 1));
  return date.toISOString().slice(0, 10);
}

export const timeOf = (iso: string): string => iso.slice(11, 16);
export const dayOf = (iso: string): string => iso.slice(0, 10);
export const atTime = (day: string, time: string): string => `${day}T${time}:00Z`;

export function byTime<T extends { scheduledAt: string }>(posts: readonly T[]): T[] {
  return [...posts].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt, DEFAULT_LOCALE));
}

export function postsOnDay<T extends { scheduledAt: string }>(posts: readonly T[], day: string): T[] {
  return byTime(posts.filter((p) => dayOf(p.scheduledAt) === day));
}

/** An empty filter means every channel. */
export function filterByChannel<T extends { channelId: string }>(rows: readonly T[], channelIds: readonly string[]): T[] {
  return channelIds.length === 0 ? [...rows] : rows.filter((r) => channelIds.includes(r.channelId));
}

/** FR-7.4.01. A post cannot be scheduled at or before the demo clock. */
export function scheduleTimeProblem(scheduledAt: string, nowMs: number = DEMO_NOW_MS): string | undefined {
  const at = Date.parse(scheduledAt);
  if (Number.isNaN(at)) return 'Enter a date and a time.';
  if (at <= nowMs) return `That time has passed. It is now ${fmtStamp(DEMO_NOW_ISO)} UTC, so pick a later time.`;
  return undefined;
}

export type RescheduleResult = { ok: true; scheduledAt: string } | { ok: false; message: string };

/** One gate for a drop and for the keyboard form, so neither can get round it. */
export function reschedule(
  post: Pick<SocialPost, 'status' | 'assetIds'>,
  scheduledAt: string,
  assets: readonly Pick<ManagedAsset, 'id' | 'name' | 'expiryDate'>[],
  nowMs: number = DEMO_NOW_MS,
): RescheduleResult {
  if (post.status === 'Published') return { ok: false, message: 'A published post cannot be moved.' };
  const problem = scheduleTimeProblem(scheduledAt, nowMs);
  if (problem) return { ok: false, message: problem };
  const lapsing = assets.find((a) => post.assetIds.includes(a.id) && a.expiryDate < dayOf(scheduledAt));
  if (lapsing) return { ok: false, message: `${lapsing.name} expires on ${fmtDateShort(lapsing.expiryDate)}, before that date.` };
  return { ok: true, scheduledAt };
}

/** A drop changes the day and keeps the time. */
export const movedToDay = (scheduledAt: string, day: string): string => atTime(day, timeOf(scheduledAt));

/* ------------------------------------------------------------------ */
/* FR-7.4.02 Composer                                                  */
/* ------------------------------------------------------------------ */

export const POST_KINDS: readonly { value: PostKind; label: string }[] = [
  { value: 'organic', label: 'Organic' },
  { value: 'paid', label: 'Paid' },
  { value: 'creator', label: 'Creator' },
];

export const kindLabel = (kind: PostKind): string => POST_KINDS.find((k) => k.value === kind)?.label ?? kind;

export const DISCLOSURE_TAGS: readonly { id: string; label: string; kinds: readonly PostKind[] }[] = [
  { id: 'ad', label: 'Ad', kinds: ['paid', 'creator'] },
  { id: 'sponsored', label: 'Sponsored', kinds: ['paid'] },
  { id: 'paid-partnership', label: 'Paid partnership', kinds: ['paid', 'creator'] },
  { id: 'gifted', label: 'Gifted product', kinds: ['creator'] },
];

export const disclosureLabel = (id: string): string => DISCLOSURE_TAGS.find((t) => t.id === id)?.label ?? id;
export const disclosureRequired = (kind: PostKind): boolean => kind !== 'organic';
export const disclosureTagsFor = (kind: PostKind) => DISCLOSURE_TAGS.filter((t) => t.kinds.includes(kind));

export function characterCount(text: string): number {
  return [...text].length;
}

export function characterCheck(copy: string, channel: Pick<SocialChannel, 'charLimit' | 'label'>) {
  const count = characterCount(copy);
  const over = count - channel.charLimit;
  return {
    count,
    limit: channel.charLimit,
    over: over > 0,
    message: over > 0 ? `${count} characters is ${over} over the ${channel.charLimit} limit on ${channel.label.toLowerCase()}.` : undefined,
  };
}

export function mediaKindOf(filename: string): MediaKind {
  const extension = filename.slice(filename.lastIndexOf('.') + 1).toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(extension)) return 'image';
  if (['mp4', 'mov', 'webm'].includes(extension)) return 'video';
  if (['pdf', 'pptx', 'docx', 'xlsx'].includes(extension)) return 'document';
  return ['mp3', 'wav'].includes(extension) ? 'audio' : 'other';
}

/** What the composer may offer. Agency users see only their assigned campaigns' media. */
export function offeredAssets(
  assets: readonly ManagedAsset[],
  brandId: string,
  agency: AgencyScope | null = null,
  today: string = TODAY,
): ManagedAsset[] {
  const pickable = brandAssets(assets, brandId, today);
  return agency ? pickable.filter((a) => agency.assetIds.has(a.id)) : pickable;
}

/**
 * SOC-003. A post carries its own brand's media only: an asset the register marks shared
 * across brands is still another brand's packshot on this one.
 */
export function brandAssets(assets: readonly ManagedAsset[], brandId: string, today: string = TODAY): ManagedAsset[] {
  return pickableAssets(assets, brandId, today).filter((a) => a.brandId === brandId || a.brandId === '');
}

export interface MediaInput {
  brandId: string;
  regionId: string;
  assetIds: readonly string[];
  /** ISO timestamp of the planned slot. */
  scheduledAt: string;
}

/**
 * FR-7.4.02. Each problem blocks scheduling. The asset is read again here, not
 * trusted from the form, so media that expired after it was attached is caught.
 */
export function mediaProblems(
  input: MediaInput,
  channel: SocialChannel,
  assets: readonly ManagedAsset[],
  today: string = TODAY,
): string[] {
  const problems: string[] = [];
  const name = channel.label.toLowerCase();
  if (channel.mediaRequired && input.assetIds.length === 0) {
    problems.push(`${channel.label} needs at least one ${channel.mediaKinds.join(' or ')}.`);
  }
  if (input.assetIds.length > channel.maxMedia) {
    problems.push(channel.maxMedia === 0 ? `${channel.label} takes text only.` : `${channel.label} takes at most ${channel.maxMedia} media items.`);
  }
  const pickable = brandAssets(assets, input.brandId, today);
  const day = dayOf(input.scheduledAt);
  for (const id of input.assetIds) {
    const asset = pickable.find((a) => a.id === id);
    if (!asset) {
      const held = assets.find((a) => a.id === id);
      problems.push(`${held?.name ?? id} cannot be used: it has expired, is held in intake or belongs to another brand.`);
      continue;
    }
    const kind = mediaKindOf(asset.name);
    if (!asset.channelKinds.includes('social')) problems.push(`${asset.name} is not cleared for social channels.`);
    if (channel.maxMedia > 0 && !channel.mediaKinds.includes(kind)) problems.push(`${asset.name} is a ${kind} file, which ${name} does not take.`);
    if (input.regionId && !asset.markets.includes(input.regionId)) problems.push(`${asset.name} is not cleared for this market.`);
    if (day && asset.expiryDate < day) problems.push(`${asset.name} expires on ${fmtDateShort(asset.expiryDate)}, before this post goes out.`);
  }
  return problems;
}

/** Corporate rules and this brand's. Each message names the rule that blocks the copy. */
export function wordingProblems(copy: string, brandId: string, rules: readonly RuleRecord[]): string[] {
  const applicable = rulesForAsset(rules, brandId);
  const seen = new Set<string>();
  return scanProhibitedWording(copy, applicable).flatMap((hit) => {
    if (seen.has(hit.ruleId)) return [];
    seen.add(hit.ruleId);
    const rule = applicable.find((r) => r.id === hit.ruleId);
    return [`Rule ${hit.ruleId} bars "${hit.phrase}". ${rule?.condition ?? ''}`.trim()];
  });
}

/**
 * SOC-005. A draft may be saved with blocked wording; it then carries this marker in the
 * list, the calendar and the panel: "Contains prohibited wording (GRD-001)". Null when clean.
 */
export function prohibitedWordingFlag(post: Pick<SocialPost, 'copy' | 'brandId' | 'status'>, rules: readonly RuleRecord[]): string | null {
  if (post.status !== 'Draft') return null;
  const ids = [...new Set(scanProhibitedWording(post.copy, rulesForAsset(rules, post.brandId)).map((hit) => hit.ruleId))];
  return ids.length > 0 ? `Contains prohibited wording (${ids.join(', ')})` : null;
}

export interface PostDraft {
  accountId: string;
  campaignId: string;
  regionId: string;
  personaId: string;
  kind: PostKind;
  copy: string;
  assetIds: string[];
  disclosureTag: string;
  date: string;
  time: string;
}

export type PostField = 'account' | 'campaign' | 'copy' | 'wording' | 'claim' | 'media' | 'disclosure' | 'schedule' | 'region';
export type PostErrors = Partial<Record<PostField, string>>;

export function emptyPostDraft(accountId = '', regionId = ''): PostDraft {
  return {
    accountId, campaignId: '', regionId, personaId: '', kind: 'organic', copy: '', assetIds: [],
    disclosureTag: '', date: addDays(TODAY, 1), time: '10:00',
  };
}

export function draftFromPost(post: SocialPost): PostDraft {
  return {
    accountId: post.accountId, campaignId: post.campaignId, regionId: post.regionId, personaId: post.personaId,
    kind: post.kind, copy: post.copy, assetIds: post.assetIds, disclosureTag: post.disclosureTag,
    date: dayOf(post.scheduledAt), time: timeOf(post.scheduledAt),
  };
}

/** A tag only survives a change of kind if the new kind can carry it. */
export function withKind(draft: PostDraft, kind: PostKind): PostDraft {
  const keeps = disclosureTagsFor(kind).some((t) => t.id === draft.disclosureTag);
  return { ...draft, kind, disclosureTag: keeps ? draft.disclosureTag : '' };
}

/** Moving to another brand drops what belongs to the old one: media, campaign and segment. */
export function withAccount(draft: PostDraft, accountId: string, accounts: readonly SocialAccount[]): PostDraft {
  const next = accounts.find((a) => a.id === accountId);
  if (!next) return draft;
  const sameBrand = accounts.find((a) => a.id === draft.accountId)?.brandId === next.brandId;
  const { kinds } = channelOf(next.channelId);
  return {
    ...withKind(draft, kinds.includes(draft.kind) ? draft.kind : kinds[0]),
    accountId,
    assetIds: sameBrand ? draft.assetIds : [],
    campaignId: sameBrand ? draft.campaignId : '',
    personaId: sameBrand ? draft.personaId : '',
  };
}

export const draftTime = (draft: Pick<PostDraft, 'date' | 'time'>): string =>
  draft.date && draft.time ? atTime(draft.date, draft.time) : '';

export interface ComposerContext {
  accounts: readonly SocialAccount[];
  assets: readonly ManagedAsset[];
  rules: readonly RuleRecord[];
  /** SOC-004: the whole claim library, so another brand's or a paused claim is caught too. */
  claims?: Parameters<typeof claimProblems>[3];
  nowMs?: number;
  today?: string;
}

/** Enough to keep a draft. An agency's draft also names its campaign, or it could not see it again. */
export function validateDraftSave(
  draft: Pick<PostDraft, 'accountId' | 'copy' | 'campaignId'>,
  campaignRequired = false,
): PostErrors {
  const errors: PostErrors = {};
  if (!draft.accountId) errors.account = 'Choose an account.';
  if (!draft.copy.trim()) errors.copy = 'Write the post.';
  if (campaignRequired && !draft.campaignId) errors.campaign = 'Choose one of your assigned campaigns.';
  return errors;
}

/** FR-7.4.01 and FR-7.4.02. Everything that stops a post being scheduled. Empty means clear. */
export function scheduleBlockers(draft: PostDraft, ctx: ComposerContext): PostErrors {
  const errors = validateDraftSave(draft);
  const account = ctx.accounts.find((a) => a.id === draft.accountId);
  const scheduledAt = draftTime(draft);
  const time = scheduleTimeProblem(scheduledAt, ctx.nowMs);
  if (time) errors.schedule = time;
  if (!account) return errors;

  const channel = channelOf(account.channelId);
  const length = characterCheck(draft.copy, channel).message;
  if (length) errors.copy = length;
  const wording = wordingProblems(draft.copy, account.brandId, ctx.rules);
  if (wording.length > 0) errors.wording = wording.join(' ');
  const claims = claimProblems(draft.copy, account.brandId, draft.regionId, ctx.claims ?? [], ctx.today);
  if (claims.length > 0) errors.claim = claims.join(' ');
  const media = mediaProblems({ ...draft, brandId: account.brandId, scheduledAt }, channel, ctx.assets, ctx.today);
  if (media.length > 0) errors.media = media.join(' ');
  if (!draft.regionId) errors.region = 'Choose the market.';
  if (disclosureRequired(draft.kind) && !draft.disclosureTag) {
    errors.disclosure = `A ${kindLabel(draft.kind).toLowerCase()} post needs a disclosure tag before it can be scheduled.`;
  }
  return errors;
}

/** The record a draft saves as. A new disclosure always goes back to legal. */
export function postFromDraft(
  draft: PostDraft,
  account: SocialAccount,
  status: Exclude<PostStatus, 'Published'>,
  authorStakeholderId: string,
): Omit<SocialPost, 'id'> {
  const needsReview = disclosureRequired(draft.kind);
  return {
    accountId: account.id,
    brandId: account.brandId,
    brandIds: account.brandIds,
    businessUnitIds: account.businessUnitIds,
    regionId: draft.regionId,
    channelId: account.channelId,
    campaignId: draft.campaignId,
    personaId: draft.personaId,
    kind: draft.kind,
    copy: draft.copy.trim(),
    assetIds: draft.assetIds,
    disclosureTag: needsReview ? draft.disclosureTag : '',
    scheduledAt: draftTime(draft) || atTime(addDays(TODAY, 1), '10:00'),
    status,
    disclosureReview: needsReview ? 'Awaiting review' : 'Not needed',
    reviewNote: '',
    reviewerStakeholderId: '',
    authorStakeholderId,
    reach: 0,
    engagements: 0,
    simulated: true,
  };
}

/** Accounts this person may draft on: their brands, their assigned accounts, or an agency's assigned campaigns. */
export function composerAccounts(
  accounts: readonly SocialAccount[],
  actor: SocialActor,
  agency: AgencyScope | null,
  campaigns: readonly { id: string; brandId: string }[],
): SocialAccount[] {
  if (isAgencyRestricted(actor.role)) {
    const brands = new Set(campaigns.filter((c) => agency?.campaignIds.has(c.id)).map((c) => c.brandId));
    return accounts.filter((a) => brands.has(a.brandId));
  }
  return accounts.filter((a) => canWriteOnAccount(actor, a));
}

/* ------------------------------------------------------------------ */
/* M7.4 in the structure: submit, approve, publish                     */
/* ------------------------------------------------------------------ */

type RoutedPeople = readonly Pick<Stakeholder, 'id' | 'role' | 'brandIds'>[];

/**
 * `notices` are what the step owes the people it hands to (WF-009); the caller writes them.
 * XC-001: `event` names the post row the step's bell items belong to.
 */
export type PostOutcome = { ok: true; patch: Partial<SocialPost>; notices?: Notification[]; event?: DecisionEvent } | { ok: false; error: string };

/** A specialist's post goes to the nearest lead who holds the brand. */
export function submitPost(
  post: Pick<SocialPost, 'brandId' | 'status'> & { accountId?: string; id?: string },
  actor: SocialActor,
  people: RoutedPeople,
  at: string = DEMO_NOW_ISO,
): PostOutcome {
  if (!canDraftPost(actor, post.brandId)) return { ok: false, error: 'You cannot send a post on this brand for approval.' };
  if (!canWriteOnAccount(actor, { id: post.accountId ?? '', brandId: post.brandId })) {
    return { ok: false, error: 'You are not assigned to this account in the directory.' };
  }
  if (post.status !== 'Draft') return { ok: false, error: 'Only a draft goes for approval.' };
  const leadReview = leadReviewFor(actor, post.brandId, people, at);
  if (!leadReview) return { ok: false, error: 'No one on your reporting line holds this brand.' };
  return {
    ok: true,
    patch: { leadReview },
    /* The reviewer the review names hears it (postSubmittedNotice); never the author. */
    event: { notice: POST_NOTICE_PREFIX, kind: 'waiting', subjectId: post.id ?? '', actorId: actor.id, outcome: 'Sent for approval' },
  };
}

type DecidablePost = Pick<SocialPost, 'brandId' | 'authorStakeholderId' | 'leadReview'> & Partial<Pick<SocialPost, 'status' | 'accountId'>>;

/**
 * SOC-008. A calendar draft nobody has sent for approval yet (the seeded drafts) waits on
 * the Social Media Manager the directory assigns its account.
 */
export function awaitsAccountManager(post: DecidablePost, actor: SocialActor): boolean {
  return post.status === 'Draft' && !post.leadReview && Boolean(post.accountId) && canPublishPost(actor, post.brandId)
    && (actor.accountIds ?? []).includes(post.accountId ?? '');
}

/** SOC-008: the manager assigned a scheduled post's account takes it off the calendar or moves it. */
export function managesSlot(post: Pick<SocialPost, 'brandId' | 'status' | 'accountId'>, actor: SocialActor): boolean {
  return post.status === 'Scheduled' && canPublishPost(actor, post.brandId) && (actor.accountIds ?? []).includes(post.accountId);
}

/** Why this person cannot decide this post, or null. */
export function postDecisionBlock(post: DecidablePost, actor: SocialActor): string | null {
  if (!canApprovePost(actor, post.brandId)) return 'A Social Media Specialist or a Content Strategist cannot approve. The Social Media Manager does.';
  if (awaitsAccountManager(post, actor)) return isOwnDecision(actor.id, post.authorStakeholderId) ? OWN_DECISION_REFUSAL : null;
  if (post.leadReview?.state !== 'Waiting') return 'This post is not waiting for approval.';
  if (isOwnDecision(actor.id, post.authorStakeholderId, post.leadReview.submittedBy)) return OWN_DECISION_REFUSAL;
  /* WF-009: the post is decided by the lead it was routed to, on the post panel as in Approvals. */
  const routedTo = post.leadReview.leadStakeholderId;
  return routedTo && routedTo !== actor.id ? `This post is routed to the ${post.leadReview.leadRole}.` : null;
}

/** WF-009 step 2: the decision, and the notice that tells the author. */
export function decidePost(
  post: DecidablePost & { id?: string },
  decision: 'Approved' | 'Changes requested',
  actor: SocialActor,
  note: string,
  at: string = DEMO_NOW_ISO,
): PostOutcome {
  const blocked = postDecisionBlock(post, actor);
  if (blocked) return { ok: false, error: blocked };
  if (decision === 'Changes requested' && !note.trim()) return { ok: false, error: 'Say what needs to change.' };
  /* SOC-008: a draft never sent is decided by the account's manager, as if sent to it. */
  const review: LeadReview = post.leadReview ?? {
    submittedBy: post.authorStakeholderId, submittedAt: at, leadRole: actor.role, leadStakeholderId: actor.id, state: 'Waiting',
  };
  const leadReview = decideLeadReview(review, decision, actor.id, note, at);
  const notices = post.id ? [postDecidedNotice({ ...post, id: post.id, leadReview }, actor.name ?? actor.role, at)] : [];
  const event: DecisionEvent = { notice: POST_NOTICE_PREFIX, kind: 'decided', subjectId: post.id ?? '', actorId: actor.id, outcome: decision };
  return { ok: true, patch: { leadReview }, notices, event };
}

/** Report R08. The incidents and campaigns the crisis freeze rule reads a post against. */
export interface PostFreezeContext {
  incidents: readonly FreezeIncident[];
  campaigns: readonly Pick<Campaign, 'id' | 'name'>[];
}

/** Report R08. Why a crisis freeze holds this post (no publish, a scheduled post held), or null. */
type FreezablePost = Pick<SocialPost, 'brandId' | 'regionId' | 'campaignId' | 'copy'>;

const postFreezeSubject = (post: FreezablePost, freeze: PostFreezeContext): FreezeSubject => ({
  brandId: post.brandId,
  regionIds: [post.regionId],
  texts: [post.copy, freeze.campaigns.find((c) => c.id === post.campaignId)?.name],
});

export function postFreezeRefusal(post: FreezablePost, freeze: PostFreezeContext | undefined): string | null {
  return freeze ? freezeRefusal(freeze.incidents, postFreezeSubject(post, freeze), 'This post') : null;
}

/** "Held under CRI-002": what a scheduled post a freeze holds reads in place of its slot. */
export const HELD_POST_LABEL = (incidentId: string): string => `Held under ${incidentId}`;

/**
 * FR-7.4: the manager publishes approved content only, and a disclosure must be cleared.
 * Report R08: nothing a crisis freeze covers is published.
 */
export function publishBlock(
  post: Pick<SocialPost, 'brandId' | 'status' | 'kind' | 'disclosureReview' | 'leadReview'> & Partial<Pick<SocialPost, 'regionId' | 'campaignId' | 'copy'>>,
  actor: SocialActor,
  freeze?: PostFreezeContext,
): string | null {
  if (!canPublishPost(actor, post.brandId)) return 'Only the Social Media Manager on this brand publishes.';
  const frozen = postFreezeRefusal({ regionId: '', campaignId: '', copy: '', ...post }, freeze);
  if (frozen) return frozen;
  if (post.status !== 'Draft') return 'This post is already out of draft.';
  if (post.leadReview?.state !== 'Approved') return 'Only approved content can be published.';
  return disclosureRequired(post.kind) && post.disclosureReview !== 'Cleared' ? 'Legal has not cleared this disclosure.' : null;
}

/**
 * Simulated, as scheduling is: a future time schedules it, a past one marks it published.
 * WF-009 step 3: the author is told, unless the author is the one publishing.
 */
export function publishPost(
  post: Pick<SocialPost, 'brandId' | 'status' | 'kind' | 'disclosureReview' | 'leadReview' | 'scheduledAt'> &
    Partial<Pick<SocialPost, 'id' | 'authorStakeholderId' | 'regionId' | 'campaignId' | 'copy'>>,
  actor: SocialActor,
  nowMs: number = DEMO_NOW_MS,
  at: string = DEMO_NOW_ISO,
  freeze?: PostFreezeContext,
): PostOutcome {
  const blocked = publishBlock(post, actor, freeze);
  if (blocked) return { ok: false, error: blocked };
  const status: PostStatus = Date.parse(post.scheduledAt) > nowMs ? 'Scheduled' : 'Published';
  const author = post.leadReview?.submittedBy || post.authorStakeholderId || '';
  const notices = post.id && author && author !== actor.id
    ? [postReleasedNotice({ id: post.id, brandId: post.brandId, scheduledAt: post.scheduledAt, status }, author, at)]
    : [];
  return { ok: true, patch: { status }, notices };
}

/* ------------------------------------------------------------------ */
/* WF-009 notices: each hand-off on a post tells the person it reaches */
/* ------------------------------------------------------------------ */

/** Every post notice starts with this, so the bell can open the right page. */
export const POST_NOTICE_PREFIX = 'NTF-SPO-';
/** The notice that a post waits on its reviewer opens Approvals; the others open the calendar. */
export const postNoticeOpensApprovals = (id: string): boolean => id.startsWith(`${POST_NOTICE_PREFIX}SUB-`);

/**
 * The demo clock does not move, so a post sent back and sent again would repeat a notice
 * id. The second one takes the next free number instead of overwriting the first.
 */
export function withFreshId<T extends { id: string }>(notice: T, existing: readonly { id: string }[]): T {
  const taken = new Set(existing.map((n) => n.id));
  let id = notice.id;
  for (let n = 2; taken.has(id); n += 1) id = `${notice.id}-${n}`;
  return id === notice.id ? notice : { ...notice, id };
}

/** "Nov 5, 09:30 UTC": a post's slot as a notice says it. */
export const fmtPostSlot = (iso: string): string => `${fmtDateShort(iso)}, ${timeOf(iso)} UTC`;

/** The opening words of a post, cut on a word, for a one-line notice. */
export function postExcerpt(copy: string, max = 30): string {
  const text = copy.trim().replace(/\s+/g, ' ');
  if (text.length <= max) return text;
  let cut = '';
  for (const word of text.split(' ')) {
    const next = cut ? `${cut} ${word}` : word;
    if (next.length > max) break;
    cut = next;
  }
  return `${(cut || text.slice(0, max)).replace(/[\s,.;:!?–—-]+$/u, '')}…`;
}

const postNotice = (
  id: string,
  recipientStakeholderId: string,
  brandId: string,
  message: string,
  at: string,
  notifKind: Notification['notifKind'] = 'assignment',
): Notification => notify({ id, to: recipientStakeholderId, kind: notifKind, subjectEntity: 'Brand', subjectId: brandId, message, at });

/** "Social post from <author> is waiting on your approval: '<opening>…' for <slot>." */
export function postSubmittedNotice(
  post: Pick<SocialPost, 'id' | 'brandId' | 'copy' | 'scheduledAt'> & { leadReview: LeadReview },
  authorName: string,
): Notification {
  const at = post.leadReview.submittedAt;
  return postNotice(
    `${POST_NOTICE_PREFIX}SUB-${post.id}`,
    post.leadReview.leadStakeholderId,
    post.brandId,
    `Social post from ${authorName} is waiting on your approval: '${postExcerpt(post.copy)}' for ${fmtPostSlot(post.scheduledAt)}.`,
    at,
    'approval-due',
  );
}

/** "Your post was approved by <name>." or "Your post needs changes from <name>: <note>" */
export function postDecidedNotice(
  post: Pick<SocialPost, 'id' | 'brandId'> & { leadReview: LeadReview },
  deciderName: string,
  at: string,
): Notification {
  const { leadReview } = post;
  const message = leadReview.state === 'Approved'
    ? `Your post was approved by ${deciderName}.`
    : `Your post needs changes from ${deciderName}: ${leadReview.note ?? ''}`.trim();
  return postNotice(`${POST_NOTICE_PREFIX}DEC-${post.id}`, leadReview.submittedBy, post.brandId, message, at);
}

/** "Your post is scheduled for <slot>." Published when its slot had already passed. */
export function postReleasedNotice(
  post: Pick<SocialPost, 'id' | 'brandId' | 'scheduledAt' | 'status'>,
  authorId: string,
  at: string,
): Notification {
  const message = post.status === 'Scheduled'
    ? `Your post is scheduled for ${fmtPostSlot(post.scheduledAt)}.`
    : 'Your post is published. Simulated: nothing is posted.';
  return postNotice(`${POST_NOTICE_PREFIX}REL-${post.id}`, authorId, post.brandId, message, at);
}

/**
 * WF-009 (SOC-009): what a post's status reads once its reviewer has approved it.
 * "Approved" until it is scheduled, then "Approved, scheduled for <slot>".
 */
export function postStatusLabel(
  post: Pick<SocialPost, 'status' | 'scheduledAt' | 'leadReview'> & Partial<Pick<SocialPost, 'brandId' | 'regionId' | 'campaignId' | 'copy'>>,
  freeze?: PostFreezeContext,
): string {
  /* R08: a scheduled post a freeze covers is held, and says so. */
  if (post.status === 'Scheduled' && post.brandId) {
    const held = freeze
      ? freezeOn(freeze.incidents, postFreezeSubject({ brandId: post.brandId, regionId: post.regionId ?? '', campaignId: post.campaignId ?? '', copy: post.copy ?? '' }, freeze))
      : undefined;
    if (held) return HELD_POST_LABEL(held.id);
  }
  if (post.leadReview?.state !== 'Approved') return post.status;
  if (post.status === 'Draft') return 'Approved';
  return post.status === 'Scheduled' ? `Approved, scheduled for ${fmtPostSlot(post.scheduledAt)}` : post.status;
}

/** Blueprint: an agency user only ever sees assigned campaigns' records. */
export function postsVisibleTo<T extends { campaignId: string }>(posts: readonly T[], agency: AgencyScope | null): T[] {
  return agency ? posts.filter((p) => agency.campaignIds.has(p.campaignId)) : [...posts];
}

/** A published post is history, and an agency only reworks drafts. */
/**
 * SOC-014. The posts not yet out that carry an asset, so retiring it names them:
 * "SPO-101 @silkhair, Scheduled for Nov 7, 2026". A published post is already out.
 */
export function postsUsingAsset(
  posts: readonly Pick<SocialPost, 'id' | 'accountId' | 'assetIds' | 'status' | 'scheduledAt'>[],
  accounts: readonly Pick<SocialAccount, 'id' | 'handle'>[],
  assetId: string,
): string[] {
  return posts
    .filter((post) => post.status !== 'Published' && post.assetIds.includes(assetId))
    .map((post) => {
      const handle = accounts.find((a) => a.id === post.accountId)?.handle ?? post.accountId;
      const when = post.status === 'Scheduled' ? `Scheduled for ${fmtDate(post.scheduledAt.slice(0, 10))}` : 'Draft';
      return `${post.id} ${handle}, ${when}`;
    });
}

export function postIsLocked(post: Pick<SocialPost, 'status'> | undefined, agency: AgencyScope | null): boolean {
  if (!post) return false;
  return post.status === 'Published' || (agency !== null && post.status !== 'Draft');
}

/* ------------------------------------------------------------------ */
/* Disclosure review                                                   */
/* ------------------------------------------------------------------ */

/** Every paid and creator post that is not yet out, oldest slot first. */
export function disclosureQueue<T extends Pick<SocialPost, 'kind' | 'status' | 'scheduledAt'>>(posts: readonly T[]): T[] {
  return byTime(posts.filter((p) => disclosureRequired(p.kind) && p.status !== 'Published'));
}

/** Legal can only pass a tag that exists: a post with none has nothing to review. */
export const canClearDisclosure = (post: Pick<SocialPost, 'disclosureTag' | 'disclosureReview'>): boolean =>
  post.disclosureTag !== '' && post.disclosureReview === 'Awaiting review';

export const clearDisclosure = (reviewerStakeholderId: string): Partial<SocialPost> => ({
  disclosureReview: 'Cleared',
  reviewNote: '',
  reviewerStakeholderId,
});

/** Legal hands the post back as a draft, so it has to pass the gate again. */
export const returnDisclosure = (reviewerStakeholderId: string, note: string): Partial<SocialPost> => ({
  status: 'Draft',
  disclosureReview: 'Returned',
  reviewNote: note.trim(),
  reviewerStakeholderId,
});

/* ------------------------------------------------------------------ */
/* FR-7.4.03 Inbox                                                     */
/* ------------------------------------------------------------------ */

export type InboxView = 'mine' | 'all';
export type InboxState = 'Open' | 'Replied' | 'Escalated';

export const inboxState = (item: Pick<InboxItem, 'repliedAt' | 'escalationId'>): InboxState => {
  if (item.escalationId) return 'Escalated';
  return item.repliedAt ? 'Replied' : 'Open';
};

/** FR-7.4.03. An item assigned to one person is hidden from everyone else's default view. */
export function defaultInbox<T extends Pick<InboxItem, 'assignedTo'>>(items: readonly T[], actorId: string): T[] {
  return items.filter((item) => item.assignedTo === '' || item.assignedTo === actorId);
}

/** The all-items view is the community manager's. Anyone else falls back to the default. */
export function inboxForView<T extends Pick<InboxItem, 'assignedTo'>>(
  items: readonly T[],
  actor: Pick<SocialActor, 'id' | 'role'>,
  view: InboxView,
): T[] {
  return view === 'all' && canSeeAllItems(actor.role) ? [...items] : defaultInbox(items, actor.id);
}

/** M3.4's timer, read off the moment the item came in. */
export function inboxTimer(
  item: Pick<InboxItem, 'receivedAt' | 'targetMinutes' | 'repliedAt' | 'clockOffsetMinutes'>,
  nowMs: number = DEMO_NOW_MS,
): ResponseTimer {
  return responseTimer(
    {
      openedAt: item.receivedAt,
      targetMinutes: item.targetMinutes,
      respondedAt: item.repliedAt,
      clockOffsetMinutes: item.clockOffsetMinutes,
    },
    nowMs,
  );
}

/** A reply is public, so it meets the same wording rules as a post. */
export function replyProblem(text: string, brandId: string, rules: readonly RuleRecord[]): string | undefined {
  if (!text.trim()) return 'Write the reply.';
  return wordingProblems(text, brandId, rules).join(' ') || undefined;
}

export function replyPatch(
  item: Pick<InboxItem, 'clockOffsetMinutes'>,
  text: string,
  actorId: string,
  nowMs: number = DEMO_NOW_MS,
): Partial<InboxItem> {
  return { replyText: text.trim(), repliedBy: actorId, repliedAt: escalationClock(item, nowMs) };
}

/** SOC-011. A reply the community team starts from; it is edited before it is sent. */
export interface ReplyTemplate {
  id: string;
  label: string;
  text: string;
}

/**
 * SOC-011. Meridian's reply templates, keyed by brand name, written by each brand's
 * community team for the questions its inbox gets most. They carry no claim, so every
 * one passes the same wording check a typed reply does.
 */
const MERIDIAN_REPLY_TEMPLATES: Readonly<Record<string, readonly Omit<ReplyTemplate, 'id'>[]>> = {
  'Sparkle Dish': [
    { label: 'Leaking pump', text: 'Sorry about the leaking pump. Please DM us your batch code and we will replace it.' },
    { label: 'Where to buy', text: 'Thanks for asking. Sparkle Dish is on the shelf at Bazaar Square and most grocers; DM us your area and we will point you to a store.' },
    { label: 'Multi-buy offer', text: 'The multi-buy runs at participating stores on the dates shown on the shelf edge. DM us the store and we will check it for you.' },
  ],
  'Glow Pure': [
    { label: 'Skin reaction', text: 'We are sorry to hear that. Please stop using the product and DM us your batch code so our care team can follow up with you.' },
    { label: 'Patch test', text: 'Good question. Patch test on the inside of your arm 24 hours before first use, and follow the directions on the pack.' },
    { label: 'Where to buy', text: 'Thanks for asking. DM us your city and we will tell you which stores stock Glow Pure.' },
  ],
  'Hearth Tea': [
    { label: 'Label question', text: 'Thank you for raising this. We are reviewing the label and will share what we find. DM us your batch code so we can include your box.' },
    { label: 'Damaged box', text: 'Sorry your box arrived damaged. Please DM us a photo and your batch code and we will send a replacement.' },
    { label: 'Club pack', text: 'Club packs are at Costwise Club while supplies last. DM us your club and we will check stock.' },
  ],
  Brightwash: [
    { label: 'Colour fade', text: 'Sorry your colours faded. Please DM us the product, the wash temperature and your batch code and we will look into it.' },
    { label: 'Dosage', text: 'Thanks for asking. Use one cap for a normal load and follow the dosage on the back of the pack for hard water.' },
    { label: 'Where to buy', text: 'Brightwash 1.5 L is at Daily Fresh Grocers and most supermarkets. DM us your area and we will point you to a store.' },
  ],
  'Silk Hair': [
    { label: 'Leaking pump', text: 'Sorry about the leaking pump. Please DM us your batch code and we will replace it.' },
    { label: 'Routine', text: 'Use Silk Hair Repair Shampoo, then the Conditioner, three times a week. DM us if you want help with your routine.' },
    { label: 'Salon partners', text: 'Thanks for asking. DM us your city and we will send you the list of our salon partners near you.' },
  ],
};

/** The templates every other brand starts with. `{brand}` reads as the brand's name. */
const DEFAULT_REPLY_TEMPLATES: readonly Omit<ReplyTemplate, 'id'>[] = [
  { label: 'Thank you', text: 'Thank you for getting in touch with {brand}. We read every message and will come back to you here.' },
  { label: 'Move to DM', text: 'Sorry to hear that. Please DM us the details so the {brand} team can look into it.' },
];

/**
 * SOC-011. The reply templates for one brand's inbox items. Every person who may reply
 * on the brand sees the same set: the templates belong to the brand, not the role.
 */
export function replyTemplatesFor(brandId: string, pack: DemoPackId = activeDemoPackId()): ReplyTemplate[] {
  const brand = getPackDB(pack).brands.find((b) => b.id === brandId);
  if (!brand) return [];
  const own = pack === 'cpg' ? MERIDIAN_REPLY_TEMPLATES[brand.name] : undefined;
  return (own ?? DEFAULT_REPLY_TEMPLATES).map((template, index) => ({
    id: `${brandId}-RT-${index + 1}`,
    label: template.label,
    text: template.text.replace(/\{brand\}/g, brand.name),
  }));
}

/* ------------------------------------------------------------------ */
/* FR-7.4.04 Escalation                                                */
/* ------------------------------------------------------------------ */

/** FR-7.4.04. The longest an escalation may take to reach the queue. */
export const ESCALATION_QUEUE_TARGET_SECONDS = 60;

export function escalationProblem(item: Pick<InboxItem, 'escalationId'>, note: string): string | undefined {
  if (item.escalationId) return 'This item is already with corporate communications.';
  return note.trim() ? undefined : 'Add a note for corporate communications.';
}

export interface InboxEscalationInput {
  id: string;
  item: InboxItem;
  note: string;
  raisedBy: string;
  brandName: string;
  ownerStakeholderId: string;
  crisisIncidentId?: string;
  openedAt?: string;
  /** WF-009: the person escalating, told when corporate communications answers. */
  raisedById?: string;
}

/**
 * Builds M3.4's own record. `postIds` holds the inbox item's id, which no listening
 * post shares, and `alert` carries the words and the note, because the queue card
 * prints `alert` and looks post text up in the listening sample.
 */
export function buildInboxEscalation(input: InboxEscalationInput): Escalation {
  const { item, note, raisedBy } = input;
  const channel = channelOf(item.channelId).label.toLowerCase();
  const noun = item.kind === 'comment' ? 'Comment' : 'Message';
  const escalation = buildEscalation({
    id: input.id,
    title: `${noun} from ${item.handle}`,
    posts: [{ id: item.id, regionId: item.regionId }],
    brandId: item.brandId,
    brandName: input.brandName,
    businessUnitIds: item.businessUnitIds,
    ownerStakeholderId: input.ownerStakeholderId,
    openedAt: input.openedAt,
    crisisIncidentId: input.crisisIncidentId,
  });
  return {
    ...escalation,
    alert: `${noun} from ${item.handle} on ${channel}, ${input.brandName}: "${item.text}" Note from ${raisedBy}: ${note.trim()} Routed to ${ROUTED_TEAM.toLowerCase()} from the social inbox.`,
    raisedByStakeholderId: input.raisedById || undefined,
    sourceHandle: item.handle,
  };
}

type Region = Pick<SeedDB['regions'][number], 'id' | 'name' | 'code'>;

/**
 * WF-009 step 5 (SOC-012). An inbox escalation goes to the PR Lead of the item's market;
 * where that market has no PR Lead, to the Corporate Communications Lead holding the brand.
 * A PR Manager is not the PR Lead, so a United States item reaches corporate communications.
 */
export function inboxEscalationOwnerFor(
  people: readonly Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds' | 'regionId'>[],
  brandId: string,
  regionId: string,
  regions: readonly Region[],
): string {
  const leads = people.filter((p) => p.role === ENTERPRISE_PR_ROLE && prMarketOf(p, regions) === regionId);
  const marketLead = narrowestHolder(leads.filter((p) => p.brandIds.includes(brandId))) ?? leads[0];
  if (marketLead) return marketLead.id;
  const comms = narrowestHolder(people.filter((p) => p.role === INCIDENT_LEAD_ROLE && p.brandIds.includes(brandId)));
  return comms?.id ?? escalationOwnerFor({ stakeholders: people as Stakeholder[] }, brandId);
}

/** "Escalation from <name>: comment from <handle> on <brand>, respond by <time>." */
export function inboxEscalationNotice(
  escalation: Pick<Escalation, 'id' | 'brandId' | 'ownerStakeholderId' | 'openedAt' | 'targetMinutes' | 'respondedAt' | 'clockOffsetMinutes' | 'crisisIncidentId'>,
  item: Pick<InboxItem, 'kind' | 'handle'>,
  raisedByName: string,
  brandName: string,
): Notification {
  const due = fmtPostSlot(responseTimer(escalation).deadlineAt);
  const at = escalation.openedAt;
  return {
    id: `${ESCALATION_NOTICE_PREFIX}${escalation.id}`,
    recipientStakeholderId: escalation.ownerStakeholderId,
    notifKind: 'assignment',
    subjectEntity: escalation.crisisIncidentId ? 'CrisisIncident' : 'Brand',
    subjectId: escalation.crisisIncidentId ?? escalation.brandId,
    message: `Escalation from ${raisedByName}: ${item.kind} from ${item.handle} on ${brandName}, respond by ${due}.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/** WF-009: what the escalator's item says while the escalation is open, and once answered. */
export function escalationStatusLine(
  escalation: Pick<Escalation, 'openedAt' | 'targetMinutes' | 'respondedAt' | 'clockOffsetMinutes'>,
  ownerName: string,
): string {
  if (escalation.respondedAt) return `Answered by corporate communications (${ownerName}), ${fmtPostSlot(escalation.respondedAt)}`;
  return `With ${ROUTED_TEAM.toLowerCase()}: ${ownerName}, respond by ${fmtPostSlot(responseTimer(escalation).deadlineAt)}`;
}

/** The queue record itself, not just the queue. */
export const escalationLink = (escalationId: string): string => `${ESCALATION_QUEUE.link}&escalation=${escalationId}`;

export const escalationPatch = (escalation: Pick<Escalation, 'id'>, note: string, at: string = DEMO_NOW_ISO): Partial<InboxItem> => ({
  escalationId: escalation.id,
  escalatedAt: at,
  escalationNote: note.trim(),
});

export function escalationOf<T extends Pick<Escalation, 'id'>>(
  item: Pick<InboxItem, 'escalationId'>,
  escalations: readonly T[],
): T | undefined {
  return escalations.find((e) => e.id === item.escalationId);
}

/** Seconds from the press to the record in the queue. Null when it never arrived. */
export function secondsToQueue(
  item: Pick<InboxItem, 'escalationId' | 'escalatedAt'>,
  escalations: readonly Pick<Escalation, 'id' | 'openedAt'>[],
): number | null {
  const escalation = escalationOf(item, escalations);
  if (!escalation) return null;
  return (Date.parse(escalation.openedAt) - Date.parse(item.escalatedAt)) / 1000;
}

/** FR-7.4.04. The acceptance check itself: in the queue, within one minute. */
export function reachedQueueInTime(
  item: Pick<InboxItem, 'escalationId' | 'escalatedAt'>,
  escalations: readonly Pick<Escalation, 'id' | 'openedAt'>[],
): boolean {
  const seconds = secondsToQueue(item, escalations);
  return seconds !== null && seconds <= ESCALATION_QUEUE_TARGET_SECONDS;
}

/* ------------------------------------------------------------------ */
/* FR-7.4.05 Engagement report                                         */
/* ------------------------------------------------------------------ */

export function isInWorkingHours(iso: string, hours: Pick<WorkingHours, 'startHour' | 'endHour' | 'days'>): boolean {
  const date = new Date(iso);
  const hour = date.getUTCHours();
  return hours.days.includes(date.getUTCDay()) && hour >= hours.startHour && hour < hours.endHour;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function workingHoursLabel(hours: Pick<WorkingHours, 'startHour' | 'endHour' | 'days'>): string {
  const days = [...hours.days].sort((a, b) => a - b);
  const contiguous = days.every((day, index) => index === 0 || day === days[index - 1] + 1);
  const span = contiguous && days.length > 1
    ? `${WEEKDAY_NAMES[days[0]]} to ${WEEKDAY_NAMES[days[days.length - 1]]}`
    : days.map((day) => WEEKDAY_NAMES[day]).join(', ');
  const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
  return `${span}, ${clock(hours.startHour)} to ${clock(hours.endHour)} UTC`;
}

export interface ResponseSummary {
  /** Null when no answered message counts. */
  averageMinutes: number | null;
  counted: number;
  /** Answered messages left out because they arrived outside working hours. */
  excluded: number;
}

/**
 * FR-7.4.05. Mean minutes from arrival to first reply, over answered messages.
 * With the setting on, a message received outside working hours is left out.
 */
export function responseSummary(
  items: readonly Pick<InboxItem, 'receivedAt' | 'repliedAt'>[],
  hours: Pick<WorkingHours, 'excludeOutOfHours' | 'startHour' | 'endHour' | 'days'>,
): ResponseSummary {
  const answered = items.filter((item) => item.repliedAt);
  const counted = hours.excludeOutOfHours ? answered.filter((item) => isInWorkingHours(item.receivedAt, hours)) : answered;
  const total = counted.reduce(
    (sum, item) => sum + (Date.parse(item.repliedAt ?? item.receivedAt) - Date.parse(item.receivedAt)) / 60_000,
    0,
  );
  return {
    averageMinutes: counted.length > 0 ? total / counted.length : null,
    counted: counted.length,
    excluded: answered.length - counted.length,
  };
}

export interface ChannelReportRow {
  id: SocialChannelId;
  channel: string;
  unit: string;
  posts: number;
  reach: number;
  engagements: number;
  engagementRate: number;
  response: ResponseSummary;
}

export interface EngagementReport {
  from: string;
  to: string;
  rows: ChannelReportRow[];
  posts: number;
  reach: number;
  engagements: number;
  engagementRate: number;
  response: ResponseSummary;
}

const inPeriod = (iso: string, from: string, to: string): boolean => dayOf(iso) >= from && dayOf(iso) <= to;

export function publishedInPeriod<T extends Pick<SocialPost, 'status' | 'scheduledAt'>>(
  posts: readonly T[],
  days: number,
  today: string = TODAY,
): T[] {
  const from = addDays(today, -(days - 1));
  return posts.filter((p) => p.status === 'Published' && inPeriod(p.scheduledAt, from, today));
}

const rateOf = (engagements: number, reach: number): number => (reach > 0 ? engagements / reach : 0);

export function engagementReport(
  posts: readonly SocialPost[],
  items: readonly InboxItem[],
  hours: WorkingHours,
  days: number,
  today: string = TODAY,
): EngagementReport {
  const from = addDays(today, -(days - 1));
  const published = publishedInPeriod(posts, days, today);
  const received = items.filter((item) => inPeriod(item.receivedAt, from, today));
  const sum = (rows: readonly SocialPost[], pick: (post: SocialPost) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);

  const rows = SOCIAL_CHANNELS.flatMap((channel): ChannelReportRow[] => {
    const channelPosts = published.filter((p) => p.channelId === channel.id);
    const channelItems = received.filter((i) => i.channelId === channel.id);
    if (channelPosts.length === 0 && channelItems.length === 0) return [];
    const reach = sum(channelPosts, (p) => p.reach);
    const engagements = sum(channelPosts, (p) => p.engagements);
    return [{
      id: channel.id,
      channel: channel.label,
      unit: channelUnit(channel),
      posts: channelPosts.length,
      reach,
      engagements,
      engagementRate: rateOf(engagements, reach),
      response: responseSummary(channelItems, hours),
    }];
  });

  const reach = sum(published, (p) => p.reach);
  const engagements = sum(published, (p) => p.engagements);
  return {
    from,
    to: today,
    rows,
    posts: published.length,
    reach,
    engagements,
    engagementRate: rateOf(engagements, reach),
    response: responseSummary(received, hours),
  };
}

export function topPostsByChannel(
  posts: readonly SocialPost[],
  days: number,
  perChannel = 3,
  today: string = TODAY,
): { channel: SocialChannel; posts: SocialPost[] }[] {
  const published = publishedInPeriod(posts, days, today);
  return SOCIAL_CHANNELS.flatMap((channel) => {
    const ranked = published
      .filter((p) => p.channelId === channel.id)
      .sort((a, b) => b.engagements - a.engagements || a.id.localeCompare(b.id, DEFAULT_LOCALE));
    return ranked.length > 0 ? [{ channel, posts: ranked.slice(0, perChannel) }] : [];
  });
}

/** The three tiles. Each carries its unit (SC-07) and says the figures are seeded. */
export function reportTiles(report: EngagementReport, models: readonly BusinessModel[], hours: WorkingHours): GovernedTileView[] {
  const unitLabel = socialUnitLabel(models);
  const shared = {
    trend: null,
    confidence: 'Modelled' as const,
    periodLabel: `${fmtDateShort(report.from)} to ${fmtDateShort(report.to)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    sourceLabel: 'Seeded demo data, simulated accounts',
    stale: false,
  };
  const average = report.response.averageMinutes;
  const excluded = hours.excludeOutOfHours ? ' Messages received outside working hours are left out.' : '';
  return [
    {
      ...shared,
      name: 'Reach',
      definition: 'People or accounts shown a published post in the period, summed across posts.',
      unitLabel,
      valueText: report.reach.toLocaleString(DEFAULT_LOCALE),
      status: report.posts > 0 ? 'No target' : 'No data yet',
    },
    {
      ...shared,
      name: 'Engagement rate',
      definition: 'Engagements on published posts divided by their reach.',
      formula: 'engagements / reach',
      unitLabel,
      valueText: fmtShare(report.engagementRate),
      status: report.posts > 0 ? 'No target' : 'No data yet',
    },
    {
      ...shared,
      name: 'Response time',
      definition: `Mean time from a comment or message arriving to its first reply.${excluded}`,
      formula: 'sum(first reply - received) / answered messages',
      unitLabel: 'per message',
      valueText: average === null ? 'No replies' : fmtMinutes(average),
      targetText: fmtMinutes(DEFAULT_RESPONSE_TARGET_MINUTES),
      status: average === null ? 'No data yet' : average <= DEFAULT_RESPONSE_TARGET_MINUTES ? 'On track' : 'Off track',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const iso = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;
const padded = (value: number): string => String(value).padStart(2, '0');
const nameOf = (rows: readonly { id: string; name: string }[], id: string): string => rows.find((r) => r.id === id)?.name ?? id;

const HANDLE_SUFFIX: Record<SocialChannelId, string> = {
  professional: '_business',
  community: '_community',
  consumer: '',
  reviews: '_care',
  creators: '_creators',
};

const FOLLOWER_BASE: Record<SocialChannelId, number> = {
  professional: 48_000, community: 6_000, consumer: 210_000, reviews: 12_000, creators: 34_000,
};

function buildAccounts(db: SeedDB, edb: EnterpriseDB, listening: ListeningSeed): SocialAccount[] {
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return db.brands
    .flatMap((brand) => channelsForModel(businessModelOf(brand.id, edb)).map((channel) => ({ brand, channel })))
    .map(({ brand, channel }, index): SocialAccount => ({
      id: `SAC-${String(index + 1).padStart(3, '0')}`,
      brandId: brand.id,
      brandIds: [brand.id],
      businessUnitIds: listening.brandUnits[brand.id] ?? [],
      channelId: channel.id,
      handle: `@${slug(brand.name)}${HANDLE_SUFFIX[channel.id]}`,
      followers: Math.round(FOLLOWER_BASE[channel.id] * (0.5 + stableFraction(`${brand.id}|${channel.id}`))),
      lastSyncAt: iso(DEMO_NOW_MS - (15 + index * 7) * 60_000),
      simulated: true,
    }));
}

/**
 * SOC-010. Copy reads as the brand's own posts. `{product}` is the campaign's offer in a
 * few words (its name without the market), never the campaign name pasted whole.
 * The professional and community lines are for business brands only (SOC-006).
 */
const COPY: Record<SocialChannelId, readonly string[]> = {
  professional: [
    'Three questions buyers keep asking {brand} this quarter, answered by our specialists.',
    'New from {brand}: {product}, and what it means for teams planning the year ahead.',
    'How {brand} customers are putting {product} to work, in their own words.',
  ],
  community: [
    'Open question for the community: what would you like to see next from {brand}?',
    'A short technical read from the {brand} team, with the sources we used.',
    'Sharing what we changed in {product} after your feedback.',
  ],
  consumer: [
    '{product} is here. Tell us how it fits your week.',
    'A closer look at {product}, straight from the {brand} team.',
    'You asked, we listened: more on {product} this week.',
  ],
  reviews: [
    'Thank you for your reviews of {brand} this month. We read every one.',
    'Your reviews shaped {product}. Here is what changed.',
    'We answered your most common questions about {brand} in one place.',
  ],
  creators: [
    'A week of {brand} at home: here is my honest take. #ad',
    'Trying {brand} for the first time, start to finish. #ad',
    'What I liked about {brand} this month, and what I would change. #ad',
  ],
};

const REACH_BASE: Record<SocialChannelId, number> = {
  professional: 9_000, community: 2_500, consumer: 28_000, reviews: 3_500, creators: 46_000,
};

const POST_PLAN: readonly { days: number; hour: number; status: PostStatus }[] = [
  { days: -24, hour: 9, status: 'Published' },
  { days: -13, hour: 14, status: 'Published' },
  { days: -5, hour: 11, status: 'Published' },
  { days: 3, hour: 10, status: 'Scheduled' },
  { days: 10, hour: 15, status: 'Scheduled' },
];

function buildPosts(db: SeedDB, accounts: readonly SocialAccount[], pack: DemoPackId, market: BrandMarketSeed): SocialPost[] {
  const { assets } = getChannelCreativeSeed(pack);
  const prohibited = market.rules.find((r) => r.type === 'Prohibited claim' && r.brandId === '');
  const posts: SocialPost[] = [];
  const nextId = () => `SPO-${String(posts.length + 1).padStart(3, '0')}`;

  const base = (account: SocialAccount, index: number) => {
    const campaigns = db.campaigns.filter((c) => c.brandId === account.brandId);
    const campaign = campaigns.length > 0 ? campaigns[index % campaigns.length] : undefined;
    const brandName = nameOf(db.brands, account.brandId);
    const authors = brandHolders(db.stakeholders, account.brandId, SOCIAL_MANAGER_ROLES);
    return {
      campaign,
      brandName,
      record: {
        accountId: account.id,
        brandId: account.brandId,
        brandIds: account.brandIds,
        businessUnitIds: account.businessUnitIds,
        regionId: campaign?.regionIds[0] ?? db.regions[0].id,
        channelId: account.channelId,
        campaignId: campaign?.id ?? '',
        personaId: '',
        assetIds: [] as string[],
        disclosureTag: '',
        reviewNote: '',
        reviewerStakeholderId: '',
        authorStakeholderId: authors[0]?.id ?? db.stakeholders[0].id,
        reach: 0,
        engagements: 0,
        simulated: true as const,
      },
    };
  };

  /* "Sparkle Dish Multi-buy Season — India" reads "the Sparkle Dish Multi-buy Season" in a post. */
  const offerOf = (brand: string, campaign?: string) => {
    const name = (campaign ?? '').split(/\s+[—–-]\s+/)[0].trim();
    return name ? `the ${name.startsWith(brand) ? name : `${brand} ${name}`}` : brand;
  };
  const fillCopy = (template: string, brand: string, campaign?: string) => {
    const filled = template.replace(/\{brand\}/g, brand).replace(/\{product\}/g, offerOf(brand, campaign));
    return filled.charAt(0).toUpperCase() + filled.slice(1);
  };

  accounts.forEach((account, ordinal) => {
    const channel = channelOf(account.channelId);
    /* Accounts stagger their slots, so a calendar does not bunch on five days. */
    const stagger = ordinal % 5;
    POST_PLAN.forEach((plan, index) => {
      const { campaign, brandName, record } = base(account, index);
      const id = nextId();
      const day = addDays(TODAY, plan.days + (plan.days < 0 ? -stagger : stagger));
      const usable = channel.maxMedia === 0 ? [] : brandAssets(assets, account.brandId).filter(
        (a) => a.channelKinds.includes('social') && channel.mediaKinds.includes(mediaKindOf(a.name))
          && a.markets.includes(record.regionId) && a.expiryDate >= day,
      );
      const asset = usable.length > 0 ? usable[index % usable.length] : undefined;
      const kind = channel.kinds[index % channel.kinds.length];
      const tags = disclosureTagsFor(kind);
      const published = plan.status === 'Published';
      const paidUp = kind === 'paid' ? 2 : 1;
      const reach = published ? Math.round(REACH_BASE[channel.id] * paidUp * (0.6 + stableFraction(`${id}|reach`))) : 0;
      /* A slot a required image cannot fill stays a draft: nothing seeded skips the gate. */
      const status = !published && channel.mediaRequired && !asset ? 'Draft' : plan.status;
      posts.push({
        ...record,
        id,
        kind,
        copy: fillCopy(COPY[channel.id][index % COPY[channel.id].length], brandName, campaign?.name),
        assetIds: asset ? [asset.id] : [],
        disclosureTag: tags.length > 0 ? tags[index % tags.length].id : '',
        scheduledAt: atTime(day, `${padded(plan.hour)}:${padded(5 * Math.floor(stableFraction(id) * 12))}`),
        status,
        disclosureReview: !disclosureRequired(kind) ? 'Not needed' : published || index % 2 === 0 ? 'Cleared' : 'Awaiting review',
        reach,
        engagements: Math.round(reach * (0.012 + stableFraction(`${id}|rate`) * 0.07)),
      });
    });
  });

  for (const brand of db.brands) {
    const owned = accounts.filter((a) => a.brandId === brand.id);
    const paidAccount = owned.find((a) => channelOf(a.channelId).kinds.includes('paid'));
    const first = owned[0];
    if (!first || !paidAccount) continue;

    const draft = (account: SocialAccount, patch: Partial<SocialPost>) => {
      const { record } = base(account, 0);
      posts.push({
        ...record, id: nextId(), kind: 'organic', copy: '', scheduledAt: atTime(addDays(TODAY, 6), '12:00'),
        status: 'Draft', disclosureReview: 'Not needed', ...patch,
      });
    };

    const { campaign } = base(paidAccount, 0);
    draft(paidAccount, {
      kind: 'paid',
      disclosureReview: 'Awaiting review',
      copy: `${offerOf(brand.name, campaign?.name).replace(/^the /, 'The ')} is on offer this week: find it in your usual store.`,
    });
    if (prohibited) {
      draft(first, {
        scheduledAt: atTime(addDays(TODAY, 7), '09:30'),
        copy: `${brand.name} delivers ${prohibited.wording} for every customer.`,
      });
    }
    draft(first, {
      scheduledAt: atTime(addDays(TODAY, -1), '09:00'),
      copy: `Back in stock: ${brand.name} is on the shelf again in your usual store.`,
    });
  }
  return posts;
}

const HANDLE_FIRST = ['amber', 'quiet', 'brisk', 'mellow', 'sunny', 'plain', 'tidy', 'curious', 'steady', 'gentle', 'lucky', 'nimble'];
const HANDLE_SECOND = ['finch', 'kettle', 'lantern', 'otter', 'maple', 'harbour', 'pixel', 'comet', 'thistle', 'walnut', 'marlin', 'sparrow'];

/** Word pairs, not names, so a handle can never be a real person's. */
function fictionalHandle(index: number): string {
  const first = HANDLE_FIRST[index % HANDLE_FIRST.length];
  const second = HANDLE_SECOND[(index * 5 + Math.floor(index / HANDLE_FIRST.length)) % HANDLE_SECOND.length];
  return `@${first}_${second}${10 + (index % 90)}`;
}

/** The M3.4 source each channel's voice is borrowed from. */
const VOICE_SOURCE: Record<SocialChannelId, ListeningChannelId> = {
  professional: 'professional', community: 'forums', consumer: 'social', reviews: 'reviews', creators: 'video',
};

const INBOX_PLAN: readonly {
  kind: InboxKind;
  sentiment: Sentiment;
  minutesAgo?: number;
  day?: number;
  hour?: number;
  replyAfter?: number;
  /** Index into the brand's community managers. */
  assignee?: 0 | 1;
}[] = [
  { kind: 'comment', sentiment: 'negative', minutesAgo: 25 },
  { kind: 'message', sentiment: 'negative', day: -1, hour: 11, assignee: 0 },
  { kind: 'comment', sentiment: 'neutral', minutesAgo: 80, assignee: 1 },
  { kind: 'message', sentiment: 'positive', day: -3, hour: 10, replyAfter: 40, assignee: 1 },
  { kind: 'comment', sentiment: 'neutral', day: -5, hour: 21, replyAfter: 720, assignee: 0 },
  { kind: 'comment', sentiment: 'positive', day: -8, hour: 14, replyAfter: 25 },
  { kind: 'message', sentiment: 'negative', day: -9, hour: 2, replyAfter: 480, assignee: 1 },
];

function voicesFor(account: SocialAccount, listening: ListeningSeed, names: readonly string[]): ListeningPost[] {
  const source = listening.posts.filter(
    (p) => !p.crisis && p.channel === VOICE_SOURCE[account.channelId] && p.brandIds.includes(account.brandId),
  );
  const named = source.filter((p) => names.some((name) => p.text.includes(name)));
  return named.length > 0 ? named : source;
}

function buildInbox(db: SeedDB, edb: EnterpriseDB, accounts: readonly SocialAccount[], listening: ListeningSeed): InboxItem[] {
  const items: InboxItem[] = [];
  for (const account of accounts) {
    const brandName = nameOf(db.brands, account.brandId);
    const names = [brandName, ...edb.products.filter((p) => p.brandId === account.brandId).map((p) => p.name)];
    const voices = voicesFor(account, listening, names);
    const managers = brandHolders(db.stakeholders, account.brandId, COMMUNITY_MANAGER_ROLES);
    const spoken = new Set<string>();

    INBOX_PLAN.forEach((plan, index) => {
      const id = `SIB-${String(items.length + 1).padStart(3, '0')}`;
      const pool = voices.filter((v) => v.sentiment === plan.sentiment);
      const fresh = (rows: ListeningPost[]) => rows.find((v) => !spoken.has(v.text));
      const voice = fresh(pool) ?? fresh(voices) ?? voices[index % Math.max(voices.length, 1)];
      if (voice) spoken.add(voice.text);
      const jitter = Math.floor(stableFraction(id) * 30);
      const receivedMs = plan.minutesAgo !== undefined
        ? DEMO_NOW_MS - (plan.minutesAgo + jitter) * 60_000
        : Date.parse(atTime(addDays(TODAY, plan.day ?? 0), `${padded(plan.hour ?? 9)}:${padded(jitter)}`));
      const assignee = plan.assignee === undefined ? undefined : managers[plan.assignee] ?? managers[0];
      const replied = plan.replyAfter !== undefined;
      items.push({
        id,
        accountId: account.id,
        brandId: account.brandId,
        brandIds: account.brandIds,
        businessUnitIds: account.businessUnitIds,
        regionId: voice?.regionId ?? db.regions[0].id,
        channelId: account.channelId,
        kind: plan.kind,
        handle: fictionalHandle(items.length),
        text: voice?.text ?? `Is there an update from ${brandName} on this?`,
        sentiment: voice?.sentiment ?? plan.sentiment,
        personaId: voice?.personaId ?? '',
        receivedAt: iso(receivedMs),
        assignedTo: assignee?.id ?? '',
        targetMinutes: DEFAULT_RESPONSE_TARGET_MINUTES,
        clockOffsetMinutes: 0,
        repliedAt: replied ? iso(receivedMs + ((plan.replyAfter ?? 0) + jitter) * 60_000) : undefined,
        replyText: replied ? `Thanks for getting in touch. The ${brandName} team has picked this up.` : '',
        repliedBy: replied ? assignee?.id ?? '' : '',
        escalationId: '',
        escalatedAt: '',
        escalationNote: '',
      });
    });
  }
  return items;
}

function buildSegments(db: SeedDB, edb: EnterpriseDB, market: BrandMarketSeed): CommunitySegment[] {
  const segments: CommunitySegment[] = [];
  for (const brand of db.brands) {
    const model = businessModelOf(brand.id, edb);
    /* SOC-007: a persona the data set ties to brands is a segment of those brands only. */
    const serves = (id: string) => db.customerPersonas.find((p) => p.id === id)?.servesBrandIds;
    const own = (id: string) => !serves(id) || (serves(id) ?? []).includes(brand.id);
    for (const persona of market.personas.filter((p) => (model === 'mixed' || p.businessModel === model) && own(p.id))) {
      const key = `${brand.id}|${persona.id}`;
      segments.push({
        id: `SCS-${String(segments.length + 1).padStart(3, '0')}`,
        brandId: brand.id,
        personaId: persona.id,
        channelIds: channelsForModel(persona.businessModel).map((c) => c.id),
        members: 800 + Math.floor(stableFraction(key) * 24_000),
        activeShare: 0.08 + stableFraction(`${key}|active`) * 0.3,
      });
    }
  }
  return segments;
}

const cache = new Map<DemoPackId, SocialSeed>();

export function getSocialSeed(pack: DemoPackId = activeDemoPackId()): SocialSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const market = getBrandMarketSeed(pack);
  const listening = getListeningSeed(pack);
  const accounts = buildAccounts(db, edb, listening);
  const built: SocialSeed = {
    accounts,
    posts: buildPosts(db, accounts, pack, market),
    inbox: buildInbox(db, edb, accounts, listening),
    segments: buildSegments(db, edb, market),
    workingHours: [{ id: WORKING_HOURS_ID, excludeOutOfHours: true, startHour: 9, endHour: 18, days: [1, 2, 3, 4, 5] }],
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the module. Empty means healthy. */
export function assertSocialLinks(seed: SocialSeed, db: SeedDB, assets: readonly Pick<ManagedAsset, 'id'>[]): string[] {
  const problems: string[] = [];
  const has = (rows: readonly { id: string }[], id: string) => rows.some((row) => row.id === id);
  for (const account of seed.accounts) if (!has(db.brands, account.brandId)) problems.push(`${account.id} -> brand`);
  for (const post of seed.posts) {
    if (!has(seed.accounts, post.accountId)) problems.push(`${post.id} -> account`);
    if (post.campaignId && !has(db.campaigns, post.campaignId)) problems.push(`${post.id} -> campaign`);
    if (!has(db.regions, post.regionId)) problems.push(`${post.id} -> region`);
    for (const id of post.assetIds) if (!has(assets, id)) problems.push(`${post.id} -> asset ${id}`);
  }
  for (const item of seed.inbox) {
    if (!has(seed.accounts, item.accountId)) problems.push(`${item.id} -> account`);
    if (item.assignedTo && !has(db.stakeholders, item.assignedTo)) problems.push(`${item.id} -> assignee`);
    if (item.personaId && !has(db.customerPersonas, item.personaId)) problems.push(`${item.id} -> persona`);
  }
  for (const segment of seed.segments) {
    if (!has(db.brands, segment.brandId)) problems.push(`${segment.id} -> brand`);
    if (!has(db.customerPersonas, segment.personaId)) problems.push(`${segment.id} -> persona`);
  }
  return problems;
}
