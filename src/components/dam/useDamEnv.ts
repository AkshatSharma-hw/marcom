/** The module's shared reads, rights and writes, built once and handed to each tab. */

import { useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type PersonaProfile } from "@/data/enterprise/brandMarket";
import {
  CREATIVE_COLLECTIONS, corporateAssetLabel, getChannelCreativeSeed, pickableAssets, selectableChannels, type ChannelRegisterEntry,
} from "@/data/enterprise/channelCreative";
import {
  DAM_COLLECTIONS, FULL_REVIEW_TILE_DEFINITION, TEMPLATE_OWNER_ROLE, applyChange, brandApproverOf, assetStage, applyOwnerDecision, assetCheckInput, assetFromDraft, assetInDamScope, buildUsageIndex,
  campaignsUsing, canApproveVariant, canDecideReview, canEditAsset, canEditTemplate, canGenerateVariants,
  canManageTemplates, canRequestRetirement, canRetireAsset, canShareAsset, damManagerOf, canUpload, changedKeys, contentFromDraft, contentOf, decideAssetReview, describeChange, reviewDecisionBlock,
  firstVersion, generateVariants, getDamSeed, libraryFor, nextIds, ownerDecisionBlock, refitVariant,
  requestRetirement, retireBlock, reviewApprovalBlock, rightsLapseHolds, retirementNotices, rollBack, seesLapsedAssets, submitAsset, templateFromDraft, viewOfAsset, visibleToActor,
  POS_DESIGNER_ROLE, brandAssetChannelKinds, isStoreDisplay, seesStoreDisplayOnly, storeDisplayScopeLabel,
  type AssetDraft, type AssetReview, type AssetVariant, type AssetVersion, type AssetView, type DamAsset, type ReviewOutcome,
  type RetirementCandidate, type RetirementReason, type RetirementRecord, type TemplateDraft, type VariantTemplate,
  type VariantTexts,
} from "@/data/enterprise/dam";
import {
  GUARDRAILS_COLLECTIONS, getGuardrailsSeed, scopedBrandIds,
  type AssetCheckContext, type AssetClaimsRecord, type ClaimRecord, type GuardrailScope, type RuleRecord,
} from "@/data/enterprise/guardrails";
import { scopeText, type DraftErrors } from "@/data/enterprise/programs";
import type { GovernedTileView } from "@/data/enterprise/scorecard";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { libraryStatusOf, nextAssetId, reviewDueAt, reviewWaitsOn } from "@/data/enterprise/assetRegister";
import { BRIEF_COLLECTIONS, getCreativeSeed, type CreativeAsset, type CreativeBrief } from "@/data/enterprise/creative";
import { ASSET_RETIRE_ASK_PREFIX, approvalRequestNotice, retirementRequestNotice, reviewDecisionNotices } from "@/data/enterprise/assetNotices";
import { incidentLeadIdOf } from "@/data/enterprise/crisis";
import { legalHoldOf, sharedAcrossBrands } from "@/data/enterprise/assetHold";
import { SOCIAL_COLLECTIONS, getSocialSeed, postsUsingAsset, type SocialAccount, type SocialPost } from "@/data/enterprise/social";
import { getSeedDB } from "@/data/seed";
import type { Asset, Content, Notification } from "@/data/types";
import { CLAIM_HOLDS_COLLECTION, type ClaimHold } from "@/data/enterprise/claimWithdrawal";
import { useCollection } from "@/store/DataStore";
import { canOverrideObject } from "@/data/enterprise/accessOwnerScope";
import { useAccessView, useLiveDB, useHeldCollection, useHeldSeed, useWholeLiveDB } from "@/data/useLiveDB";
import { fmtDate } from "@/lib/format";
import { canReachPath, useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);

export function useDamEnv() {
  const market = getBrandMarketSeed();
  const creative = getChannelCreativeSeed();
  const seed = getDamSeed();
  const guardrails = getGuardrailsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<GuardrailScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const assets = useHeldCollection<DamAsset>(CREATIVE_COLLECTIONS.assets, creative.assets);
  /* ASSET-006: the library card of each asset, written with the register row and under its id. */
  const cards = useHeldCollection<Asset>("assets", getSeedDB().assets);
  /* Ids are taken over every row of both, including rows this reader cannot see. */
  const wholeCards = useCollection<Asset>("assets", getSeedDB().assets).records;
  const wholeRegister = useCollection<DamAsset>(CREATIVE_COLLECTIONS.assets, creative.assets).records;
  const channels = useHeldCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, creative.channels);
  const versions = useHeldCollection<AssetVersion>(DAM_COLLECTIONS.versions, seed.versions);
  const reviews = useHeldCollection<AssetReview>(DAM_COLLECTIONS.reviews, seed.reviews);
  const templates = useHeldCollection<VariantTemplate>(DAM_COLLECTIONS.templates, seed.templates);
  const variants = useHeldCollection<AssetVariant>(DAM_COLLECTIONS.variants, seed.variants);
  const retirements = useHeldCollection<RetirementRecord>(DAM_COLLECTIONS.retirements, seed.retirements);
  const claims = useHeldCollection<ClaimRecord>(BRAND_COLLECTIONS.claims, market.claims);
  const rules = useHeldCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules);
  const personas = useHeldCollection<PersonaProfile>(BRAND_COLLECTIONS.personas, market.personas);
  const overlays = useHeldCollection<AssetClaimsRecord>(GUARDRAILS_COLLECTIONS.assetClaims, guardrails.assetClaims);
  /* SOC-014: the social posts that carry an asset, read whole so retiring names every one. */
  const socialSeed = getSocialSeed();
  const posts = useCollection<SocialPost>(SOCIAL_COLLECTIONS.posts, socialSeed.posts).records;
  const socialAccounts = useCollection<SocialAccount>(SOCIAL_COLLECTIONS.accounts, socialSeed.accounts).records;
  /* Bell items are written whole: a held collection would read a hidden row as missing. */
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  /* R54: live content embedding an asset whose rights ended is held, as a withdrawn claim's is. */
  const contents = useCollection<Content>("contents", getSeedDB().contents);
  const holds = useCollection<ClaimHold>(CLAIM_HOLDS_COLLECTION, []);
  /* ASSET-009: a hold is read off every incident, including one on a region this reader does not hold. */
  const wholeDb = useWholeLiveDB();
  const incidents = wholeDb.crisisIncidents;
  const allPersonas = wholeDb.customerPersonas;

  /* The signed-in person, so one of two Brand Managers acts as themselves (WF-004). */
  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? db.stakeholders[0].id;
  const myBrandIds = useMemo(() => me?.brandIds ?? [], [me]);
  const holdsEnterprise = useAccessView().brandIds === null;
  const allowed = useMemo(() => scopedBrandIds(scope, db.campaigns), [scope, db.campaigns]);
  const usage = useMemo(
    () => buildUsageIndex({ contentVersions: db.contentVersions, contents: db.contents }),
    [db.contentVersions, db.contents],
  );

  const brandName = (id: string) => (id ? (brandLabel(db.brands, id)) : "Corporate");
  /** ASSET-007: who owns an asset, as a reader says it: "Meridian, corporate" or the brand. */
  const assetOwnerName = (asset: { id: string; brandId: string }) => corporateAssetLabel(asset.id) ?? brandName(asset.brandId);
  const marketName = (id: string) => db.regions.find((r) => r.id === id)?.name ?? id;
  const marketCode = (id: string) => db.regions.find((r) => r.id === id)?.code ?? id;
  /* DAM-005: personas are tagged by name for everyone, including a role whose own view holds no persona record. */
  const personaName = (id: string) => (db.customerPersonas.find((p) => p.id === id) ?? allPersonas.find((p) => p.id === id))?.name ?? id;
  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const roleOfPerson = (id: string) => db.stakeholders.find((s) => s.id === id)?.role;
  const campaignName = (id: string) => db.campaigns.find((c) => c.id === id)?.name ?? id;
  const modelOf = (id: string) => (id ? businessModelOf(id, edb) : "mixed");

  /* SC-09: a brand is offered only the channels it may use, once and by kind. */
  const channelOptionsFor = (id: string) => {
    const offered = selectableChannels(channels.records, modelOf(id));
    return [...new Map(offered.map((c) => [c.kind, c.name])).entries()].map(([value, label]) => ({ value, label }));
  };
  const channelName = (kind: string) => channels.records.find((c) => c.kind === kind)?.name ?? kind;
  /* DAM-005: the upload and edit form offer the brand's own channels where the company lists them. */
  const assetChannelOptionsFor = (id: string) => {
    const listed = brandAssetChannelKinds(id);
    const offered = channelOptionsFor(id);
    return listed ? offered.filter((o) => listed.includes(o.value)) : offered;
  };

  /* SC-06: a persona carries a business model, so a B2C brand offers only B2C personas. */
  /* DAM-005: tagged by name, and only the personas the brand serves (a dishwash asset offers no haircare persona). */
  const servesBrand = (personaId: string, id: string) => {
    const serves = allPersonas.find((p) => p.id === personaId)?.servesBrandIds;
    return !id || !serves || serves.length === 0 || serves.includes(id);
  };
  const personaOptionsFor = (id: string) => {
    const model = modelOf(id);
    return personas.records
      .filter((p) => (model === "mixed" || p.businessModel === model) && servesBrand(p.id, id))
      .map((p) => ({ value: p.id, label: personaName(p.id) }));
  };
  const marketOptions = db.regions.map((r) => ({ value: r.id, label: r.name }));
  const brandOptions = db.brands.filter((b) => myBrandIds.includes(b.id)).map((b) => ({ value: b.id, label: b.name }));
  const defaultBrandId = brandId && myBrandIds.includes(brandId) ? brandId : (brandOptions[0]?.value ?? "");

  const views = assets.records.map((asset) =>
    viewOfAsset(asset, { seedAssets: db.assets, modelOf, reviews: reviews.records }),
  );
  /** ASSET-009. The legal hold on an asset, read the same way on both asset pages. */
  const holdOf = (assetId: string) => legalHoldOf(assetId, incidents);
  /* SC-04 first, then the scope switcher, then what this role may see of what is left. An
     asset on legal hold is shared with no other brand while it is held (ASSET-009). */
  /* DAM-008: the POS designer and the Visual Merchandiser work on store-display pieces in
     their own market, so their view holds only those. */
  const storeDisplayOnly = seesStoreDisplayOnly(role);
  /* DAM-008: the person's market, where this company has it (a demo pack's seat may sit in a region of another pack). */
  const homeMarket = storeDisplayOnly && db.regions.some((r) => r.id === me?.regionId) ? me?.regionId : undefined;
  /** DAM-008: whether an asset is in this role's store-display view; true for every other role.
      U-35: the person's own upload stays in view, so it does not vanish before it is cataloged. */
  const inStoreDisplayView = (a: Pick<DamAsset, "storeDisplay" | "kind" | "markets"> & { uploadedByStakeholderId?: string }) =>
    !storeDisplayOnly ||
    (actorId !== "" && a.uploadedByStakeholderId === actorId) ||
    (isStoreDisplay(a) && (!homeMarket || a.markets.length === 0 || a.markets.includes(homeMarket)));
  const reachable = views.filter(
    (a) =>
      visibleToActor({ ...a, shared: sharedAcrossBrands(a, incidents, actorId) }, myBrandIds) &&
      assetInDamScope(a, allowed, regionId) &&
      inStoreDisplayView(a),
  );
  const { shown: scopedAssets, hiddenLapsed } = libraryFor(role, reachable);
  const scopedIds = new Set(scopedAssets.map((a) => a.id));
  const viewOf = (id: string): AssetView | undefined => views.find((a) => a.id === id);
  const inView = (id: string): AssetView | undefined => scopedAssets.find((a) => a.id === id);

  const scopedReviews = reviews.records.filter((r) => scopedIds.has(r.assetId));
  const scopedVariants = variants.records.filter((v) => scopedIds.has(v.masterAssetId));
  /* A campaign owner answers for their campaign even when the asset is outside their brands. */
  const scopedRetirements = retirements.records.filter(
    (r) => scopedIds.has(r.assetId) || r.confirmations.some((c) => c.ownerStakeholderId === actorId),
  );
  const scopedTemplates = templates.records.filter(
    (t) => t.brandId === "" || (myBrandIds.includes(t.brandId) && (!allowed || allowed.has(t.brandId))),
  );

  const overlayFor = (assetId: string) => overlays.records.find((o) => o.id === assetId);
  const checkContext: AssetCheckContext = { rules: rules.records, claims: claims.records, marketName, personaName };
  const checkInputOf = (asset: DamAsset) => assetCheckInput(asset, overlayFor(asset.id));
  const campaignsOf = (assetId: string) => campaignsUsing(assetId, usage, db.campaigns);
  /** SOC-014: the posts not yet out that carry this asset. */
  const postsOf = (assetId: string) => postsUsingAsset(posts, socialAccounts, assetId);
  const ownerCanOpenPage = (stakeholderId: string) => {
    const owner = roleOfPerson(stakeholderId);
    return owner ? canReachPath(owner, "/dam") : false;
  };

  /* ---- Writes. Each rule was checked in `dam.ts`; these only store the result. ---- */

  /**
   * ASSET-006. One upload path for both pages: the register row and the library card,
   * under the one next id. `card` carries what only the library records.
   */
  const upload = (
    draft: AssetDraft,
    card: { uploadedByAgencyId?: string; status?: DamAsset["status"] } = {},
  ): string => {
    const record = { ...assetFromDraft(draft, actorId), ...(card.status ? { status: card.status } : {}) };
    const id = assets.createIn({ ...record, id: nextAssetId(wholeCards, wholeRegister) }, "AST-");
    if (!id) return id;
    versions.createIn(firstVersion(id, record, actorId));
    cards.createIn({
      id,
      filename: record.name,
      mediaType: draft.mediaType,
      brandId: draft.brandId,
      status: libraryStatusOf(assetStage({ ...record, id }, reviews.records), false) as Asset["status"],
      ...(draft.expiryDate ? { rightsExpiry: draft.expiryDate } : {}),
      ...(card.uploadedByAgencyId ? { uploadedByAgencyId: card.uploadedByAgencyId } : {}),
      createdAt: DEMO_NOW_ISO,
      updatedAt: DEMO_NOW_ISO,
    });
    return id;
  };

  /** A library card the register has no row for yet gets one before its first move. */
  const ensureRegistered = (record: DamAsset) => {
    if (!wholeRegister.some((a) => a.id === record.id)) assets.createIn(record);
  };

  /** Keeps the card's date, name and rights expiry with the register after a change. */
  const touchCard = (id: string, patch: Partial<DamAsset> = {}) => {
    if (!cards.records.some((c) => c.id === id)) return;
    cards.updateIn(id, {
      updatedAt: DEMO_NOW_ISO,
      ...(patch.expiryDate !== undefined ? { rightsExpiry: patch.expiryDate || undefined } : {}),
      ...(patch.name !== undefined ? { filename: patch.name } : {}),
    });
  };

  /** A status the register takes without a review: expired, or retired from the library. */
  const setRegisterStatus = (record: DamAsset, status: DamAsset["status"]) => {
    ensureRegistered(record);
    assets.updateIn(record.id, { status });
    touchCard(record.id);
  };

  /** Null when nothing changed. Otherwise the keys that did, and the new version. */
  const saveChange = (asset: AssetView, draft: AssetDraft) => {
    const content = contentFromDraft(draft);
    const keys = changedKeys(contentOf(asset), content);
    const result = applyChange(asset, content, { actorId, note: describeChange(keys) });
    if (!result) return null;
    assets.updateIn(asset.id, result.assetPatch);
    versions.createIn(result.version);
    touchCard(asset.id, result.assetPatch);
    return result;
  };

  const rollback = (asset: AssetView, target: AssetVersion) => {
    const result = rollBack(asset, target, actorId);
    assets.updateIn(asset.id, result.assetPatch);
    versions.createIn(result.version);
    touchCard(asset.id, result.assetPatch);
    return result;
  };

  const retireVersion = (version: AssetVersion) => versions.updateIn(version.id, { retiredOn: TODAY });

  /** WF-002 step 9. Whose briefs were decided onto this asset (FR-6.1.05's reference on it). */
  const creativeBriefs = useHeldCollection<CreativeBrief>(BRIEF_COLLECTIONS.briefs, getCreativeSeed().briefs);
  const briefOwnersOf = (asset: DamAsset): string[] =>
    ((asset as CreativeAsset).creativeDecisions ?? []).flatMap((d) => creativeBriefs.records.find((b) => b.id === d.briefId)?.ownerStakeholderId ?? []);

  /** WF-004. The person the review now waits on hears it: the first approver on submit, the next after a signature. */
  const notifyWaiting = (review: AssetReview, asset: DamAsset) => {
    /* XC-001: never the submitter or the uploader, who cannot decide their own asset, nor the actor. */
    const [next] = reviewWaitsOn(review, asset, db.stakeholders, [review.submittedByStakeholderId, asset.uploadedByStakeholderId, actorId]);
    if (!next?.stakeholderId || next.stakeholderId === actorId) return;
    /* WF-002 step 8: on a claim, the full review and each signature say so. */
    const lastSigner = review.signOffs?.[review.signOffs.length - 1];
    const claimStep =
      asset.claimIds.length === 0
        ? undefined
        : lastSigner
          ? { kind: "signed" as const, signerName: personName(lastSigner.stakeholderId) }
          : { kind: "full review" as const };
    notifications.createIn(approvalRequestNotice({
      claimStep,
      reviewId: review.id,
      assetId: asset.id,
      filename: asset.name,
      brandName: brandName(asset.brandId),
      submitterName: personName(review.submittedByStakeholderId),
      recipientId: next.stakeholderId,
      dueAt: reviewDueAt(review),
      at: DEMO_NOW_ISO,
    }));
  };

  /**
   * Both pages submit here, so an asset has one approval route (ASSET-006). An asset with
   * no claim goes to its brand's Brand Manager (WF-004), and whoever it waits on is told.
   */
  const submit = (asset: DamAsset) => {
    const input = checkInputOf(asset);
    const brandApproverId = input.claimIds.length === 0 ? brandApproverOf(asset.brandId, db.stakeholders, actorId)?.id : undefined;
    const { review, status } = submitAsset(asset, input, checkContext, actorId, DEMO_NOW_ISO, { brandApproverId });
    ensureRegistered(asset);
    const id = reviews.createIn(review, "REV-");
    if (status !== asset.status) assets.updateIn(asset.id, { status });
    touchCard(asset.id);
    const made = { ...review, id };
    if (id && made.state === "In review") notifyWaiting(made, asset);
    return made;
  };

  /**
   * Returns what the decision did, so the dialog can say whether a second approver is due.
   * WF-004: a release or a request for changes reaches the uploader and the brand's owner;
   * a signature that leaves the asset waiting reaches the next approver.
   */
  const decide = (review: AssetReview, decision: "Approved" | "Sent back", note: string): ReviewOutcome => {
    const asset = assets.records.find((a) => a.id === review.assetId);
    /* R52, N1: the approval gate holds however the decision is reached, not only behind the button. */
    const gate = decision === "Approved" && asset ? reviewApprovalBlock(asset, claims.records) : null;
    if (gate) return { ok: false, error: gate };
    const outcome = decideAssetReview(review, asset ?? { claimIds: [] }, decision, { id: actorId, role }, note);
    if (outcome.ok === false) return outcome;
    reviews.updateIn(review.id, outcome.patch);
    if (outcome.released) assets.updateIn(review.assetId, { status: "Approved" });
    touchCard(review.assetId);
    if (asset && (outcome.released || decision === "Sent back")) {
      for (const notice of reviewDecisionNotices({
        reviewId: review.id,
        assetId: asset.id,
        decision,
        deciderId: actorId,
        deciderName: personName(actorId),
        note,
        /* WF-002 step 9: the owners of the briefs decided onto this asset hear it too. */
        uploaderIds: [review.submittedByStakeholderId, asset.uploadedByStakeholderId, ...briefOwnersOf(asset)],
        brandOwnerId: brandApproverOf(asset.brandId, db.stakeholders)?.id,
        at: DEMO_NOW_ISO,
      })) notifications.createIn(notice);
    } else if (asset) {
      notifyWaiting({ ...review, ...outcome.patch }, asset);
    }
    return outcome;
  };

  /** A Creative Lead on any review, and the VP of Brand on one with a claim. */
  const canDecideOn = (review: AssetReview): boolean => {
    const asset = assets.records.find((a) => a.id === review.assetId);
    return reviewDecisionBlock(review, asset ?? { claimIds: [] }, { id: actorId, role }) === null;
  };

  const finishRetirement = (assetId: string) => {
    assets.updateIn(assetId, { status: "Retired" });
    for (const variant of variants.records.filter((v) => v.masterAssetId === assetId && v.status !== "Rejected")) {
      variants.updateIn(variant.id, { status: "Retired" });
    }
  };

  /**
   * FR-6.3.05 with ASSET-003 and ASSET-009. Both asset pages retire here: never an asset on
   * legal hold or one already waiting, and each campaign owner it waits on is told.
   */
  const startRetirement = (
    asset: Pick<DamAsset, "id">,
    reason: RetirementReason,
    detail: string,
    today: string = TODAY,
  ): { ok: true; record: Omit<RetirementRecord, "id"> & { id: string } } | { ok: false; error: string } => {
    const current = wholeRegister.find((a) => a.id === asset.id);
    const blocked = retireBlock({ id: asset.id, status: current?.status ?? "Approved" }, retirements.records, holdOf(asset.id)?.label ?? null);
    if (blocked) return { ok: false, error: blocked };
    const made = requestRetirement(asset, campaignsOf(asset.id), {
      reason, detail, actorId, today, simulatedDate: today === TODAY ? "" : today,
    });
    const id = retirements.createIn(made, "RET-");
    if (!id) return { ok: false, error: "The retirement could not be saved." };
    const record = { ...made, id };
    const led = incidents.map((i) => ({ ...i, leadStakeholderId: incidentLeadIdOf(i, db.stakeholders) }));
    for (const notice of retirementNotices(record, current?.name ?? asset.id, campaignName, led)) notifications.createIn(notice);
    if (made.state === "Retired") finishRetirement(asset.id);
    /* R54: once the rights have ended, the live content using the asset stops running now,
       not when the last campaign owner answers. */
    if (reason === "Rights lapsed" && current) {
      const plan = rightsLapseHolds(current, usage, contents.records, actorId);
      for (const { id: contentId, patch } of plan.contentPatches) contents.updateIn(contentId, patch);
      for (const hold of plan.holds) {
        if (holds.records.some((h) => h.id === hold.id)) holds.updateIn(hold.id, hold);
        else holds.createIn(hold);
      }
      for (const notice of plan.notices) {
        if (!notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
      }
    }
    touchCard(asset.id);
    return { ok: true, record };
  };

  /** DAM-007. The person who retires a brand's assets, named: "DAM manager: Content Lead, Enterprise Marketing". */
  const damManagerLine = (assetBrandId: string): string => {
    const manager = damManagerOf(assetBrandId, db.stakeholders);
    return manager ? `DAM manager: ${manager.name}` : "DAM manager";
  };
  /** DAM-007. Whether this person has already asked to retire the asset. */
  const retirementRequested = (assetId: string): boolean =>
    notifications.records.some((n) => n.id.startsWith(`${ASSET_RETIRE_ASK_PREFIX}${assetId}-${actorId}`));
  /** DAM-007. The uploader asks the DAM manager to retire; returns the manager's name, or null when nobody can be asked. */
  const askRetirement = (asset: Pick<DamAsset, "id" | "name" | "brandId">, reason: string): string | null => {
    const manager = damManagerOf(asset.brandId, db.stakeholders);
    const notice = retirementRequestNotice({
      assetId: asset.id,
      filename: asset.name,
      actorId,
      actorName: personName(actorId),
      damManagerId: manager?.id,
      reason,
      at: DEMO_NOW_ISO,
    });
    if (!notice || !manager) return null;
    if (!notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
    return manager.name;
  };

  const retireCandidate = (candidate: RetirementCandidate, today: string) =>
    startRetirement({ id: candidate.assetId }, candidate.reason, candidate.detail, today);

  /** Returns why the actor cannot answer, or null once the answer is stored. */
  const answerRetirement = (record: RetirementRecord, campaignId: string, decision: "Confirmed" | "Declined") => {
    const confirmation = record.confirmations.find((c) => c.campaignId === campaignId);
    if (!confirmation) return "This campaign is not part of the request.";
    const blocked = ownerDecisionBlock(confirmation, { id: actorId, role }, ownerCanOpenPage(confirmation.ownerStakeholderId));
    if (blocked) return blocked;
    const patch = applyOwnerDecision(record, campaignId, decision, actorId);
    retirements.updateIn(record.id, patch);
    if (patch.state === "Retired") finishRetirement(record.assetId);
    return null;
  };

  const generate = (master: AssetView, template: VariantTemplate, texts: VariantTexts) => {
    const made = generateVariants(master, template, texts, actorId);
    const ids = nextIds(variants.records, "VAR-", made.length);
    made.forEach((variant, index) => variants.createIn({ ...variant, id: ids[index] }));
    return made;
  };

  const refit = (variant: AssetVariant, texts: VariantTexts) => {
    const patch = refitVariant(variant, texts);
    variants.updateIn(variant.id, patch);
    return patch;
  };

  const decideVariant = (variant: AssetVariant, status: "Approved" | "Rejected") =>
    variants.updateIn(variant.id, { status, decidedOn: DEMO_NOW_ISO, decidedByStakeholderId: actorId });

  const saveTemplate = (draft: TemplateDraft, existing?: VariantTemplate) => {
    const owner = existing?.ownerStakeholderId ?? db.stakeholders.find((s) => s.role === TEMPLATE_OWNER_ROLE)?.id ?? actorId;
    const record = templateFromDraft(draft, owner);
    if (existing) templates.updateIn(existing.id, record);
    else templates.createIn(record, "TPL-");
  };

  const pickable = pickableAssets(reachable);
  const held = reachable.filter((a) => a.stage === "Held in intake").length;
  const fullReview = reachable.filter((a) => a.stage === "In full review").length;
  const waitingOwner = scopedRetirements.filter((r) => r.state === "Waiting on owner").length;
  const base = {
    trend: null,
    confidence: "Modelled",
    status: "No target",
    periodLabel: `As of ${fmtDate(TODAY)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    stale: false,
    sourceLabel: "Seeded asset register",
  } as const;
  /* DAM-008: the POS designer's own tiles, on the store-display pieces in view. */
  const in30 = new Date(Date.parse(`${TODAY}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
  const posTiles: GovernedTileView[] = [
    {
      ...base,
      name: "POS pieces in intake",
      definition: "Store-display pieces uploaded and not yet approved: held for metadata or ready to submit.",
      unitLabel: "assets",
      valueText: String(reachable.filter((a) => a.stage === "Held in intake" || a.stage === "Ready for approval" || a.stage === "Sent back").length),
    },
    {
      ...base,
      name: "Awaiting Creative Lead / VP of Brand",
      definition: FULL_REVIEW_TILE_DEFINITION,
      unitLabel: "assets",
      valueText: String(fullReview),
    },
    {
      ...base,
      name: "Approved POS kits expiring in 30 days",
      definition: "Approved store-display pieces whose usage rights end within 30 days.",
      unitLabel: "assets",
      valueText: String(
        reachable.filter((a) => a.stage === "Approved" && a.expiryDate !== "" && a.expiryDate >= TODAY && a.expiryDate <= in30).length,
      ),
    },
  ];
  const tiles: GovernedTileView[] = role === POS_DESIGNER_ROLE ? posTiles : [
    {
      ...base,
      name: "On offer to channels",
      definition: "Approved assets inside their expiry date, which a channel picker can offer.",
      unitLabel: "assets",
      valueText: String(pickable.length),
    },
    {
      ...base,
      name: "Held in intake",
      definition: "Uploads missing market, channel, claim ID, usage rights or expiry date. These cannot reach a channel.",
      unitLabel: "assets",
      valueText: String(held),
    },
    {
      ...base,
      name: "Pending approval",
      /* DAM-004: names the people a full review actually waits on. */
      definition: FULL_REVIEW_TILE_DEFINITION,
      unitLabel: "assets",
      valueText: String(fullReview),
    },
    {
      ...base,
      name: "Waiting on campaign owners",
      definition: "Retirements of assets in live campaigns that each campaign owner has yet to confirm.",
      unitLabel: "requests",
      valueText: String(waitingOwner),
    },
  ];

  return {
    db, edb, role, scope, me, actorId, myBrandIds, allowed, usage, regionId,
    assets, cards, channels, versions, reviews, templates, variants, retirements, claims,
    scopeLabel: storeDisplayOnly
      ? storeDisplayScopeLabel(
          role,
          db.brands.filter((b) => myBrandIds.includes(b.id) && (!allowed || allowed.has(b.id))).map((b) => b.name),
          homeMarket ? marketName(homeMarket) : undefined,
        )
      : scopeText(scope, db),
    views, reachable, scopedAssets, hiddenLapsed, scopedReviews, scopedVariants, scopedRetirements, scopedTemplates,
    tiles, viewOf, inView, campaignsOf, postsOf, checkContext, checkInputOf, ownerCanOpenPage,
    channelOptionsFor, assetChannelOptionsFor, channelName, inStoreDisplayView, personaOptionsFor, marketOptions, brandOptions, defaultBrandId, modelOf,
    brandName, assetOwnerName, marketName, marketCode, personaName, personName, roleOfPerson, campaignName,
    canUpload: canUpload(role),
    canShare: canShareAsset(role),
    canDecide: canDecideReview(role),
    canDecideOn,
    canManageTemplates: canManageTemplates(role),
    canGenerate: canGenerateVariants(role),
    seesLapsed: seesLapsedAssets(role),
    canEdit: (asset: Pick<DamAsset, "brandId" | "status">) => canEditAsset(role, asset, myBrandIds),
    canRetire: (asset: Pick<DamAsset, "brandId" | "status">) => canRetireAsset(role, asset, myBrandIds),
    canRequestRetirement: (asset: Pick<DamAsset, "brandId" | "status" | "uploadedByStakeholderId">) =>
      canRequestRetirement(role, asset, actorId, myBrandIds),
    damManagerLine, retirementRequested, askRetirement,
    /* SC-05. An enterprise template is its owner's to change, whoever else may use it. */
    canEditTemplateFor: (template: Pick<VariantTemplate, "brandId" | "ownerScope">) =>
      canEditTemplate(role, template, myBrandIds) && canOverrideObject(template, holdsEnterprise),
    canApproveVariantFor: (id: string) => canApproveVariant(role, id, myBrandIds),
    holdOf, incidents, notifications,
    upload, ensureRegistered, setRegisterStatus, saveChange, rollback, retireVersion, submit, decide, startRetirement, retireCandidate, answerRetirement,
    generate, refit, decideVariant, saveTemplate,
  };
}

export type DamEnv = ReturnType<typeof useDamEnv>;
