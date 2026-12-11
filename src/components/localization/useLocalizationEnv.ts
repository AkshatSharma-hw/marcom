/**
 * The module's shared reads, rights and writes, built once and handed to each tab.
 * Every rule is in `src/data/enterprise/localization.ts`: this file applies what
 * those functions return to the store, and checks rights again before each write.
 */

import { useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { BRAND_COLLECTIONS, getBrandMarketSeed } from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ContentEntry } from "@/data/enterprise/channelCreative";
import { DXP_COLLECTIONS, getDxpSeed, type ContentTypeDef } from "@/data/enterprise/dxp";
import { scopedBrandIds, type RuleRecord } from "@/data/enterprise/guardrails";
import {
  LOCALIZATION_COLLECTIONS as C, LOCALIZATION_MANAGER_ROLE, LOCAL_LEGAL_ROLE, REGIONAL_LEAD_ROLE, TRANSLATION_VENDOR_ROLE, canEditGlossary, canManage, canTranslate, deliverWrites, deliveryRefusal,
  fieldLabelOf, getLocalizationSeed, glossariesFor, hasErrors, inLocScope, isEditableTask, isTranslatable, liveFrom, liveTerms,
  localReviewNotice, localeVersionId, localizationTiles, machineDraftPatch, managesLocalization, marketBlock, marketsInScope, matrixEntries, matrixRows,
  nextRequestId, openFailures, passWrites, personaLabel, publishGate, reopenPatch, requestWrites, returnWrites, saveTargetPatch, seesTask,
  submitPatch, submitRefusal, termFromDraft, termsIn, translatableKeys, validateRequest, validateReviewerRow, validateTermDraft,
  type BrandTerm, type Glossary, type LocActor, type LocNoteContext, type LocaleDelivery, type LocaleLiveVersion, type LocaleVersion, type LocMarket,
  type MarketReviewers, type PublishGate, type RequestDraft, type ReviewCheckKey, type ReviewRecord, type TermDraft, type ToneRule,
  type TranslationRequest, type TranslationTask,
} from "@/data/enterprise/localization";
import { scopeText, type DraftErrors } from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection, useHeldSeed, useWholeLiveDB } from "@/data/useLiveDB";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { COMPANY_PACKS, activeDemoPackId } from "@/lib/demoPack";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";
import { useDemoFlag } from "@/data/useDemoFlag";

const NO_RIGHTS = "Your role cannot do this on this brand.";
const GONE = "This task no longer exists.";

export function useLocalizationEnv() {
  const seed = getLocalizationSeed();
  const market = getBrandMarketSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const wholePersonas = useWholeLiveDB().customerPersonas;
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();

  const entries = useHeldCollection<ContentEntry>(CREATIVE_COLLECTIONS.entries, getChannelCreativeSeed().entries);
  const types = useHeldCollection<ContentTypeDef>(DXP_COLLECTIONS.contentTypes, getDxpSeed().contentTypes);
  const rules = useHeldCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules);
  const requests = useHeldCollection<TranslationRequest>(C.requests, seed.requests);
  const tasks = useHeldCollection<TranslationTask>(C.tasks, seed.tasks);
  const reviews = useHeldCollection<ReviewRecord>(C.reviews, seed.reviews);
  const reviewers = useHeldCollection<MarketReviewers>(C.reviewers, seed.reviewers);
  const termRows = useHeldCollection<BrandTerm>(C.terms, seed.terms);
  const toneRules = useHeldCollection<ToneRule>(C.toneRules, seed.toneRules);
  const deliveries = useHeldCollection<LocaleDelivery>(C.deliveries, seed.deliveries);
  const versions = useHeldCollection<LocaleVersion>(C.localeVersions, seed.localeVersions);
  const live = useHeldCollection<LocaleLiveVersion>(C.liveVersions, seed.liveVersions);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  /* FR-6.4.05. One-shot: the next delivery fails, then it clears. ADMIN-002: set only from
     Administration > Demo controls, so it is shared, not this page's own state. */
  const failFlag = useDemoFlag("localization-fail-next");
  const failNext = failFlag.on;
  const setFailNext = failFlag.set;

  const person = signedInPersonIn(db.stakeholders, role, userId);
  const agencyId = agencyScopeForRole(db, role)?.agencyId ?? null;
  const actor = useMemo<LocActor>(
    () => ({ id: person?.id ?? "", role, brandIds: person?.brandIds ?? [], agencyId }),
    [person, role, agencyId],
  );
  const allowed = useMemo(
    () => scopedBrandIds({ brandId, businessUnitId, regionId }, db.campaigns),
    [brandId, businessUnitId, regionId, db.campaigns],
  );
  const scope = useMemo(() => ({ allowed, regionId }), [allowed, regionId]);
  const terms = useMemo(() => liveTerms(termRows.records, db.glossaryTerms), [termRows.records, db.glossaryTerms]);

  const visibleTasks = tasks.records.filter((t) => seesTask(actor, t) && inLocScope(t, scope));
  const taskIds = new Set(visibleTasks.map((t) => t.id));
  const held = new Set(visibleTasks.map((t) => localeVersionId(t.entryId, t.marketId)));
  const visibleVersions = versions.records.filter((v) => held.has(v.id));
  const visibleLive = live.records.filter((l) => held.has(l.id));
  const visibleDeliveries = deliveries.records.filter((d) => taskIds.has(d.taskId));
  const visibleRequests = requests.records.filter((r) => visibleTasks.some((t) => t.requestId === r.id));
  const scopedMarkets = marketsInScope(seed.markets, regionId);
  const isVendor = role === TRANSLATION_VENDOR_ROLE;

  /* SC-04. A vendor reads the glossaries its work uses, everyone else their brands' glossaries. */
  const visibleGlossaries = seed.glossaries.filter((g) => {
    if (g.brandId === "") return true;
    if (allowed && !allowed.has(g.brandId)) return false;
    return isVendor ? visibleTasks.some((t) => t.glossaryId === g.id) : actor.brandIds.includes(g.brandId);
  });

  const entryOf = (id: string) => entries.records.find((e) => e.id === id);
  const typeOf = (typeId: string) => types.records.find((t) => t.id === typeId);
  const marketOf = (id: string) => seed.markets.find((m) => m.id === id) as LocMarket;
  const taskOf = (id: string) => tasks.records.find((t) => t.id === id);
  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const personaName = (id: string) => personaLabel(id, db.customerPersonas, wholePersonas);

  const keysOf = (task: TranslationTask): string[] => {
    const entry = entryOf(task.entryId);
    return entry ? translatableKeys(entry, typeOf(entry.typeId)) : Object.keys(task.target);
  };
  const labelFor = (task: TranslationTask) => {
    const type = typeOf(entryOf(task.entryId)?.typeId ?? "");
    return (key: string) => fieldLabelOf(key, type, personaName);
  };
  const versionOf = (task: TranslationTask) => versions.records.find((v) => v.id === localeVersionId(task.entryId, task.marketId));
  const liveOf = (task: TranslationTask) => live.records.find((l) => l.id === localeVersionId(task.entryId, task.marketId));
  const gateOf = (task: TranslationTask): PublishGate =>
    publishGate({
      task,
      entry: entryOf(task.entryId),
      keys: keysOf(task),
      version: versionOf(task),
      live: liveOf(task),
      rules: rules.records,
      people: db.stakeholders,
      labelOf: labelFor(task),
    });

  const requestContext = () => ({
    entries: entries.records,
    markets: seed.markets,
    reviewers: reviewers.records,
    people: db.stakeholders,
    tasks: tasks.records,
    glossaries: seed.glossaries,
  });

  const marketOptions = (entry: ContentEntry) =>
    scopedMarkets.map((m) => ({ market: m, block: marketBlock({ market: m, entry, ...requestContext() }) }));

  const createRequest = (draft: RequestDraft): { errors: DraftErrors } | { id: string; count: number } => {
    const errors = validateRequest(draft, requestContext());
    if (hasErrors(errors)) return { errors };
    const entry = entryOf(draft.entryId) as ContentEntry;
    if (!canManage(actor, entry.brandId)) return { errors: { entryId: NO_RIGHTS } };
    const id = nextRequestId(requests.records);
    const writes = requestWrites(draft, entry, requestContext(), id, actor.id);
    requests.createIn(writes.request);
    writes.tasks.forEach((task) => tasks.createIn(task));
    return { id, count: writes.tasks.length };
  };

  const saveTarget = (taskId: string, target: Record<string, string>): string | null => {
    const task = taskOf(taskId);
    if (!task) return GONE;
    if (!canTranslate(actor, task)) return NO_RIGHTS;
    if (!isEditableTask(task)) return "This task is not with the translator.";
    const patch = saveTargetPatch(task, target);
    if (patch) tasks.updateIn(taskId, patch);
    return null;
  };

  const runMachineDraft = (taskId: string, typed: Record<string, string>): string | null => {
    const task = taskOf(taskId);
    const entry = task && entryOf(task.entryId);
    if (!task || !entry) return GONE;
    if (!canTranslate(actor, task)) return NO_RIGHTS;
    if (!isEditableTask(task)) return "This task is not with the translator.";
    const patch = machineDraftPatch({ ...task, target: typed }, entry, keysOf(task));
    if (!patch) return "Every field has text, so there is nothing to draft.";
    tasks.updateIn(taskId, patch);
    return null;
  };

  const submitForReview = (taskId: string, typed: Record<string, string>): string | null => {
    const task = taskOf(taskId);
    if (!task) return GONE;
    if (!canTranslate(actor, task)) return NO_RIGHTS;
    const refusal = submitRefusal({ ...task, target: typed }, keysOf(task));
    if (refusal) return refusal;
    tasks.updateIn(taskId, { ...saveTargetPatch(task, typed), ...submitPatch() });
    /* LOC-002, XC-001: the local reviewer hears the task is waiting on them. */
    const notice = localReviewNotice({
      task,
      itemTitle: entryOf(task.entryId)?.title ?? task.entryId,
      locale: marketOf(task.marketId)?.locale ?? task.marketId,
      existingIds: notifications.records.map((n) => n.id),
    });
    if (notice) notifications.createIn(notice);
    return null;
  };

  const passChecks = (taskId: string, ticked: readonly ReviewCheckKey[], comment: string): string | null => {
    const task = taskOf(taskId);
    if (!task) return GONE;
    const writes = passWrites({ task, actorId: actor.id, ticked, comment });
    if (writes.error) return writes.error;
    if (writes.patch) tasks.updateIn(taskId, writes.patch);
    if (writes.review) reviews.createIn(writes.review, "LRV-");
    return null;
  };

  const returnTask = (taskId: string, comment: string): string | null => {
    const task = taskOf(taskId);
    if (!task) return GONE;
    const writes = returnWrites({ task, actorId: actor.id, comment });
    if (writes.error) return writes.error;
    if (writes.patch) tasks.updateIn(taskId, writes.patch);
    if (writes.review) reviews.createIn(writes.review, "LRV-");
    return null;
  };

  const reopenTask = (taskId: string): string | null => {
    const task = taskOf(taskId);
    if (!task) return GONE;
    if (!canManage(actor, task.brandId)) return NO_RIGHTS;
    if (task.status !== "Approved") return "Only an approved task can be reopened.";
    tasks.updateIn(taskId, reopenPatch(task));
    return null;
  };

  const deliverTask = (taskId: string): { refusal?: string; delivered?: boolean } => {
    const task = taskOf(taskId);
    const entry = task && entryOf(task.entryId);
    if (!task || !entry) return { refusal: GONE };
    if (!canManage(actor, task.brandId)) return { refusal: NO_RIGHTS };
    const current = versionOf(task);
    const refusal = deliveryRefusal(task, current, db.stakeholders);
    if (refusal) return { refusal };
    const writes = deliverWrites({
      task, entry, market: marketOf(task.marketId), keys: keysOf(task), deliveries: deliveries.records, current, failNext, actorId: actor.id,
    });
    writes.rows.forEach((row) => deliveries.createIn(row));
    if (writes.version) {
      if (current) versions.updateIn(current.id, writes.version);
      else versions.createIn(writes.version);
    }
    if (failNext) setFailNext(false);
    return { delivered: writes.version !== null };
  };

  const publishTask = (taskId: string): { refusal?: string; gate?: PublishGate; version?: number } => {
    const task = taskOf(taskId);
    if (!task) return { refusal: GONE };
    if (!canManage(actor, task.brandId)) return { refusal: NO_RIGHTS };
    const gate = gateOf(task);
    if (gate.blocked) return { gate };
    const version = versionOf(task) as LocaleVersion;
    const row = liveFrom(version, actor.id);
    if (liveOf(task)) live.updateIn(row.id, row);
    else live.createIn(row);
    return { version: row.version };
  };

  const withdrawTask = (taskId: string): string | null => {
    const task = taskOf(taskId);
    if (!task) return GONE;
    if (!canManage(actor, task.brandId)) return NO_RIGHTS;
    const row = liveOf(task);
    if (!row) return "Nothing is live for this market.";
    live.removeFrom(row.id);
    return null;
  };

  const setReviewers = (marketId: string, reviewerId: string, legalId: string): DraftErrors | null => {
    if (!managesLocalization(role)) return { reviewerId: NO_RIGHTS };
    const errors = validateReviewerRow({ reviewerId, legalId });
    if (hasErrors(errors)) return errors;
    if (reviewers.records.some((r) => r.id === marketId)) reviewers.updateIn(marketId, { reviewerId, legalId });
    else reviewers.createIn({ id: marketId, reviewerId, legalId });
    return null;
  };

  const addTerm = (draft: TermDraft): DraftErrors | null => {
    const glossary = seed.glossaries.find((g) => g.id === draft.glossaryId);
    if (!glossary || !canEditGlossary(actor, glossary)) return { term: NO_RIGHTS };
    const errors = validateTermDraft(draft, terms);
    if (hasErrors(errors)) return errors;
    termRows.createIn(termFromDraft(draft), "LGT-");
    return null;
  };

  const removeTerm = (term: BrandTerm): string | null => {
    const glossary = seed.glossaries.find((g) => g.id === term.glossaryId);
    if (!glossary || !canEditGlossary(actor, glossary)) return NO_RIGHTS;
    if (term.lexiconId) return "This term is managed in the brand rulebook.";
    termRows.removeFrom(term.id);
    return null;
  };

  const saveToneRule = (id: string, rule: string): string | null => {
    if (!managesLocalization(role)) return NO_RIGHTS;
    if (!rule.trim()) return "A tone rule cannot be empty.";
    toneRules.updateIn(id, { rule: rule.trim() });
    return null;
  };

  const brandName = (id: string) => brandLabel(db.brands, id);
  /* LOC-002, LOC-003: the role note names the company's own people and the lead's own markets. */
  const titleOf = (holder: string) => db.stakeholders.find((s) => s.role === holder)?.name;
  const ownMarkets = person?.role === REGIONAL_LEAD_ROLE ? seed.markets.filter((m) => m.regionId === person.regionId) : [];
  const ownLocales = ownMarkets.map((m) => m.locale);
  /* Only the user's companies name their own people; the demo packs keep the base-role note. */
  const noteContext: LocNoteContext | undefined = !COMPANY_PACKS.includes(activeDemoPackId()) ? undefined : {
    managerName: titleOf(LOCALIZATION_MANAGER_ROLE),
    legalTitle: titleOf(LOCAL_LEGAL_ROLE)?.split(",")[0],
    regionalReview: reviewers.records.some((r) => db.stakeholders.some((s) => s.id === r.reviewerId && s.role === REGIONAL_LEAD_ROLE)),
    ownLocales,
    regionName: ownMarkets[0]?.name,
  };
  const scopedEntries = matrixEntries({ entries: entries.records, tasks: visibleTasks, actor, scope, db });
  const requestableEntries = scopedEntries.filter((e) => isTranslatable(e) && canManage(actor, e.brandId));

  return {
    seed, db, role, actor, isVendor, noteContext,
    /* LOC-003: every brand's model, so a company with no B2B brand reads no B2B wording. */
    companyModels: db.brands.map((b) => businessModelOf(b.id, edb)),
    entries, rules, tasks, reviews, reviewers, toneRules,
    terms, visibleTasks, visibleVersions, visibleLive, visibleDeliveries, visibleRequests, visibleGlossaries,
    scopedMarkets, scopedEntries, requestableEntries,
    matrix: matrixRows({ entries: scopedEntries, markets: scopedMarkets, tasks: visibleTasks, versions: visibleVersions, live: isVendor ? visibleLive : live.records, actor }),
    failures: openFailures(visibleTasks, visibleDeliveries),
    tiles: localizationTiles({ tasks: visibleTasks, versions: visibleVersions, live: visibleLive }),
    scopeBrandId: brandId,
    scopeLabel: scopeText({ brandId, businessUnitId, regionId }, db),
    canRequest: managesLocalization(role),
    failNext, setFailNext,
    entryOf, typeOf, marketOf, taskOf, keysOf, labelFor, versionOf, liveOf, gateOf, marketOptions,
    glossaryOf: (id: string): Glossary | undefined => seed.glossaries.find((g) => g.id === id),
    glossariesOf: (brand: string) => glossariesFor(brand, seed.glossaries),
    termsFor: (task: Pick<TranslationTask, "glossaryId">) => termsIn(task.glossaryId, terms),
    canTranslateTask: (task: TranslationTask) => canTranslate(actor, task),
    canManageBrand: (brand: string) => canManage(actor, brand),
    canEditGlossaryOf: (glossary: Glossary) => canEditGlossary(actor, glossary),
    createRequest, saveTarget, runMachineDraft, submitForReview, passChecks, returnTask, reopenTask,
    deliverTask, publishTask, withdrawTask, setReviewers, addTerm, removeTerm, saveToneRule,
    brandName, personName, personaName,
    agencyName: (id: string) => db.agencies.find((a) => a.id === id)?.name ?? (id ? id : "In-house"),
    modelOf: (id: string) => businessModelOf(id, edb),
    entryTitle: (id: string) => entryOf(id)?.title ?? id,
  };
}

export type LocalizationEnv = ReturnType<typeof useLocalizationEnv>;

/** What a tab asks the page to do, so the URL stays in one place. */
export interface LocalizationActions {
  openTab: (tab: string) => void;
  openTask: (tab: "editor" | "review" | "delivery", taskId: string) => void;
  newRequest: (entryId?: string) => void;
}
