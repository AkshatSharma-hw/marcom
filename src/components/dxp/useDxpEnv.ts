/**
 * The module's shared reads, rights and writes, built once and handed to each tab.
 * Every rule is in `src/data/enterprise/dxp.ts`: this file applies what those
 * functions return to the store.
 */

import { useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { BRAND_COLLECTIONS, getBrandMarketSeed } from "@/data/enterprise/brandMarket";
import {
  CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ContentEntry, type EntryState, type ManagedAsset,
} from "@/data/enterprise/channelCreative";
import {
  DXP_COLLECTIONS, backToDraftNotice, canCreateEntries, canEditEntries, canEditEntry, canEditMetadata, canEditModels, canMakeMove, createdLog, dxpTiles, editorFor, entryFromDraft,
  entryInScope, getDxpSeed, searchDataOf, heldByCheck, moveNoteProblem, reviewHold, roleTiles, sentForReviewNotice, moveRefusal, needsChangeNote, nextEntryId, openFailures, pageFor, pageFromEntry, publishCheck, publishWrites,
  saveWrites, scheduleNote, stateChange, validateSchedule, withdrawWrites,
  type ContentTypeDef, type DeliveryRecord, type EntryDraft, type EntryForm, type LiveVersion, type PageRecord,
  type PublishCheck, type RoleNoteContext, type ScheduleRecord, type StateChange,
} from "@/data/enterprise/dxp";
import { scopedBrandIds, type ClaimRecord, type RuleRecord } from "@/data/enterprise/guardrails";
import { scopeText } from "@/data/enterprise/programs";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { useCollection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { routablePeople } from "@/data/enterprise/access";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";
import { useDemoFlag } from "@/data/useDemoFlag";

const NO_ROLE_FOR_MOVE = "Your role cannot make this move.";

/** What a publish attempt came to. `check` is set when the check stopped it. */
export interface PublishResult {
  refusal?: string;
  check?: PublishCheck;
  delivered?: boolean;
  version?: number;
}

export function useDxpEnv() {
  const seed = getDxpSeed();
  const market = getBrandMarketSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();

  const entries = useHeldCollection<ContentEntry>(CREATIVE_COLLECTIONS.entries, getChannelCreativeSeed().entries);
  const types = useHeldCollection<ContentTypeDef>(DXP_COLLECTIONS.contentTypes, seed.contentTypes);
  const pages = useHeldCollection<PageRecord>(DXP_COLLECTIONS.pages, seed.pages);
  const stateLog = useHeldCollection<StateChange>(DXP_COLLECTIONS.stateLog, seed.stateLog);
  const live = useHeldCollection<LiveVersion>(DXP_COLLECTIONS.liveVersions, seed.liveVersions);
  const deliveries = useHeldCollection<DeliveryRecord>(DXP_COLLECTIONS.deliveries, seed.deliveries);
  const schedules = useHeldCollection<ScheduleRecord>(DXP_COLLECTIONS.schedules, seed.schedules);
  const rules = useHeldCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules);
  /* R51: the publish check reads the claim library, so a pending claim cannot go live. */
  const claims = useHeldCollection<ClaimRecord>(BRAND_COLLECTIONS.claims, market.claims);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  /* FR-6.2.04. One-shot: the next delivery fails, then it clears. ADMIN-002: set only from
     Administration > Demo controls, so it is shared, not this page's own state. */
  const failFlag = useDemoFlag("dxp-fail-next");
  const failNext = failFlag.on;
  const setFailNext = failFlag.set;

  /* DXP-001: the signed-in person, when there is one for the role, so notices reach the right author. */
  const actorId =
    signedInPersonIn(db.stakeholders, role, userId)?.id ??
    db.stakeholders[0].id;
  const allowed = useMemo(
    () => scopedBrandIds({ brandId, businessUnitId, regionId }, db.campaigns),
    [brandId, businessUnitId, regionId, db.campaigns],
  );
  const scopedEntries = entries.records.filter((entry) => entryInScope(entry, allowed, regionId, db));
  const inScope = new Set(scopedEntries.map((e) => e.id));
  const scopedLive = live.records.filter((l) => inScope.has(l.id));
  const scopedDeliveries = deliveries.records.filter((d) => inScope.has(d.entryId));

  const typeOf = (typeId: string) => types.records.find((t) => t.id === typeId);
  const pageOf = (entry: ContentEntry) => pageFor(entry, pages.records);
  const liveOf = (entryId: string) => live.records.find((l) => l.id === entryId);
  const entryOf = (entryId: string) => entries.records.find((e) => e.id === entryId);

  const checkFor = (entry: ContentEntry, fields: Record<string, string>, page: PageRecord): PublishCheck =>
    publishCheck({
      brandId: entry.brandId,
      fields,
      type: typeOf(entry.typeId) ?? { fields: [] },
      page,
      rules: rules.records,
      entries: entries.records,
      claims: claims.records,
    });
  const checkOf = (entry: ContentEntry): PublishCheck => checkFor(entry, entry.fields, pageOf(entry));

  const logMove = (row: Omit<StateChange, "id">) => stateLog.createIn(row, "DXL-");

  const dropSchedule = (entryId: string) => {
    if (schedules.records.some((s) => s.id === entryId)) schedules.removeFrom(entryId);
  };

  const createEntry = (draft: EntryDraft): string => {
    const id = nextEntryId(entries.records);
    const entry = entryFromDraft(draft, id);
    entries.createIn(entry);
    pages.createIn(pageFromEntry(entry));
    logMove(createdLog(entry, actorId));
    return id;
  };

  const saveEntry = (entry: ContentEntry, form: EntryForm) => {
    const writes = saveWrites(entry, pageOf(entry), form, actorId);
    if (writes.entryPatch) entries.updateIn(entry.id, writes.entryPatch);
    if (writes.pagePatch) {
      if (pages.records.some((p) => p.id === entry.id)) pages.updateIn(entry.id, writes.pagePatch);
      else pages.createIn({ ...pageOf(entry), ...writes.pagePatch });
    }
    if (writes.log) logMove(writes.log);
    if (writes.clearSchedule) dropSchedule(entry.id);
  };

  /** Everything but publishing and scheduling, which have gates of their own. */
  const moveEntry = (entryId: string, to: EntryState, note = ""): string | null => {
    const entry = entryOf(entryId);
    if (!entry) return "This entry no longer exists.";
    const refusal = moveRefusal(entry.state, to);
    if (refusal) return refusal;
    if (!canMakeMove(role, entry.state, to)) return NO_ROLE_FOR_MOVE;
    if (to === "Published") return "Publish runs its own checks, so use the publish action.";
    if (to === "Scheduled") return "Choose a date to schedule this entry.";
    const noteProblem = moveNoteProblem(entry.state, to, note);
    if (noteProblem) return noteProblem;
    /* DXP-002: an entry the Publish check holds is neither sent for review nor approved. */
    const hold = heldByCheck(entry.state, to) ? reviewHold(checkOf(entry)) : null;
    if (hold) return `${hold}.`;
    entries.updateIn(entryId, { state: to });
    const current = liveOf(entryId);
    if (to === "Archived" && current) {
      withdrawWrites({ entry, live: current, deliveries: deliveries.records, domains: seed.domains, actorId })
        .forEach((row) => deliveries.createIn(row));
      live.removeFrom(entryId);
    }
    if (entry.state === "Scheduled") dropSchedule(entryId);
    logMove(stateChange(entry, to, actorId, note.trim()));
    /* DXP-001: a return to draft reaches the author with what needs to change. */
    if (note.trim() && needsChangeNote(entry.state, to)) {
      const notice = backToDraftNotice({
        entry,
        log: stateLog.records,
        actorId,
        actorName: db.stakeholders.find((s) => s.id === actorId)?.name ?? actorId,
        note,
        inStudio: db.contents.some((c) => c.id === entryId),
        existingIds: notifications.records.map((n) => n.id),
      });
      if (notice) notifications.createIn(notice);
    }
    /* DXP-001: a send for review reaches the reviewer's bell and Approvals. */
    if (to === "In review") {
      const notice = sentForReviewNotice({
        entry,
        submitterId: actorId,
        submitterName: db.stakeholders.find((s) => s.id === actorId)?.name ?? actorId,
        people: routablePeople(),
        inStudio: db.contents.some((c) => c.id === entryId),
        existingIds: notifications.records.map((n) => n.id),
      });
      if (notice) notifications.createIn(notice);
    }
    return null;
  };

  const scheduleEntry = (entryId: string, date: string): string | null => {
    const entry = entryOf(entryId);
    if (!entry) return "This entry no longer exists.";
    const refusal = moveRefusal(entry.state, "Scheduled");
    if (refusal) return refusal;
    if (!canMakeMove(role, entry.state, "Scheduled")) return NO_ROLE_FOR_MOVE;
    const dateProblem = validateSchedule(date);
    if (dateProblem) return dateProblem;
    const check = checkOf(entry);
    if (check.blocked) return `This entry could not publish on that date. ${check.summary.join(" ")}`;
    entries.updateIn(entryId, { state: "Scheduled" });
    schedules.createIn({ id: entryId, brandId: entry.brandId, publishOn: date, actorId });
    logMove(stateChange(entry, "Scheduled", actorId, scheduleNote(date)));
    return null;
  };

  const publishEntry = (entryId: string): PublishResult => {
    const entry = entryOf(entryId);
    if (!entry) return { refusal: "This entry no longer exists." };
    const refusal = moveRefusal(entry.state, "Published");
    if (refusal) return { refusal };
    if (!canMakeMove(role, entry.state, "Published")) return { refusal: NO_ROLE_FOR_MOVE };
    const check = checkOf(entry);
    if (check.blocked) return { check };

    const current = liveOf(entryId);
    const writes = publishWrites({
      entry,
      live: current,
      deliveries: deliveries.records,
      notifications: notifications.records,
      contents: db.contents,
      domains: seed.domains,
      failNext,
      actorId,
      editorId: editorFor(entry.brandId, db.stakeholders),
      page: pageOf(entry),
    });
    writes.deliveries.forEach((row) => deliveries.createIn(row));
    writes.alerts.forEach((alert) => notifications.createIn(alert));
    if (writes.live) {
      if (current) live.updateIn(entryId, writes.live);
      else live.createIn(writes.live);
    }
    if (writes.entryPatch) entries.updateIn(entryId, writes.entryPatch);
    if (writes.log) logMove(writes.log);
    if (writes.clearSchedule) dropSchedule(entryId);
    if (failNext) setFailNext(false);
    return { delivered: writes.live !== null, version: writes.deliveries[0].version };
  };

  const brandName = (id: string) => brandLabel(db.brands, id);
  /* DXP-004: the note names the person's own brands and who holds the other jobs. */
  const me = db.stakeholders.find((s) => s.id === actorId);
  const noteContext: RoleNoteContext = {
    brandNames: db.brands.filter((b) => me?.brandIds.includes(b.id)).map((b) => b.name),
    titleOf: (holder) => db.stakeholders.find((s) => s.role === holder)?.name.split(",")[0],
  };
  const failures = openFailures(deliveries.records, scopedEntries);

  return {
    seed, market, edb, db, role, actorId,
    entries, types, pages, stateLog, live, deliveries, schedules, rules, notifications,
    scopedEntries, scopedLive, scopedDeliveries, failures,
    scopedLog: stateLog.records.filter((row) => inScope.has(row.entryId)),
    scopedSchedules: schedules.records.filter((row) => inScope.has(row.id)),
    scopedDomains: seed.domains.filter((d) => !allowed || allowed.has(d.brandId)),
    scopedBrands: db.brands.filter((b) => !allowed || allowed.has(b.id)),
    scopeBrandId: brandId,
    scopeLabel: scopeText({ brandId, businessUnitId, regionId }, db),
    /* DXP-007: the role's own work first, then the module's tiles. */
    tiles: [
      ...roleTiles({
        role, actorId, entries: scopedEntries, log: stateLog.records, live: scopedLive, pageOf, checkOf,
        /* DXP-007: the SEO Manager's search tiles cover the brands in scope. */
        brandIds: db.brands.filter((b) => !allowed || allowed.has(b.id)).map((b) => b.id),
        search: searchDataOf(),
      }),
      ...dxpTiles({ entries: scopedEntries, live: scopedLive, deliveries: scopedDeliveries }),
    ],
    canEdit: canEditEntries(role),
    canCreate: canCreateEntries(role),
    canEditEntry: (entry: Pick<ContentEntry, "state">) => canEditEntry(role, entry.state),
    canEditSeo: canEditMetadata(role),
    canModel: canEditModels(role),
    failNext, setFailNext,
    typeOf, pageOf, liveOf, entryOf, checkFor, checkOf,
    createEntry, saveEntry, moveEntry, scheduleEntry, publishEntry,
    brandName, noteContext,
    /* DXP-005: every brand's model, so a consumer-only company drops the B2B wording. */
    companyModels: db.brands.map((b) => businessModelOf(b.id, edb)),
    modelOf: (id: string) => businessModelOf(id, edb),
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    /* DXP-006: personas are named from the whole set, so a scoped view never shows a raw id. */
    personaName: (id: string) => (db.customerPersonas.find((p) => p.id === id) ?? getSeedDB().customerPersonas.find((p) => p.id === id))?.name ?? id,
    personaRecords: getSeedDB().customerPersonas,
    /* DXP-006: the library as the page sees it, for the hero image picker. */
    managedAssets: (db as typeof db & { liveManagedAssets?: readonly ManagedAsset[] }).liveManagedAssets ?? getChannelCreativeSeed().assets,
    entryTitle: (id: string) => entryOf(id)?.title ?? id,
    inStudio: (id: string) => db.contents.some((c) => c.id === id),
  };
}

export type DxpEnv = ReturnType<typeof useDxpEnv>;

/** What a tab asks the page to do, so the URL stays in one place. */
export interface DxpActions {
  openEntry: (entryId: string) => void;
  openTab: (tab: string) => void;
  newEntry: () => void;
}
