/** The module's shared reads, rights and writes, built once and handed to each tab. */

import { useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import {
  BRAND_COLLECTIONS, getBrandMarketSeed, type Positioning, type PersonaProfile, type TargetSegment,
} from "@/data/enterprise/brandMarket";
import {
  CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ChannelRegisterEntry,
} from "@/data/enterprise/channelCreative";
import {
  BRIEF_COLLECTIONS, CLAIMS_REVIEWER_ROLE, assetDecisionPatch, assigneeOptions, canWorkOnConcepts, canWriteCopyDeck, copyDeckFromDraft, defaultAssignee,
  sendToCreative, submitCopyDeck, visualAssetOptions, visualDeliveryBlock, visualFromDraft, visualMakers, visualRequestBlock,
  type CopyDeckDraft, type VisualDraft, briefFromDraft, briefInScope, briefPatchFromDraft, briefProgress, briefVisibleTo,
  canApproveDecision, canCreateBrief, canReviewClaims, creativeQueueTiles, canRunTests, canSeePositioningTests, canSeeTestDetail, canSubmitBrief, canWorkOnBrief,
  claimOptions, claimReviewNeeded, formChannelOptions, claimReviewPatch, clearBlockers, closeBlockers, conceptAddBlock, conceptsOf, decisionAssetOptions,
  decisionFromDraft, getCreativeSeed, isBriefOwner, latestResult, moveToConceptBlockers, personaOptions, positioningReturn, submitBrief,
  resultsPatch, segmentOptions, sidesFor, simulateCells, simulateStatementCell, testFromDraft, validateTestDraft, winnerOf,
  type BriefActor, type BriefDraft, type BriefSide, type ConceptDraft, type CreativeAsset, type CreativeBrief, type CreativeConcept,
  type CreativeTest, type DecisionDraft, type SimulatedShape, type TestDraft,
} from "@/data/enterprise/creative";
import {
  inBrandScope, scopedBrandIds, type ClaimRecord, type GuardrailScope,
} from "@/data/enterprise/guardrails";
import { scopeText } from "@/data/enterprise/programs";
import {
  briefReviewRequestNotice, claimsReviewOutcomeNotice, claimsReviewRequestNotice, conceptsReadyNotice, copyDeckRequestNotice, decisionRecordedNotices,
  holderOf, readyForConceptsNotices, resultsInNotices, sentToCreativeNotice, visualDeliveredNotice, visualRequestNotice,
} from "@/data/enterprise/creativeNotices";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import type { GovernedTileView } from "@/data/enterprise/scorecard";
import { STP_COLLECTIONS, getStpSeed, type ConceptTest, type ConceptTestOutcome } from "@/data/enterprise/stp";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { fmtDate } from "@/lib/format";
import { canSeeBudgetLine } from "@/lib/budgetAccess";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function useCreativeEnv() {
  const seed = getCreativeSeed();
  const market = getBrandMarketSeed();
  const shared = getChannelCreativeSeed();
  const stp = getStpSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<GuardrailScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const briefs = useHeldCollection<CreativeBrief>(BRIEF_COLLECTIONS.briefs, seed.briefs);
  const concepts = useHeldCollection<CreativeConcept>(BRIEF_COLLECTIONS.concepts, seed.concepts);
  const tests = useHeldCollection<CreativeTest>(BRIEF_COLLECTIONS.tests, seed.tests);
  const assets = useHeldCollection<CreativeAsset>(CREATIVE_COLLECTIONS.assets, shared.assets);
  const channels = useHeldCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, shared.channels);
  const claims = useHeldCollection<ClaimRecord>(BRAND_COLLECTIONS.claims, market.claims);
  const personas = useHeldCollection<PersonaProfile>(BRAND_COLLECTIONS.personas, market.personas);
  const segments = useHeldCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, market.targetSegments);
  const positionings = useHeldCollection<Positioning>(BRAND_COLLECTIONS.positionings, market.positionings);
  const conceptTests = useHeldCollection<ConceptTest>(STP_COLLECTIONS.conceptTests, stp.conceptTests);

  /* Not held: bell items reach people whatever they hold. */
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  /* The signed-in person, so one of two people in a role acts as themselves (WF-002). */
  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? db.stakeholders[0].id;
  const actor = useMemo<BriefActor>(
    () => ({ role, brandIds: me?.brandIds ?? [], agencyCampaignIds: agencyScopeForRole(db, role)?.campaignIds ?? null }),
    [role, me, db],
  );
  const allowed = useMemo(() => scopedBrandIds(scope, db.campaigns), [scope, db.campaigns]);

  const brandName = (id: string) => brandLabel(db.brands, id);
  const productName = (id: string) => edb.products.find((p) => p.id === id)?.name ?? "No product";
  const campaignName = (id: string) => db.campaigns.find((c) => c.id === id)?.name ?? id;
  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const personaName = (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id;
  const segmentName = (id: string) => segments.records.find((s) => s.id === id)?.name ?? id;
  const channelName = (id: string) => channels.records.find((c) => c.id === id)?.name ?? id;
  const claimOf = (id: string) => claims.records.find((c) => c.id === id);
  const modelOf = (id: string) => businessModelOf(id, edb);

  /* SC-04 first, then the scope switcher. */
  const scopedBriefs = briefs.records.filter((b) => briefVisibleTo(actor, b) && briefInScope(b, scope));
  const scopedIds = new Set(scopedBriefs.map((b) => b.id));
  const briefOf = (id: string) => scopedBriefs.find((b) => b.id === id);
  const seesPositioning = canSeePositioningTests(role);
  const reachesBrand = (id: string) => actor.brandIds.includes(id) && inBrandScope(id, allowed);
  const scopedConcepts = concepts.records.filter((c) => scopedIds.has(c.briefId));
  const scopedTests = tests.records.filter((t) => (t.briefId ? scopedIds.has(t.briefId) : seesPositioning && reachesBrand(t.brandId)));
  const scopedRecords = seesPositioning ? conceptTests.records.filter((t) => reachesBrand(t.brandId)) : [];
  const testOf = (id: string) => scopedTests.find((t) => t.id === id);
  const positioningOf = (id: string) => positionings.records.find((p) => p.id === id);

  const brandOptions = db.brands.filter((b) => actor.brandIds.includes(b.id)).map((b) => ({ value: b.id, label: b.name }));
  const defaultBrandId = brandId && actor.brandIds.includes(brandId) ? brandId : (brandOptions[0]?.value ?? "");
  const productOptionsFor = (id: string) => edb.products.filter((p) => p.brandId === id).map((p) => ({ value: p.id, label: p.name }));
  const campaignOptionsFor = (id: string) =>
    db.campaigns
      .filter((c) => c.brandId === id && (!actor.agencyCampaignIds || actor.agencyCampaignIds.has(c.id)))
      .map((c) => ({ value: c.id, label: c.name }));
  /* CRE-004: a consumer brief of a retailer-selling company offers no trade channel. */
  const channelOptionsFor = (id: string, selected: readonly string[] = []) =>
    formChannelOptions(channels.records, modelOf(id), selected).map((c) => ({ value: c.id, label: c.name }));
  const claimOptionsFor = (id: string) => claimOptions(claims.records, id).map((c) => ({ value: c.id, label: `${c.id}: ${c.wording}` }));
  const segmentOptionsFor = (id: string, side: BriefSide) =>
    segmentOptions(segments.records, id, side).map((s) => ({ value: s.id, label: s.name }));
  const personaOptionsFor = (side: BriefSide) =>
    personaOptions(personas.records, side).map((p) => ({ value: p.id, label: personaName(p.id) }));
  const assetOptionsFor = (id: string) => decisionAssetOptions(assets.records, id);

  const draftContext = (draft: BriefDraft) => ({
    model: modelOf(draft.brandId),
    productIds: productOptionsFor(draft.brandId).map((p) => p.value),
    campaigns: db.campaigns,
    channels: channels.records,
    claims: claims.records,
    agencyCampaignIds: actor.agencyCampaignIds,
  });
  const campaignOf = (id: string) => db.campaigns.find((c) => c.id === id);

  /* A mixed brand has both sides, so the persona the statement went to test on decides. */
  const sideOfRecord = (record: ConceptTest): BriefSide => {
    const sides = sidesFor(modelOf(record.brandId));
    const persona = personas.records.find((p) => record.personaIds.includes(p.id) && sides.includes(p.businessModel));
    return persona?.businessModel ?? sides[0];
  };

  /* ---- Writes. Each rule was checked in `creative.ts`; these only store the result. ---- */

  /** WF-002. A notice written again for the same event and person replaces the earlier one. */
  const notify = (notices: readonly (Notification | null)[]) => {
    for (const notice of notices) {
      if (!notice) continue;
      if (notifications.records.some((n) => n.id === notice.id)) notifications.updateIn(notice.id, notice);
      else notifications.createIn(notice);
    }
  };
  const counselFor = (forBrandId: string) => holderOf(CLAIMS_REVIEWER_ROLE, forBrandId, db.stakeholders)?.id;

  const saveBrief = (draft: BriefDraft, existing?: CreativeBrief, assigneeId?: string): string => {
    const campaign = campaignOf(draft.campaignId);
    if (!campaign) return "";
    if (existing) {
      /* CRE-003: the assignee is kept with the brief; "Send to creative" is what tells them. */
      const assigned = assigneeId && assigneeOptions(existing.brandId, db.stakeholders).some((p) => p.id === assigneeId) ? { assigneeStakeholderId: assigneeId } : {};
      const patch = { ...briefPatchFromDraft(existing, draft, campaign), ...assigned };
      briefs.updateIn(existing.id, patch);
      /* WF-002 step 3: a changed set of claims goes back to Claims Counsel, who is told. */
      const next = { ...existing, ...patch };
      if (next.claimReview.state === "Awaiting review" && next.claimIds.join() !== existing.claimIds.join()) {
        notify([claimsReviewRequestNotice(next, counselFor(next.brandId), actorId, DEMO_NOW_ISO)]);
      }
      return existing.id;
    }
    const made = briefFromDraft(draft, campaign, actorId);
    const id = briefs.createIn(made, "BRF-");
    /* WF-002 step 3: a brief with mandatory claims enters the claims review on creation. */
    if (id) notify([claimsReviewRequestNotice({ ...made, id }, counselFor(made.brandId), actorId, DEMO_NOW_ISO)]);
    return id;
  };

  /** Empty once the brief has moved. Otherwise why it could not. */
  const moveToConcept = (brief: CreativeBrief): string[] => {
    const blockers = moveToConceptBlockers(brief, claims.records, undefined, role);
    if (blockers.length === 0) {
      briefs.updateIn(brief.id, { stage: "Concept" });
      /* WF-002 step 4: the brand's creative team hears the brief is theirs. */
      notify(readyForConceptsNotices(brief, db.stakeholders, actorId, DEMO_NOW_ISO));
    }
    return blockers;
  };

  /** CRE-003. Null once sent; otherwise why not. The assignee reads the step 4 line and who sent it. */
  const sendBriefToCreative = (brief: CreativeBrief, assigneeId: string): string | null => {
    const result = sendToCreative(brief, assigneeId, { ...actor, id: actorId }, db.stakeholders, DEMO_NOW_ISO);
    if (result.ok === false) return result.error;
    briefs.updateIn(brief.id, result.patch);
    notify([sentToCreativeNotice(brief, assigneeId, { id: actorId, name: me?.name ?? role }, DEMO_NOW_ISO)]);
    return null;
  };

  /** CRE-003. Null once asked; otherwise why not. The Graphic Designer hears it, with the due date. */
  const requestVisual = (brief: CreativeBrief, concept: CreativeConcept, draft: VisualDraft): string | null => {
    const blocked = visualRequestBlock({ ...actor, id: actorId }, brief, concept, tests.records);
    if (blocked) return blocked;
    const visual = visualFromDraft(draft, actorId, DEMO_NOW_ISO);
    concepts.updateIn(concept.id, { visual });
    notify([visualRequestNotice(concept, visual, { id: actorId, name: me?.name ?? role }, DEMO_NOW_ISO)]);
    return null;
  };

  /** CRE-003. Null once linked; otherwise why not. Whoever asked hears which asset it is. */
  const deliverVisual = (brief: CreativeBrief, concept: CreativeConcept, assetId: string): string | null => {
    const options = visualAssetOptions(assets.records, brief.brandId);
    const blocked = visualDeliveryBlock(actorId, concept, assetId, options, tests.records);
    if (blocked || !concept.visual) return blocked;
    const asset = options.find((a) => a.id === assetId);
    const visual = { ...concept.visual, assetId, assetName: asset?.name ?? assetId, deliveredAt: DEMO_NOW_ISO };
    concepts.updateIn(concept.id, { visual });
    notify([visualDeliveredNotice(concept, visual, { id: actorId, name: me?.name ?? role }, DEMO_NOW_ISO)]);
    return null;
  };

  /** CRE-006. Saved for later; a deck that came back keeps the lead's note until it is sent again. */
  const saveCopyDeck = (brief: CreativeBrief, draft: CopyDeckDraft): string | null => {
    if (!canWriteCopyDeck(actor, brief)) return "You cannot write the copy deck on this brief.";
    briefs.updateIn(brief.id, { copyDeck: { ...copyDeckFromDraft(draft, actorId, DEMO_NOW_ISO), review: brief.copyDeck?.review } });
    return null;
  };

  /** CRE-006. Null once submitted; otherwise why not. The Creative Lead finds it in Approvals. */
  const submitDeck = (brief: CreativeBrief, draft: CopyDeckDraft): string | null => {
    const result = submitCopyDeck(brief, draft, { ...actor, id: actorId }, db.stakeholders, claims.records, DEMO_NOW_ISO);
    if (result.ok === false) return result.error;
    briefs.updateIn(brief.id, { copyDeck: result.copyDeck });
    if (result.copyDeck.review) notify([copyDeckRequestNotice(brief, result.copyDeck.review, me?.name ?? role)]);
    return null;
  };

  const closeBrief = (brief: CreativeBrief): string[] => {
    const blockers = closeBlockers(brief, tests.records);
    if (blockers.length === 0) briefs.updateIn(brief.id, { stage: "Closed" });
    return blockers;
  };

  /** Null once sent. Otherwise why not. */
  const sendForReview = (brief: CreativeBrief): string | null => {
    const result = submitBrief(brief, { ...actor, id: actorId }, db.stakeholders, DEMO_NOW_ISO);
    if (result.ok === false) return result.error;
    briefs.updateIn(brief.id, { leadReview: result.leadReview });
    /* WF-002 step 1: the lead hears it is waiting, and by when. */
    notify([briefReviewRequestNotice(brief, result.leadReview, me?.name ?? role)]);
    return null;
  };

  /** Empty once stored. Otherwise why not: a brief carrying a lapsed claim cannot be cleared. */
  const reviewClaims = (brief: CreativeBrief, state: "Cleared" | "Sent back", note: string): string[] => {
    const blockers = state === "Cleared" ? clearBlockers(brief, claims.records) : [];
    if (blockers.length === 0) {
      briefs.updateIn(brief.id, { claimReview: claimReviewPatch(state, actorId, note) });
      /* WF-002 step 3: the owner hears the outcome. */
      notify([claimsReviewOutcomeNotice(brief, state, { id: actorId, name: me?.name ?? role }, note, DEMO_NOW_ISO)]);
    }
    return blockers;
  };

  /** Null once stored. Otherwise why not: the block is held here too, not only on the button. */
  const addConcept = (brief: CreativeBrief, draft: ConceptDraft): string | null => {
    const blocked = conceptAddBlock(brief, concepts.records);
    if (blocked) return blocked;
    concepts.createIn({ ...draft, briefId: brief.id, status: "Draft" }, "CON-");
    /* WF-002 step 5: the Creative Lead hears how many are ready to test. */
    const ready = conceptsOf(brief.id, concepts.records).filter((c) => c.status === "Draft").length + 1;
    notify([conceptsReadyNotice(brief, ready, db.stakeholders, actorId, DEMO_NOW_ISO)]);
    return null;
  };

  const launchTest = (brief: CreativeBrief, draft: TestDraft): string => {
    /* Report R32: the rule is re-read at the write, so no path launches past it. */
    if (Object.values(validateTestDraft(draft)).some(Boolean)) return "";
    const name = `${draft.type} test: ${brief.title}`;
    const id = tests.createIn(testFromDraft(draft, { name, brandId: brief.brandId, briefId: brief.id, side: brief.side }, actorId), "CTS-");
    for (const conceptId of draft.conceptIds) concepts.updateIn(conceptId, { status: "In test" });
    return id;
  };

  const launchPositioningTest = (record: ConceptTest, draft: TestDraft): string =>
    Object.values(validateTestDraft(draft, { standalone: true })).some(Boolean) ? "" : tests.createIn(
      testFromDraft(draft, {
        name: `Concept test: ${record.positioningId}`,
        brandId: record.brandId,
        briefId: "",
        side: sideOfRecord(record),
        conceptTestId: record.id,
        positioningId: record.positioningId,
      }, actorId),
      "CTS-",
    );

  const simulate = (test: CreativeTest, shape: SimulatedShape) => {
    const tested = concepts.records.filter((c) => test.conceptIds.includes(c.id));
    const patch = resultsPatch(simulateCells(test, tested, shape));
    tests.updateIn(test.id, patch);
    for (const c of tested) if (c.status === "In test") concepts.updateIn(c.id, { status: "Tested" });
    /* WF-002 step 6: the brief owner and the Creative Lead hear the results are in. */
    const brief = briefs.records.find((b) => b.id === test.briefId);
    if (brief) {
      const winner = winnerOf({ ...test, ...patch });
      const headline = patch.cells.find((c) => c.conceptId === winner)?.headline ?? null;
      notify(resultsInNotices(test, brief, winner ? headline : null, db.stakeholders, actorId, DEMO_NOW_ISO));
    }
  };

  /** FR-3.2.05. The new status, once the result is on the M3.2 record and the positioning. */
  const returnStatement = (test: CreativeTest, record: ConceptTest, outcome: ConceptTestOutcome) => {
    const positioning = positioningOf(record.positioningId);
    if (!positioning) return null;
    const cell = simulateStatementCell(test, record.statement, outcome);
    const result = positioningReturn(record, positioning.status, cell, test.decisionMeasure);
    tests.updateIn(test.id, resultsPatch([cell]));
    conceptTests.updateIn(record.id, result.testPatch);
    if (result.status !== positioning.status) positionings.updateIn(positioning.id, { status: result.status });
    return result;
  };

  const recordDecision = (brief: CreativeBrief, draft: DecisionDraft) => {
    const own = conceptsOf(brief.id, concepts.records);
    const concept = own.find((c) => c.id === draft.conceptId);
    const asset = assets.records.find((a) => a.id === draft.assetId);
    if (!concept || !asset) return;
    const decision = decisionFromDraft(draft, concept, asset, actorId, latestResult(brief.id, tests.records)?.id ?? "");
    briefs.updateIn(brief.id, { decision });
    assets.updateIn(asset.id, assetDecisionPatch(asset, brief, decision));
    for (const c of own) concepts.updateIn(c.id, { status: c.id === concept.id ? "Chosen" : "Not chosen" });
    /* WF-002 step 7: the owner and the makers hear what was chosen, and that the asset is next. */
    notify(decisionRecordedNotices(brief, concept.headline, { id: actorId, name: me?.name ?? role }, db.stakeholders, DEMO_NOW_ISO));
  };

  const open = scopedBriefs.filter((b) => b.stage !== "Closed");
  const noProof = open.filter((b) => b.proofPoint.trim() === "").length;
  const running = scopedTests.filter((t) => t.status === "Running").length;
  const undecided = open.filter((b) => b.stage === "Concept" && !b.decision).length;
  const base = {
    trend: null,
    confidence: "Modelled",
    status: "No target",
    periodLabel: `As of ${fmtDate(TODAY)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    stale: false,
    sourceLabel: "Seeded briefs, simulated tests",
  } as const;
  /* CRE-011: an author and the Creative Lead see their own queue instead. */
  const queue = creativeQueueTiles({ id: actorId, role }, scopedBriefs, scopedTests);
  const moduleTiles: GovernedTileView[] = [
    { ...base, name: "Open briefs", definition: "Briefs in this scope that have not closed.", unitLabel: "briefs", valueText: String(open.length) },
    { ...base, name: "Missing a proof point", definition: "Open briefs with no proof point. These cannot move to concept stage.", unitLabel: "briefs", valueText: String(noProof) },
    { ...base, name: "Tests awaiting results", definition: "Launched tests with no result yet. No panel exists, so results come from the labelled simulate control.", unitLabel: "tests", valueText: String(running) },
    { ...base, name: "Awaiting a decision", definition: "Briefs at concept stage with no decision record. These cannot close.", unitLabel: "briefs", valueText: String(undecided) },
  ];
  const tiles: GovernedTileView[] = queue
    ? queue.map((t) => ({
        ...base,
        sourceLabel: "Briefs on your queue",
        name: t.name,
        definition: t.definition,
        unitLabel: "briefs",
        valueText: t.nextDue ? `${t.count}, next due ${fmtDate(t.nextDue)}` : String(t.count),
      }))
    : moduleTiles;

  /* CRE-010: banners name the company's roles where its structure has a Creative Lead. */
  const counsel = db.stakeholders.find((s) => s.role === CLAIMS_REVIEWER_ROLE)?.name.split(",")[0];
  const orgNames = { creativeLead: db.stakeholders.some((s) => s.role === "Creative Lead"), claimsReviewer: counsel };

  return {
    db, edb, role, actor, actorId, regionId, orgNames,
    briefs, concepts, tests, assets, channels, claims, personas, segments, positionings, conceptTests,
    scopeLabel: scopeText(scope, db),
    scopedBriefs, scopedConcepts, scopedTests, scopedRecords, tiles,
    briefOf, testOf, positioningOf, claimOf, modelOf, campaignOf, sideOfRecord, draftContext,
    brandName, productName, campaignName, personName, personaName, segmentName, channelName,
    brandOptions, defaultBrandId, productOptionsFor, campaignOptionsFor, channelOptionsFor, claimOptionsFor,
    segmentOptionsFor, personaOptionsFor, assetOptionsFor,
    canCreate: canCreateBrief(actor),
    canSend: (brief: CreativeBrief) => canSubmitBrief(actor, brief),
    sendForReview,
    seesTestDetail: canSeeTestDetail(role),
    seesTestCost: canSeeTestDetail(role) && canSeeBudgetLine(role),
    seesPositioning,
    canWork: (brief: CreativeBrief) => canWorkOnBrief(actor, brief),
    /* CRE-003: the brand's Creative Lead and the brief's assignee work on concepts too. */
    canConcept: (brief: CreativeBrief) => canWorkOnConcepts({ ...actor, id: actorId }, brief),
    canRequestVisual: (brief: CreativeBrief, concept: CreativeConcept) => visualRequestBlock({ ...actor, id: actorId }, brief, concept, tests.records) === null,
    canWriteDeck: (brief: CreativeBrief) => canWriteCopyDeck(actor, brief),
    assigneeOptionsFor: (id: string) => assigneeOptions(id, db.stakeholders).map((p) => ({ value: p.id, label: p.name })),
    defaultAssigneeFor: (id: string) => defaultAssignee(id, db.stakeholders)?.id ?? "",
    designerOptionsFor: (id: string) => visualMakers(id, db.stakeholders).map((p) => ({ value: p.id, label: p.name })),
    visualAssetsFor: (id: string) => visualAssetOptions(assets.records, id),
    sendBriefToCreative, requestVisual, deliverVisual, saveCopyDeck, submitDeck,
    isOwner: (brief: Pick<CreativeBrief, "brandId">) => isBriefOwner(actor, brief),
    canTest: (id: string) => canRunTests(actor, id),
    canDecide: (id: string) => canApproveDecision(actor, id),
    canReview: (id: string) => canReviewClaims(actor, id),
    progressOf: (brief: CreativeBrief) => briefProgress(brief, tests.records),
    needsClaimReview: claimReviewNeeded,
    saveBrief, moveToConcept, closeBrief, reviewClaims, addConcept, launchTest, launchPositioningTest, simulate, returnStatement,
    recordDecision,
  };
}

export type CreativeEnv = ReturnType<typeof useCreativeEnv>;
