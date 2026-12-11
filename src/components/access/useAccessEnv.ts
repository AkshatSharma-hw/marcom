/** The access page's reads, rights and writes, built once and handed to each tab. */

import { useMemo } from "react";
import { toast } from "sonner";

import { ACCESS_COLLECTIONS, accessPeople, heldScope, type AccessGrant, type PageGrant } from "@/data/enterprise/access";
import { structureProfiles } from "@/data/enterprise/accessProfiles";
import { brandLabel, managerIdOf } from "@/data/enterprise/accessUsers";
import {
  approveRequest, canDecideLine, canRegrant, canRemoveOffCycle, canRequestAccess, canRunAccessJobs, deadlineNotices, deadlineRemovals, decidedNotices, decisionToast,
  getAccessSeed, grantFromRequest, grantIdsOf, isPageRequest, managesTeam, pageGrantFromRequest, pageRequestRefusal, pageRequestRow, raisedNotices, requestableFor, requestForRefusal, requestRefusal, restorableGrantIds,
  reviewDecisionNotices, reviewLinesFor, reviewOwnerOf, runSync, runsAccess, syncNotices, waitingLine,
  ACCESS_JOBS_REFUSAL, ACCESS_OWNER_ROLE, AGENCY_USERS_COLLECTION, isAgencyUserRequest, validateAgencyUserDraft,
  type AccessRequest, type AgencyUserDraft, type NewAgencyPerson, type OnboardedAgencyUser, type RequestDraft, type ReviewLine, type RoleChange,
} from "@/data/enterprise/accessReview";
import { AGENCY_COLLECTIONS, getAgenciesSeed, type AgencyRecord } from "@/data/enterprise/agencies";
import { agencyGrantRefusal } from "@/lib/agencyAccess";
import { getEnterpriseDB } from "@/data/enterprise";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import type { Notification, Stakeholder } from "@/data/types";
import { useAccessView, useLiveDB } from "@/data/useLiveDB";
import { reasonProblem } from "@/lib/decisionConfirm";
import { NAV_LABELS } from "@/lib/navLabels";
import { exportsByDefault, useRole, type AppRole, type MatrixOverride, type NavKey } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { useCollection } from "@/store/DataStore";

const NO_OVERRIDES: MatrixOverride[] = [];
const NO_AGENCY_USERS: OnboardedAgencyUser[] = [];
const NO_PAGE_GRANTS: PageGrant[] = [];

/** XC-017: a page by its menu label, "Integrations". */
export const pageLabel = (pageKey: string | undefined): string => (pageKey && NAV_LABELS[pageKey as NavKey]) || pageKey || "a page";

/** What a request asks for, in a list: "Brand: Sparkle Dish", or "Page: Integrations". */
export const requestSubject = (r: Pick<AccessRequest, "kind" | "pageKey" | "level" | "scopeId">, scopeName: (level: AccessGrant["level"], id: string) => string): string =>
  isPageRequest(r)
    ? `Page: ${pageLabel(r.pageKey)}`
    : `${isAgencyUserRequest(r) ? "New agency user, " : ""}${r.level}: ${scopeName(r.level, r.scopeId)}`;

/**
 * ACCESS-010. Roles whose rights give no access right, who open Roles & access only to
 * review their own team: Profiles lists that team, and only Profiles and Access review
 * show (**Assumption**, per the fix list, for the Creative Lead).
 */
export const TEAM_ONLY_ACCESS_ROLES: readonly AppRole[] = ["Creative Lead"];

export const ACCESS_TABS = ["profiles", "matrix", "people", "review", "requests", "changes", "masking"] as const;
export type AccessTab = (typeof ACCESS_TABS)[number];

/**
 * Every tab for those who run access. A business lead gets the matrix and their requests,
 * and anyone with a team also gets that team's review.
 */
export function tabsFor(role: AppRole): readonly AccessTab[] {
  if (runsAccess(role)) return ACCESS_TABS;
  if (TEAM_ONLY_ACCESS_ROLES.includes(role)) return ["profiles", "review"];
  return managesTeam(role) ? ["profiles", "matrix", "review", "requests", "masking"] : ["profiles", "matrix", "requests", "masking"];
}

export function useAccessEnv() {
  const seed = getAccessSeed();
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId, limited } = useScope();
  const view = useAccessView();
  /* FR-X4.03. "All" means all of theirs, as the switcher says. */
  const allOf = (noun: string) => (limited ? `All my ${noun}` : `All ${noun}`);

  /* Plain handles: this page manages the rows, so it reads and writes the whole of them. */
  const grants = useCollection<AccessGrant>(ACCESS_COLLECTIONS.grants, seed.grants);
  const overrides = useCollection<MatrixOverride>(ACCESS_COLLECTIONS.matrixOverrides, NO_OVERRIDES);
  const lines = useCollection<ReviewLine>(ACCESS_COLLECTIONS.reviewLines, seed.reviewLines);
  const requests = useCollection<AccessRequest>(ACCESS_COLLECTIONS.requests, seed.requests);
  const changes = useCollection<RoleChange>(ACCESS_COLLECTIONS.roleChanges, seed.roleChanges);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const pageGrants = useCollection<PageGrant>(ACCESS_COLLECTIONS.pageGrants, NO_PAGE_GRANTS);

  /* Report R18, R63: the agency roster as stored, and the agency users onboarded here. */
  const agencyRecords = useCollection<AgencyRecord>(AGENCY_COLLECTIONS.records, getAgenciesSeed().records).records;
  const agencyUsers = useCollection<OnboardedAgencyUser>(AGENCY_USERS_COLLECTION, NO_AGENCY_USERS);
  const seededPeople = useMemo(() => accessPeople(), []);
  const people = useMemo<Stakeholder[]>(
    () => [
      ...seededPeople,
      ...agencyUsers.records.map((u): Stakeholder => ({
        id: u.id, name: u.name, role: u.role, businessUnitId: "", regionId: "", brandIds: u.brandIds, email: u.email,
        avatar: u.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(), agencyId: u.agencyId,
        createdAt: `${u.onboardedOn}T00:00:00Z`, updatedAt: `${u.onboardedOn}T00:00:00Z`,
      })),
    ],
    [seededPeople, agencyUsers.records],
  );
  /* Report R18: an agency person's grant is held to the agency's contract and status. */
  const agencyRefusalFor = (forUserId: string, level: AccessGrant["level"], scopeId: string, newPerson?: NewAgencyPerson): string | null => {
    const person = people.find((p) => p.id === forUserId);
    const agencyId = newPerson?.agencyId ?? (person?.role === "Agency User" ? person.agencyId ?? "" : null);
    if (agencyId === null) return null;
    return agencyGrantRefusal({
      record: agencyRecords.find((r) => r.id === agencyId), level, scopeId, today: TODAY,
      brandName: (id) => brandLabel(getSeedDB().brands, id),
    });
  };
  const pendingName = (id: string) => requests.records.find((r) => r.forUserId === id && r.newPerson)?.newPerson?.name;
  const profiles = useMemo(() => {
    const all = structureProfiles();
    return TEAM_ONLY_ACCESS_ROLES.includes(role) ? all.filter((p) => p.managerId === userId) : all;
  }, [role, userId]);
  const personName = (id: string) => people.find((p) => p.id === id)?.name ?? pendingName(id) ?? id;
  const personRole = (id: string) => people.find((p) => p.id === id)?.role;

  const products = getEnterpriseDB().products;
  const scopeName = (level: AccessGrant["level"], scopeId: string): string => {
    if (level === "Enterprise") return "Enterprise";
    if (level === "Brand") return brandLabel(db.brands, scopeId);
    if (level === "Business unit") return db.businessUnits.find((b) => b.id === scopeId)?.name ?? "Another business unit";
    if (level === "Region") return db.regions.find((r) => r.id === scopeId)?.name ?? "Another region";
    return products.find((p) => p.id === scopeId)?.name ?? scopeId;
  };

  /* WF-011. A notice names the scope as it is, whatever the reader of this page may see. */
  const seedDB = getSeedDB();
  const noticeScope = (r: Pick<AccessRequest, "kind" | "pageKey" | "level" | "scopeId">): string => {
    if (isPageRequest(r)) return pageLabel(r.pageKey);
    if (r.level === "Enterprise") return "Enterprise";
    const rows: readonly { id: string; name: string }[] = r.level === "Brand" ? seedDB.brands : r.level === "Business unit" ? seedDB.businessUnits : r.level === "Region" ? seedDB.regions : products;
    return rows.find((row) => row.id === r.scopeId)?.name ?? r.scopeId;
  };
  const noticeNames = { nameOf: personName, scopeOf: noticeScope, at: DEMO_NOW_ISO };
  const me = people.find((p) => p.id === userId);
  const notify = (notices: readonly Notification[]) => {
    for (const notice of notices) notifications.createIn(notice);
  };

  const grantsOf = (id: string) => grants.records.filter((g) => g.userId === id);
  const activeGrantsOf = (id: string) => grantsOf(id).filter((g) => g.status === "Active");
  const isRemoved = (id: string) => heldScope(id, grants.records).removed;

  const refuseWith = (message: string): false => {
    toast.error(message);
    return false;
  };

  const removeGrants = (ids: readonly string[], reason: string) => {
    for (const id of ids) grants.updateIn(id, { status: "Removed", removedReason: reason });
  };

  return {
    db, role, userId, view, people, profiles, personName, personRole, scopeName, grantsOf, activeGrantsOf, isRemoved,
    overrides: overrides.records,
    lines: lines.records,
    /** The lines this reader reviews: all of them, or their own team's. */
    reviewLines: reviewLinesFor(lines.records, role, userId),
    /**
     * ACCESS-003. Removals made by the reader's direct reports in their own reviews, so a
     * VP sees access changes in their function: "Removed by your reports: 1".
     */
    removedByReports: lines.records.filter((l) => {
      if (l.decision !== "Removed" || l.byDeadline || !l.decidedBy || l.decidedBy === userId) return false;
      const remover = people.find((p) => p.id === l.decidedBy);
      return Boolean(remover && managerIdOf(remover, people) === userId);
    }),
    runsAccess: runsAccess(role),
    /** ACCESS-012: the deadline and the sync are the Platform Admin's jobs. */
    runsJobs: canRunAccessJobs(role),
    requests: requests.records,
    changes: changes.records,
    grants: grants.records,
    /** XC-017: pages opened to one person by an approved page request. */
    pageGrants: pageGrants.records,
    activePageGrantsOf: (id: string) => pageGrants.records.filter((g) => g.userId === id && g.status === "Active"),
    scopeLabel: [
      db.brands.find((b) => b.id === brandId)?.name ?? allOf("brands"),
      db.businessUnits.find((b) => b.id === businessUnitId)?.name ?? allOf("business units"),
      db.regions.find((r) => r.id === regionId)?.name ?? allOf("regions"),
    ].join(" · "),
    ownsMatrix: role === ACCESS_OWNER_ROLE,
    canRegrant: canRegrant(role),
    canRequest: canRequestAccess(role),

    /** Only export cells change: view and the rest are enforced by the modules themselves. */
    setExport(forRole: AppRole, navKey: NavKey, allowed: boolean) {
      if (role !== ACCESS_OWNER_ROLE) return;
      const existing = overrides.records.find((o) => o.role === forRole && o.navKey === navKey);
      /* U-71: the change is said back, as every other write on this page is. */
      const said = `${forRole} ${allowed ? "can now export" : "can no longer export"} from ${NAV_LABELS[navKey]}. This applies on every page at once.`;
      if (allowed === exportsByDefault(forRole, navKey)) {
        if (existing) overrides.removeFrom(existing.id);
        toast.success(said);
        return;
      }
      if (existing) overrides.updateIn(existing.id, { allowed });
      else overrides.createIn({ role: forRole, navKey, allowed }, "MXO-");
      toast.success(said);
    },

    confirmLine(line: ReviewLine) {
      if (!canDecideLine(line, userId, role)) return;
      lines.updateIn(line.id, { decision: "Confirmed", decidedBy: userId });
      /* WF-011 step 5: the person is told their access stands. */
      notify(reviewDecisionNotices(line, "Confirmed", { actorId: userId, people, nameOf: personName, at: DEMO_NOW_ISO }));
      toast.success(`Access confirmed for ${personName(line.userId)}.`);
    },

    removeLine(line: ReviewLine, reason = "") {
      if (!canDecideLine(line, userId, role)) return;
      removeGrants(grantIdsOf(line.userId, grants.records), "Access review");
      lines.updateIn(line.id, { decision: "Removed", decidedBy: userId, decidedOn: TODAY, ...(reason ? { decisionReason: reason } : {}) });
      /* WF-011 step 5: the person, the VP of the function and the Platform Admin are told why. */
      notify(reviewDecisionNotices(line, "Removed", { actorId: userId, reason, people, nameOf: personName, at: DEMO_NOW_ISO }));
      toast.success(`Access removed for ${personName(line.userId)}.`);
    },

    /** Report R18. A confirmed line removed before the next review, with its reason. */
    removeConfirmedLine(line: ReviewLine, reason: string): boolean {
      if (!canRemoveOffCycle(line, userId, role)) return refuseWith("Only the line's owner or the Platform Admin removes confirmed access, and never their own.");
      const problem = reasonProblem(reason, true);
      if (problem) return refuseWith(problem);
      removeGrants(grantIdsOf(line.userId, grants.records), "Removed off-cycle");
      lines.updateIn(line.id, { decision: "Removed", decidedBy: userId, decidedOn: TODAY, decisionReason: reason.trim(), offCycle: true });
      notify(reviewDecisionNotices(line, "Removed", { actorId: userId, reason: reason.trim(), people, nameOf: personName, at: DEMO_NOW_ISO }));
      toast.success(`Access removed for ${personName(line.userId)}, off-cycle.`);
      return true;
    },

    simulateDeadline() {
      if (!canRunAccessJobs(role)) return void toast.error(ACCESS_JOBS_REFUSAL);
      const result = deadlineRemovals(lines.records, grants.records);
      removeGrants(result.grantIds, "Access review deadline");
      for (const id of result.lineIds) lines.updateIn(id, { decision: "Removed", byDeadline: true });
      /* ACCESS-012: each person removed, and their line owner, is told. */
      for (const notice of deadlineNotices(result.lineIds, lines.records, personName, DEMO_NOW_ISO)) notifications.createIn(notice);
      toast.success(`Deadline simulated: ${result.lineIds.length} unconfirmed removed.`);
    },

    regrant(id: string) {
      if (!canRegrant(role)) return;
      for (const grantId of restorableGrantIds(id, grants.records)) {
        grants.updateIn(grantId, { status: "Active", source: "Re-grant", removedReason: undefined });
      }
      const line = lines.records.find((l) => l.userId === id);
      if (line) lines.updateIn(line.id, { decision: "Confirmed", decidedBy: userId, byDeadline: false });
      toast.success(`Access restored for ${personName(id)}.`);
    },

    /** WF-011 step 1: for oneself or a direct report (the CMO for anyone). */
    requestTargets: me ? requestableFor(me, people) : [],

    raiseRequest(draft: RequestDraft): boolean {
      /* Enforced here, not only by the picker: a request for someone else's report is refused. */
      const refusal = me ? requestForRefusal(me, draft.forUserId, people) : "Sign in to request access.";
      if (refusal) {
        toast.error(refusal);
        return false;
      }
      /* Report R18: no grant beyond an agency's contract, or for an agency whose access ended. */
      const agencyRefusal = agencyRefusalFor(draft.forUserId, draft.level, draft.scopeId);
      if (agencyRefusal) return refuseWith(agencyRefusal);
      const row: Omit<AccessRequest, "id"> = {
        ...draft, scopeId: draft.level === "Enterprise" ? "" : draft.scopeId, raisedBy: userId, status: "Awaiting HR",
      };
      const id = requests.createIn(row, "ARQ-");
      /* HR and the person are told, in the chain's words. */
      notify(raisedNotices({ ...row, id }, noticeNames));
      toast.success(`${id} raised. ${waitingLine(row)}, then security.`);
      return true;
    },

    /**
     * XC-017. A page request, from the restricted screen: for the signed-in person only,
     * with a reason, to the Platform Admin. Returns the new id, or null when refused.
     */
    raisePageRequest(input: { pageKey: string; pagePath?: string; reason: string }): string | null {
      const refusal = pageRequestRefusal({ userId, ...input }, requests.records, pageGrants.records);
      if (refusal) {
        toast.error(refusal);
        return null;
      }
      const row = pageRequestRow({ userId, ...input });
      const id = requests.createIn(row, "ARQ-");
      notify(raisedNotices({ ...row, id }, noticeNames));
      toast.success(`${id} raised. ${waitingLine(row)}.`);
      return id;
    },

    /**
     * Report R63. A new agency user, for one brand of the agency's contract: raised by a
     * business lead, decided by HR then security, onboarded when security approves.
     */
    agencies: agencyRecords,
    raiseAgencyUserRequest(draft: AgencyUserDraft): boolean {
      if (!canRequestAccess(role)) return refuseWith("Your role cannot raise access requests.");
      const errors = Object.values(validateAgencyUserDraft(draft)).filter(Boolean);
      if (errors.length > 0) return refuseWith(errors[0] as string);
      const newPerson: NewAgencyPerson = { name: draft.name.trim(), email: draft.email.trim().toLowerCase(), agencyId: draft.agencyId };
      if (people.some((p) => p.email.toLowerCase() === newPerson.email) || requests.records.some((r) => r.newPerson?.email === newPerson.email && r.status !== "Rejected")) {
        return refuseWith(`${newPerson.email} already has access or a request on the way.`);
      }
      const agencyRefusal = agencyRefusalFor("", "Brand", draft.brandId, newPerson);
      if (agencyRefusal) return refuseWith(agencyRefusal);
      const forUserId = `AGU-${String(requests.records.filter((r) => r.newPerson).length + agencyUsers.records.length + 1).padStart(3, "0")}`;
      const row: Omit<AccessRequest, "id"> = {
        kind: "agency-user", forUserId, level: "Brand", scopeId: draft.brandId, reason: draft.reason.trim(), raisedBy: userId,
        status: "Awaiting HR", newPerson,
      };
      const id = requests.createIn(row, "ARQ-");
      notify(raisedNotices({ ...row, id }, noticeNames));
      toast.success(`${id} raised for ${newPerson.name}. ${waitingLine(row)}, then security.`);
      return true;
    },

    approve(request: AccessRequest) {
      const refusal = requestRefusal(request, userId, role);
      if (refusal) return void toast.error(refusal);
      /* Report R18: the contract is checked again when decided; it may have changed since. */
      const agencyRefusal = isPageRequest(request) ? null : agencyRefusalFor(request.forUserId, request.level, request.scopeId, request.newPerson);
      if (agencyRefusal) return void toast.error(agencyRefusal);
      /* XC-001: the event names the access request row; decidedNotices tells the people it names. */
      const { patch } = approveRequest(request, userId);
      requests.updateIn(request.id, patch);
      if (patch.status === "Approved" && isPageRequest(request)) pageGrants.createIn(pageGrantFromRequest(request), "PGR-");
      else if (patch.status === "Approved") {
        if (isAgencyUserRequest(request) && request.newPerson) {
          agencyUsers.createIn({
            id: request.forUserId, name: request.newPerson.name, email: request.newPerson.email, role: "Agency User",
            agencyId: request.newPerson.agencyId, brandIds: [request.scopeId], requestId: request.id, onboardedOn: TODAY,
          });
        }
        grants.createIn(grantFromRequest(request), "GRT-");
      }
      const after = { ...request, ...patch };
      notify(decidedNotices(after, noticeNames));
      toast.success(decisionToast(after, noticeNames));
    },

    reject(request: AccessRequest, reason = "") {
      const refusal = requestRefusal(request, userId, role);
      if (refusal) return void toast.error(refusal);
      /* XC-004: a rejection always carries its reason, enforced here as well as in the dialog. */
      if (!reason.trim()) return void toast.error("Give a reason for rejecting. The requester and the person see it.");
      const patch: Partial<AccessRequest> = { status: "Rejected", rejectedBy: userId, rejectionReason: reason.trim() };
      requests.updateIn(request.id, patch);
      const after = { ...request, ...patch };
      notify(decidedNotices(after, noticeNames));
      toast.success(decisionToast(after, noticeNames));
    },

    runSync() {
      if (!canRunAccessJobs(role)) return void toast.error(ACCESS_JOBS_REFUSAL);
      const due = runSync(changes.records);
      for (const { id, patch } of due) changes.updateIn(id, patch);
      /* ACCESS-012: the person moved, and their old and new line owners, are told. */
      const notices = syncNotices({
        changeIds: due.map((d) => d.id),
        changes: changes.records,
        lines: lines.records,
        ownerAfter: (id) => {
          const person = people.find((p) => p.id === id);
          return person ? reviewOwnerOf(person, people) : "";
        },
        nameOf: personName,
        regionName: (id) => db.regions.find((r) => r.id === id)?.name ?? id,
        at: DEMO_NOW_ISO,
      });
      for (const notice of notices) notifications.createIn(notice);
      toast.success(`Sync simulated: ${due.length} change${due.length === 1 ? "" : "s"} queued for next login.`);
    },
  };
}

export type AccessEnv = ReturnType<typeof useAccessEnv>;
