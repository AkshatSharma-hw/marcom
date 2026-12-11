/** The module's shared reads and rights, built once and handed to each tab. */

import { useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import {
  BRAND_COLLECTIONS, getBrandMarketSeed, isSelectableClaim,
  type PersonaProfile, type TargetSegment,
} from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ManagedAsset } from "@/data/enterprise/channelCreative";
import {
  CLAIM_HOLDS_COLLECTION, claimWithdrawalImpact, planClaimWithdrawal, type ClaimHold, type WithdrawalImpact,
} from "@/data/enterprise/claimWithdrawal";
import { BRIEF_COLLECTIONS, getCreativeSeed, type CreativeBrief } from "@/data/enterprise/creative";
import { SOCIAL_COLLECTIONS, getSocialSeed, type SocialPost } from "@/data/enterprise/social";
import {
  CLAIM_ROUTE_TEXT, applicabilityChangeBlock, claimChangeRequest, claimStepLabel, renewalRequestBlock,
} from "@/data/enterprise/guardrailRequests";
import { getSeedDB } from "@/data/seed";
import type { ChannelExecution, Communication, Content } from "@/data/types";
import { nextId, useCollection } from "@/store/DataStore";
import {
  BLANK_ASSET_CLAIMS, GUARDRAILS_COLLECTIONS, assetInScope, canApproveClaim, canChangeClaim, canEditRule, canEditStudy, canManageClaims,
  canProposeClaim, canSetWeights, canSubmitAsset, checkAsset, claimInScope, getGuardrailsSeed, inBrandScope,
  proofDocumentOf, scopedBrandIds,
  type AssetCheckContext, type AssetClaimsInput, type AssetClaimsRecord, type ClaimRecord, type GuardrailScope,
  type RuleRecord,
} from "@/data/enterprise/guardrails";
import { scopeText, type DraftErrors } from "@/data/enterprise/programs";
import { getResearchSeed } from "@/data/enterprise/research";
import type { GovernedTileView } from "@/data/enterprise/scorecard";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { fmtDate } from "@/lib/format";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { useBrandHealth } from "./useBrandHealth";
import { useClaimRequests } from "./useClaimRequests";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);

export function useGuardrailsEnv() {
  const market = getBrandMarketSeed();
  const seed = getGuardrailsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<GuardrailScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  /* WF-003: the library and the requests, decided and told through one place. */
  const claimFlow = useClaimRequests();
  const { claims, requests } = claimFlow;
  const rules = useHeldCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules);
  const segments = useHeldCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, market.targetSegments);
  const personas = useHeldCollection<PersonaProfile>(BRAND_COLLECTIONS.personas, market.personas);
  const assetClaims = useHeldCollection<AssetClaimsRecord>(GUARDRAILS_COLLECTIONS.assetClaims, seed.assetClaims);
  const health = useBrandHealth();
  /* GRD-007 and CONT-010: what a withdrawal reaches. Same collection ids as the pages that own them. */
  const briefs = useHeldCollection<CreativeBrief>(BRIEF_COLLECTIONS.briefs, getCreativeSeed().briefs);
  const contents = useHeldCollection<Content>("contents", getSeedDB().contents);
  const communications = useHeldCollection<Communication>("communications", getSeedDB().communications);
  const executions = useHeldCollection<ChannelExecution>("channelExecutions", getSeedDB().channelExecutions);
  const registerAssets = useHeldCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets);
  /* R48: posts whose copy repeats a withdrawn claim are held too. */
  const posts = useHeldCollection<SocialPost>(SOCIAL_COLLECTIONS.posts, getSocialSeed().posts);
  /* Not held: holds reach people whatever they hold. */
  const holds = useCollection<ClaimHold>(CLAIM_HOLDS_COLLECTION, []);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? db.stakeholders[0].id;
  const myBrandIds = useMemo(() => me?.brandIds ?? [], [me]);
  const allowed = useMemo(() => scopedBrandIds(scope, db.campaigns), [scope, db.campaigns]);

  const brandName = (id: string) => (id ? (brandLabel(db.brands, id)) : "Corporate");
  const marketName = (id: string) => db.regions.find((r) => r.id === id)?.name ?? id;
  const marketCode = (id: string) => db.regions.find((r) => r.id === id)?.code ?? id;
  const personaName = (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id;
  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const productName = (id: string) => edb.products.find((p) => p.id === id)?.name ?? id;
  const segmentName = (id: string) => segments.records.find((s) => s.id === id)?.name ?? id;

  /* SC-06: a persona carries a business model, so a B2C brand offers only B2C personas. */
  const personaOptionsFor = (id: string) => {
    const model = id ? businessModelOf(id, edb) : "mixed";
    return personas.records
      .filter((p) => model === "mixed" || p.businessModel === model)
      .map((p) => ({ value: p.id, label: `${personaName(p.id)} (${p.businessModel})` }));
  };
  const marketOptions = db.regions.map((r) => ({ value: r.id, label: r.name }));

  const overlayFor = (assetId: string): AssetClaimsRecord | undefined =>
    assetClaims.records.find((o) => o.id === assetId);
  const checkContext: AssetCheckContext = { rules: rules.records, claims: claims.records, marketName, personaName };

  const scopedRules = rules.records.filter((r) => inBrandScope(r.brandId, allowed));
  const scopedClaims = claims.records.filter((c) => claimInScope(c, allowed, regionId));
  const scopedRequests = requests.records.filter((r) => claimInScope(r, allowed, regionId));
  const scopedAssets = db.assets.filter((a) => assetInScope(a, overlayFor(a.id), allowed, regionId));
  const checkOf = (asset: { id: string; brandId: string }, draft?: AssetClaimsInput) =>
    checkAsset(asset, draft ?? overlayFor(asset.id) ?? BLANK_ASSET_CLAIMS, checkContext);

  const withdrawalRecords = {
    rules: rules.records,
    briefs: briefs.records,
    contents: contents.records,
    communications: communications.records,
    assets: [...registerAssets.records, ...assetClaims.records],
    posts: posts.records,
  };
  /** Everything carrying the claim, as the withdraw confirm lists it. */
  const withdrawalImpact = (claimId: string): WithdrawalImpact =>
    claimWithdrawalImpact(claimId, withdrawalRecords, claims.records.find((c) => c.id === claimId)?.wording ?? "");

  /** GRD-007. Null once withdrawn and everything carrying the claim is held. Otherwise why not. */
  const withdrawClaim = (claim: ClaimRecord, reason: string): string | null => {
    const plan = planClaimWithdrawal(claim, {
      reason,
      actor: { id: actorId, role },
      actorLabel: claimStepLabel(role),
      at: DEMO_NOW_ISO,
      records: { ...withdrawalRecords, executions: executions.records, people: db.stakeholders },
    });
    if (plan.ok === false) return plan.error;
    claims.updateIn(claim.id, plan.claimPatch);
    for (const { id, patch } of plan.briefPatches) briefs.updateIn(id, patch);
    for (const { id, patch } of plan.contentPatches) contents.updateIn(id, patch);
    for (const { id, patch } of plan.communicationPatches) communications.updateIn(id, patch);
    for (const id of plan.executionIds) executions.updateIn(id, { status: "draft", updatedAt: DEMO_NOW_ISO });
    /* R48: approved assets listing the claim and live posts repeating it are held. */
    for (const { id, patch } of plan.assetPatches) registerAssets.updateIn(id, patch);
    for (const { id, patch } of plan.postPatches) posts.updateIn(id, patch);
    /* A claim withdrawn, renewed and withdrawn again replaces its earlier hold and notice. */
    for (const hold of plan.holds) {
      if (holds.records.some((h) => h.id === hold.id)) holds.updateIn(hold.id, hold);
      else holds.createIn(hold);
    }
    claimFlow.notify(plan.notices);
    return null;
  };

  /**
   * R15 and R47. Where a claim applies, and a renewal, change only through the signers: each
   * raises a request on the claim route. Returns the new request id, or why it was refused.
   */
  const raiseChange = (
    claim: ClaimRecord,
    kind: "Applicability" | "Renewal",
    change: { markets?: string[]; personaIds?: string[]; expiresOn?: string; reason?: string },
  ): { ok: true; id: string } | { ok: false; error: string } => {
    const actor = { id: actorId, role, brandIds: myBrandIds };
    const blocked = kind === "Renewal"
      ? renewalRequestBlock(claim, { expiresOn: change.expiresOn ?? "", reason: change.reason ?? "" }, actor, requests.records)
      : applicabilityChangeBlock(claim, { markets: change.markets ?? [], personaIds: change.personaIds ?? [] }, actor, requests.records);
    if (blocked) return { ok: false, error: blocked };
    const id = nextId(requests.records, "CRQ-");
    claimFlow.raise({ ...claimChangeRequest(claim, kind, change, actor, edb), id });
    return { ok: true, id };
  };

  /* GRD-014: the proof as a signer reads it on this page, never by navigating away. */
  const insights = getResearchSeed().insights;
  const proofOf = (link: string, sourceRef?: string) => proofDocumentOf(link, { insights, assets: db.assets, sourceRef });
  /** Who attached a library claim's proof: the person who raised the request that made it. */
  const proofAttachedBy = (claimId: string): string | null => {
    const raisedBy = requests.records.find((r) => r.claimId === claimId)?.requestedByStakeholderId;
    return raisedBy ? personName(raisedBy) : null;
  };

  const waiting = scopedRequests.filter((r) => r.status === "In review").length;
  const flagged = scopedAssets.filter((a) => checkOf(a).length > 0).length;
  const base = {
    trend: null,
    confidence: "Modelled",
    status: "No target",
    periodLabel: `As of ${fmtDate(TODAY)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    stale: false,
  } as const;
  const tiles: GovernedTileView[] = [
    {
      ...base,
      name: "Claims in use",
      definition: "Claims an asset form can select today: approved and not past their expiry date.",
      unitLabel: "claims",
      valueText: String(scopedClaims.filter((c) => isSelectableClaim(c)).length),
      sourceLabel: "Seeded claim library",
    },
    {
      ...base,
      name: "Claims in review",
      definition: `In review: requests waiting on a signature. Each needs ${CLAIM_ROUTE_TEXT}.`,
      unitLabel: "requests",
      valueText: String(waiting),
      sourceLabel: "Seeded claim requests",
    },
    {
      ...base,
      name: "Assets with conflicts",
      definition: "Assets whose claims, citations, usage tags or text conflict with the rules. These cannot take the fast track.",
      unitLabel: "assets",
      valueText: String(flagged),
      sourceLabel: "Seeded asset overlay",
    },
  ];

  return {
    edb, db, role, scope, me, actorId, myBrandIds, allowed,
    claims, rules, segments, personas, assetClaims, requests, health,
    scopeLabel: scopeText(scope, db),
    scopedRules, scopedClaims, scopedRequests, scopedAssets, tiles,
    overlayFor, checkOf, personaOptionsFor, marketOptions, withdrawalImpact, withdrawClaim, proofOf, proofAttachedBy,
    raiseClaim: claimFlow.raise,
    raiseChange,
    notify: claimFlow.notify,
    decideClaim: claimFlow.decide,
    brandName, marketName, marketCode, personaName, personName, productName, segmentName,
    canEditRuleFor: (id: string) => canEditRule(role, id, myBrandIds),
    canEditAnyRule: db.brands.some((b) => canEditRule(role, b.id, myBrandIds)),
    canPropose: canProposeClaim(role),
    canApprove: canApproveClaim(role),
    canManageClaims: canManageClaims(role),
    canChange: (claim: ClaimRecord) => canChangeClaim(role, claim, myBrandIds),
    canSubmit: canSubmitAsset(role),
    canEditStudies: canEditStudy(role),
    canSetIndexWeights: canSetWeights(role),
  };
}

export type GuardrailsEnv = ReturnType<typeof useGuardrailsEnv>;
