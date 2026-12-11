/**
 * FR-X4.01. What each module's own rules actually grant, role by role, with an actor
 * who holds every brand and owns nothing. The role matrix in src/lib/roleMatrix.ts must
 * equal this wherever the role can open the page: it may not claim a right the page
 * refuses, or refuse one the page grants. Rights that rest on owning one record, such as
 * a channel lead on their own channel, are per-record, so the role column cannot show them.
 *
 * Rules still private to a page are read from its source, as locale-pinning does.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as accounts from '@/data/enterprise/accounts';
import * as adtech from '@/data/enterprise/adtech';
import * as agencies from '@/data/enterprise/agencies';
import * as ai from '@/data/enterprise/aiContext';
import * as gov from '@/data/enterprise/approvalGov';
import * as arch from '@/data/enterprise/architecture';
import * as attribution from '@/data/enterprise/attribution';
import * as budgetBook from '@/data/enterprise/budgetBook';
import * as automation from '@/data/enterprise/automation';
import * as channels from '@/data/enterprise/channels';
import * as commerce from '@/data/enterprise/commerce';
import * as connectors from '@/data/enterprise/connectors';
import * as creative from '@/data/enterprise/creative';
import * as crisis from '@/data/enterprise/crisis';
import * as customers from '@/data/enterprise/customers';
import * as dam from '@/data/enterprise/dam';
import * as dxp from '@/data/enterprise/dxp';
import * as events from '@/data/enterprise/events';
import * as execution from '@/data/enterprise/execution';
import * as experiments from '@/data/enterprise/experiments';
import * as finance from '@/data/enterprise/finance';
import * as guardrails from '@/data/enterprise/guardrails';
import * as integrations from '@/data/enterprise/integrations';
import * as journeyLifecycle from '@/data/enterprise/journeyLifecycle';
import * as learning from '@/data/enterprise/learning';
import * as listening from '@/data/enterprise/listening';
import * as localization from '@/data/enterprise/localization';
import * as market from '@/data/enterprise/market';
import * as orchestration from '@/data/enterprise/orchestration';
import * as people from '@/data/enterprise/people';
import * as personalization from '@/data/enterprise/personalization';
import * as personas from '@/data/enterprise/personas';
import * as planning from '@/data/enterprise/planning';
import * as pricing from '@/data/enterprise/priceChange';
import * as privacy from '@/data/enterprise/privacy';
import * as programs from '@/data/enterprise/programs';
import * as research from '@/data/enterprise/research';
import * as scorecard from '@/data/enterprise/scorecard';
import * as social from '@/data/enterprise/social';
import * as strategy from '@/data/enterprise/strategy';
import * as stp from '@/data/enterprise/stp';
import { ACCESS_OWNER_ROLE, HR_ROLE, SECURITY_ROLE, canRequestAccess } from '@/data/enterprise/accessReview';
import { ASSET_EDIT_ROLES } from '@/data/enterprise/assetRegister';
import { getPackDB } from '@/data/seed';
import { CHANNEL_PUSH_ROLES } from '@/data/selectors/channelPush';
import type { AppRole } from '@/data/types';
import { DEMO_PACKS, type DemoPackId } from '@/lib/demoPack';
import { PROMOTE_ROLES } from '@/lib/ideaPromotion';
import { isConfigOnly } from '@/lib/configOnly';
import { isNewOrgRole, orgRoleHas, withOrgRights, type RightCode } from '@/lib/orgRoles';
import { APP_ROLES, ON_GROUND_ROLES, type NavKey } from '@/lib/rbac';
import { CAMPAIGN_WRITE_ROLES } from '@/lib/campaignRules';
import { CAMPAIGN_CREATE_ROLES } from '@/lib/campaignCreate';

type Rule = (role: AppRole) => boolean;
/** The matrix reads create, edit and approve. The structure's table also has S, P and M. */
export type ModuleRules = Partial<Record<NavKey, { create?: Rule; edit?: Rule; approve?: Rule; submit?: Rule; publish?: Rule; configure?: Rule }>>;

const B = 'BRD-001';
const CHANNEL_KIND_VALUES = [...channels.CHANNEL_KINDS.map((k) => k.value), 'CUSTOM'];
const HELD = [B];
const any = (...rules: Rule[]): Rule => (role) => rules.some((rule) => rule(role));
const among = (roles: readonly AppRole[]): Rule => (role) => roles.includes(role);
/** M is configuration, which the matrix shows apart from edit, so this hides it from edit. */
const notConfig = (navKey: NavKey, rule: Rule): Rule => (role) => rule(role) && !orgRoleHas(role, navKey, 'M');
/**
 * XC-020. A rule a config-only role shares with a business role (the CRM admin's scoring
 * approval) is that role's M, not its A. Used only where the shared list is configuration.
 */
const asConfig = (rule: Rule): Rule => (role) => isConfigOnly(role) && rule(role);
const asBusiness = (rule: Rule): Rule => (role) => !isConfigOnly(role) && rule(role);

/**
 * Roles declared as an array constant in a page's source. A list fed from the role table
 * reads `withOrgRights([...], "planning", "E")`, so that call is applied here as well.
 */
export function rolesInSource(file: string, constant: string): readonly AppRole[] {
  const source = readFileSync(join(process.cwd(), 'src', file), 'utf8');
  const found = new RegExp(`const ${constant}[^=]*=\\s*(withOrgRights(?:<\\w+>)?\\()?\\[([\\s\\S]*?)\\]([^;]*)`).exec(source);
  if (!found) throw new Error(`${constant} not found in ${file}`);
  const roles = [...found[2].matchAll(/"([^"]+)"/g)].map((m) => m[1] as AppRole);
  if (!found[1]) return roles;
  const [navKey, ...codes] = [...found[3].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  return withOrgRights(roles, navKey, ...(codes as RightCode[]));
}
const page = (file: string, constant: string): Rule => among(rolesInSource(file, constant));

/* XC-020: the Platform Admin reads content and communications, like any page it does not configure. */
const OFFICE_ROLES = APP_ROLES.filter((role) => !ON_GROUND_ROLES.includes(role) && !isNewOrgRole(role) && !isConfigOnly(role));

/** Anyone a workflow stage can land on, in any pack. */
const STAGE_ASSIGNEES = new Set(
  (Object.keys(DEMO_PACKS) as DemoPackId[]).flatMap((pack) => getPackDB(pack).workflowStages.map((s) => s.assigneeRole)),
);

/* CHAN-010: a paid social channel, so the Paid Media Manager's paid-lines edit right is read too. */
const owner = { ownerStakeholderId: '', kind: 'social' };
const briefActor = (role: AppRole) => ({ role, brandIds: HELD, agencyCampaignIds: null });
const actorOf = (role: AppRole) => ({ id: '', role, brandIds: HELD, agencyId: undefined, personId: null });

export const MODULE_RULES: ModuleRules = {
  accounts: {
    create: (r) => accounts.canEditAccount(r, { brandIds: HELD, ownerStakeholderId: '' }, { id: '', brandIds: HELD }),
    edit: (r) => accounts.canEditAccount(r, { brandIds: HELD, ownerStakeholderId: '' }, { id: '', brandIds: HELD }),
  },
  adtech: {
    create: (r) => adtech.canSetUpLine({ role: r, actorBrandIds: HELD }, B),
    edit: any(
      (r) => adtech.canSetUpLine({ role: r, actorBrandIds: HELD }, B),
      adtech.canSetBidRules,
      (r) => r === adtech.AGENCY_BUYER_ROLE,
      (r) => adtech.canEditControls({ role: r, actorBrandIds: HELD, agency: null }, { brandId: B, campaignId: '' }),
    ),
    approve: any(adtech.canDecideBudget, adtech.canReviewInvoices),
  },
  agencies: {
    create: among(agencies.AGENCY_EDIT_ROLES),
    edit: any(among(agencies.AGENCY_EDIT_ROLES), agencies.canEditContract),
    approve: (r) => agencies.canChangeStatus({ majorPartner: true }, r),
  },
  aicontext: {
    edit: notConfig('aicontext', any(ai.canEditSources, ai.canTriageFlags)),
    approve: any(ai.canApproveSources, ai.canReviewOutputs),
    configure: ai.canEditSources,
  },
  approvalgov: {
    create: gov.canSubmit,
    /* AGOV-004: of the Brand Manager role, the Head of Brand edits; the role column shows the role. */
    edit: among(gov.CHAIN_EDIT_ROLES),
  },
  architecture: {
    edit: any(arch.canEditArchitecture, arch.canSetNamingStatus),
    approve: any(arch.canApproveCard, arch.canApproveName),
  },
  attribution: {
    edit: any(attribution.canSetDefaultModel, attribution.canEditMmm, attribution.canPublishFigures),
    approve: any(attribution.canApproveRun, attribution.canValidateRun),
  },
  automation: {
    edit: notConfig('automation', any(automation.canEditTriggers, automation.canConfigureRouting, automation.canSetSla, automation.canLogResponse)),
    configure: any(automation.canEditTriggers, automation.canConfigureRouting, automation.canSetSla),
  },
  channels: {
    create: channels.canAddChannel,
    /* CHAN-002, CHAN-006, CHAN-012: the register is the CMO's and each owner's; a held brand's plan is its owners'. */
    edit: any((r) => channels.canEditChannel(r, owner, 'nobody'), (r) => channels.canEditLine(r, owner, 'nobody', B, HELD)),
    approve: any(channels.canApprove, channels.canReviewBudget),
  },
  commerce: {
    edit: any(commerce.canConfigureCatalogue, commerce.canMapEvents),
    /* Report R05: a marketplace price change outside its band is decided by the VP of Brand or the CMO. */
    approve: any(commerce.canReconcile, pricing.canDecidePriceChange),
    /* XC-020: a retailer feed retry is connector work, the Platform Admin's M. */
    configure: commerce.canMaintainFeeds,
  },
  /* Report R64: a price, pack or SKU change on the price list is raised and decided, never edited in place. */
  companydata: {
    create: pricing.canRaisePriceChange,
    approve: pricing.canDecidePriceChange,
  },
  connectors: {
    create: (r) => CHANNEL_KIND_VALUES.some((kind) => connectors.canAddSetup(r, { ...owner, kind }, 'nobody', B, HELD)),
    edit: (r) => CHANNEL_KIND_VALUES.some((kind) => connectors.canUploadResults(r, { ...owner, kind }, 'nobody', B, HELD)),
    approve: connectors.canReviewCost,
  },
  creative: {
    create: (r) => creative.canCreateBrief(briefActor(r)),
    edit: (r) => creative.canRunTests(briefActor(r), B) || creative.canCreateBrief(briefActor(r)),
    approve: (r) => creative.canApproveDecision(briefActor(r), B) || creative.canReviewClaims(briefActor(r), B),
    submit: (r) => creative.canSubmitBrief(briefActor(r), { brandId: B, stage: 'Draft' }),
  },
  customers: {
    edit: notConfig('customers', any(customers.canManageIdentity, customers.canManageAudiences, customers.canEditCustomerRecord)),
    configure: customers.canManageIdentity,
  },
  dam: {
    create: dam.canUpload,
    edit: any(dam.canManageTemplates, dam.canGenerateVariants, (r) => dam.canEditAsset(r, { brandId: B, status: 'Intake' }, HELD)),
    approve: any(dam.canDecideReview, (r) => dam.canApproveVariant(r, B, HELD)),
    submit: (r) => dam.canEditAsset(r, { brandId: B, status: 'Intake' }, HELD),
  },
  dxp: {
    create: dxp.canCreateEntries,
    edit: any(dxp.canEditEntries, dxp.canEditMetadata, dxp.canEditModels),
    approve: dxp.canApproveEntries,
    submit: dxp.canSubmitEntries,
  },
  /* EVT-001: New event, Edit event and the run of show. */
  events: {
    create: (r) => events.canWriteEvents(r),
    edit: (r) => events.canEditEvent(r, { brandIds: HELD }, { campaignId: 'CMP' }, B),
  },
  execution: {
    create: (r) => execution.canEditExecution({ role: r, agency: null }),
    edit: (r) => execution.canEditExecution({ role: r, agency: null }),
    approve: execution.canDecideExecution,
    submit: execution.canSubmitExecutionRequest,
  },
  experiments: {
    create: (r) => experiments.canRunTest(r, HELD, HELD),
    edit: (r) => experiments.canRunTest(r, HELD, HELD),
    approve: any(...(['design', 'reserve', 'enterprise'] as const).map((kind): Rule => (r) => experiments.canApprove(kind, r))),
  },
  finance: {
    edit: any((r) => finance.canEditBudgetLine(r, B, HELD), finance.canEditRules, (r) => finance.canEditForecast(r, B, HELD), finance.canRunReconciliation),
    approve: any(
      (r) => finance.canApproveBudgetLine(r, B, HELD),
      finance.canDecideTotal,
      finance.canSetAllocations,
      (r) => finance.canDecideMoveGate(r, 'Enterprise'),
      (r) => finance.canDecideMoveGate(r, 'CFO'),
    ),
  },
  guardrails: {
    create: any(guardrails.canProposeClaim, guardrails.canSubmitAsset),
    edit: any((r) => guardrails.canEditRule(r, B, HELD), guardrails.canEditStudy, guardrails.canSetWeights),
    approve: guardrails.canApproveClaim,
  },
  integrations: {
    create: notConfig('integrations', (r) => integrations.canRaiseChange(r, '', [])),
    edit: notConfig('integrations', integrations.canConfigure),
    approve: (r) => integrations.canReviewSecurity(r, { securityReviewedBy: undefined }),
    configure: integrations.canConfigure,
  },
  learning: {
    /* LRN-004: drafting a playbook is a create; approving a draft an approve. */
    create: any(learning.canWriteReview, learning.canWriteStopRecord, learning.canDraftPlaybookRole),
    edit: learning.canMaintainPlaybook,
    approve: any(learning.canApproveReview, learning.canApprovePlaybook),
  },
  listening: {
    create: (r) => listening.canEditListening(r, HELD, []),
    edit: any((r) => listening.canEditListening(r, HELD, []), listening.canRespondToEscalation),
  },
  localization: { edit: (r) => localization.canManage(actorOf(r), B) || r === localization.TRANSLATION_VENDOR_ROLE },
  market: {
    create: market.canEditAnalysis,
    edit: any(market.canEditMarket, market.canEditCompetitor),
    approve: any(market.canApproveSizing, market.canReviewSizing),
  },
  orchestration: { edit: orchestration.canEditJourneys, approve: orchestration.canReviewConsent },
  people: {
    /* PEOPLE-003: a functional head off the roster suggests targets but still raises roles, so its edit is raising a role. */
    edit: (r) => people.canRaiseRole(actorOf(r), B) || people.canEditLevels(actorOf(r), B) || people.canManageHiring(actorOf(r), B),
  },
  personalization: {
    edit: any((r) => personalization.canOperateVariants(r, B, HELD), personalization.canTuneBandit),
    /* XC-020: where a rule lands on the page is integration, the Platform Admin's M. */
    configure: personalization.canIntegrate,
  },
  personas: {
    edit: any(personas.canEditEvents, personas.canEditScoring),
    /* The CRM admin list is shared with lifecycle routing; the Platform Admin's part of it is M. */
    approve: asBusiness(personas.canApproveScoring),
    configure: asConfig(personas.canApproveScoring),
  },
  planning: {
    create: (r) => planning.planningRights(r).canCreate,
    edit: (r) => planning.planningRights(r).canEditPlan,
    /* PLAN-001: budget lines are finance's; a manager's A is a decision on a plan change. */
    approve: (r) => planning.planningRights(r).canApprovePlan || planning.planningRights(r).canApproveBudget || planning.planningRights(r).canApproveChange,
    submit: (r) => planning.planningRights(r).canSubmit,
  },
  privacy: {
    create: any(privacy.canCaptureConsent, privacy.canLogRequest),
    edit: privacy.canRunRetention,
    approve: privacy.canCloseRequest,
  },
  programs: {
    edit: (r) => programs.canEditProgram(r, B, HELD),
    approve: any(programs.canRecordDecision, (r) => programs.canDecideGate(r, 'CFO'), (r) => programs.canDecideGate(r, 'Enterprise')),
  },
  /* RES-001: research A is also the study setup approval the Market Research Analyst holds. */
  research: { create: research.canEditResearch, edit: research.canEditResearch, approve: any(research.canApproveResearch, research.canApproveStudySetup) },
  /* SCORE-008, XC-020: a pipeline retry is the Platform Admin's M; tiles and definitions are their owners'. */
  scorecard: { edit: any(scorecard.canEditDictionary, scorecard.canAuthorTiles), configure: scorecard.canRetryRefresh },
  social: {
    create: (r) => social.canDraftPost(actorOf(r), B),
    edit: (r) => social.canEditCalendar(actorOf(r), B) || social.canRespond(actorOf(r), B) || social.canDraftPost(actorOf(r), B),
    approve: (r) => social.canReviewDisclosure(actorOf(r), B) || social.canApprovePost(actorOf(r), B),
    submit: (r) => social.canDraftPost(actorOf(r), B),
    publish: (r) => social.canPublishPost(actorOf(r), B),
  },
  stp: {
    create: stp.canAddSegment,
    edit: any(stp.canRunScoring, (r) => stp.canEditPositioning(r, B, HELD)),
    approve: any((r) => stp.canApprovePositioning(r, B, HELD), stp.canApproveTargets),
  },
  /* Page-level rules. */
  campaigns: { create: among(CAMPAIGN_CREATE_ROLES), edit: among(CAMPAIGN_WRITE_ROLES) },
  ideas: { create: page('pages/IdeationHub.tsx', 'CAPTURE_ROLES'), approve: among(PROMOTE_ROLES) },
  /* ASSET-010: edit on the library is editing assets (the lifecycle buttons). Proposing a brand
     tone is narrower, the brand owners and the CMO only (GUIDELINE_EDIT_ROLES). */
  assets: { create: page('pages/AssetLibrary.tsx', 'UPLOAD_ROLES'), edit: among(ASSET_EDIT_ROLES) },
  audiences: { edit: page('pages/AudiencesPage.tsx', 'SUPPRESSION_EDITOR_ROLES') },
  /* BUDG-002: the rule the Budget page's Reforecast follows. */
  budget: { edit: budgetBook.canReforecast },
  /* JRN-002: a lifecycle role on the journeys it owns; JRN-001: a channel owner's push. */
  journeys: {
    create: any(journeyLifecycle.mayRunJourneys, among(CHANNEL_PUSH_ROLES)),
    edit: any(journeyLifecycle.mayRunJourneys, among(CHANNEL_PUSH_ROLES)),
  },
  governance: { create: crisis.canOfferDeclare },
  pr: { edit: page('pages/PRMediaPage.tsx', 'PR_EDIT_ROLES') },
  rulebook: { edit: page('pages/RulebookPage.tsx', 'RESCAN_ROLES') },
  strategy: { edit: strategy.canEditGoals, approve: strategy.canApproveGoals },
  admin: { edit: among(['Platform Admin']) },
  /* These two pages grant the desk roles anything they can open. The on-ground roles
     are held back by `canDo` on the page itself. */
  content: { edit: among(withOrgRights(OFFICE_ROLES, 'content', 'E')) },
  /* COMM-003: a structure role with the communications C right (the PR Lead) creates too. */
  communications: { create: (role) => among(OFFICE_ROLES)(role) || (isNewOrgRole(role) && orgRoleHas(role, 'communications', 'C')), edit: page('pages/CommunicationDetail.tsx', 'EDIT_ANY_ROLES') },
  approvals: { approve: any((r) => STAGE_ASSIGNEES.has(r), gov.canDecideQueue) },
  access: {
    create: canRequestAccess,
    edit: (r) => r === ACCESS_OWNER_ROLE,
    approve: (r) => r === HR_ROLE || r === SECURITY_ROLE,
  },
};
