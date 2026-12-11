/**
 * The page's shared reads and writes. Rules live in
 * `src/data/enterprise/experiments.ts`; this hook wires them to the store, and
 * refuses a write those rules refuse, so no tab can get round them.
 */

import { getEnterpriseDB } from "@/data/enterprise";
import {
  GOVERNANCE_COLLECTION, canApproveEarlyStop, canClose, canRunTest, canSeeTest, canStop, canStopTest,
  draftBrandIds, fieldsFromDraft, getExperimentsSeed, governanceFor, isMaterialEdit, launchBlockers,
  launchNotices, launchPatch, newTestFromDraft, scopeText, stopNotices, stopPatch, stopRequestNotices, testBrandIds, testInScope, validateStopReason,
  approvalWaitingOn, decideTestApproval, testApprovalBlock, withApproval,
  type ApprovalKind, type LaunchBlocker, type RegistryContext, type TestDraft, type TestGovernance,
  type TestScope,
} from "@/data/enterprise/experiments";
import {
  LOOP_COLLECTIONS, getLoopSeed,
  type LoopTest, type Program, type ProgramDecision,
} from "@/data/enterprise/loop";
import { businessModelOf } from "@/data/enterprise";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { ReviewVerdict } from "@/data/enterprise/orgApproval";
import { routablePeople } from "@/data/enterprise/access";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function useExperiments() {
  const seed = getExperimentsSeed();
  const loop = getLoopSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope: TestScope = { brandId, businessUnitId, regionId };

  const tests = useHeldCollection<LoopTest>(LOOP_COLLECTIONS.tests, loop.tests);
  const governance = useHeldCollection<TestGovernance>(GOVERNANCE_COLLECTION, seed.governance);
  const decisions = useHeldCollection<ProgramDecision>(LOOP_COLLECTIONS.decisions, loop.decisions).records;
  const programs = useHeldCollection<Program>(LOOP_COLLECTIONS.programs, loop.programs).records;

  /* The signed-in person, so one of two people in a role acts as themselves (EXP-001). */
  const me = signedInPersonIn(db.stakeholders, role, userId);
  /* Not held: bell items reach people whatever they hold. */
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const notify = (notices: readonly Notification[]) => {
    for (const notice of notices) {
      if (notifications.records.some((n) => n.id === notice.id)) notifications.updateIn(notice.id, notice);
      else notifications.createIn(notice);
    }
  };
  const myBrandIds = me?.brandIds ?? [];
  const actorName = me?.name ?? role;

  const governanceOf = (testId: string): TestGovernance => governanceFor(testId, governance.records);
  const brandIdsOf = (test: LoopTest): string[] => testBrandIds(test, governanceOf(test.id));
  const modelsOf = (test: LoopTest) => brandIdsOf(test).map((id) => businessModelOf(id, edb));
  const canRun = (test: LoopTest): boolean => canRunTest(role, myBrandIds, brandIdsOf(test));
  const kpiOf = (id: string) => edb.kpiDefinitions.find((k) => k.id === id);

  const context: RegistryContext = {
    brandName: (id) => brandLabel(db.brands, id),
    personName: (id) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    campaignName: (id) => db.campaigns.find((c) => c.id === id)?.name ?? id,
    kpiOf,
    governance: governance.records,
    decisions,
  };

  const visible = tests.records.filter((test) => canSeeTest(role, myBrandIds, brandIdsOf(test)));
  const scoped = visible.filter((test) =>
    testInScope(test, governanceOf(test.id), scope, { programs, campaigns: db.campaigns }),
  );

  const writeGovernance = (testId: string, patch: Partial<TestGovernance>): void => {
    if (governance.records.some((g) => g.id === testId)) {
      governance.updateIn(testId, patch);
    } else {
      governance.createIn({ ...governanceOf(testId), ...patch });
    }
  };

  const saveDraft = (draft: TestDraft, existing?: LoopTest): { id: string; approvalsCleared: boolean } => {
    const additionalBrandIds = draft.additionalBrandIds;
    if (!existing) {
      const id = tests.createIn(newTestFromDraft(draft), "EXP-");
      writeGovernance(id, { additionalBrandIds, approvals: [], ...(me ? { createdByStakeholderId: me.id } : {}) });
      return { id, approvalsCleared: false };
    }
    const fields = fieldsFromDraft(draft);
    const before = governanceOf(existing.id);
    const material = isMaterialEdit(existing, brandIdsOf(existing), fields, draftBrandIds(draft));
    tests.updateIn(existing.id, material ? { ...fields, overrideReason: undefined } : fields);
    writeGovernance(existing.id, { additionalBrandIds, approvals: material ? [] : before.approvals });
    return { id: existing.id, approvalsCleared: material && before.approvals.length > 0 };
  };

  /* Report R38: the role of whoever designed the test, so a CMO's own design goes up to the Chief Executive. */
  const designerRoleOf = (test: LoopTest): string | undefined => {
    const designer = governanceOf(test.id).createdByStakeholderId ?? test.ownerStakeholderId;
    return db.stakeholders.find((s) => s.id === designer)?.role;
  };
  const actorRef = { id: me?.id ?? "", role, name: actorName };
  /** Report R38. Who a sign-off waits on: the Chief Executive where the CMO designed the test. */
  const waitingOn = (test: LoopTest, kind: ApprovalKind): string => approvalWaitingOn(kind, designerRoleOf(test));
  /** Report R38, R39. Why this person cannot decide this sign-off, or null. */
  const approvalBlockOf = (test: LoopTest, kind: ApprovalKind): string | null =>
    testApprovalBlock(kind, test, governanceOf(test.id), actorRef, designerRoleOf(test));
  /** Report R38, R39. Approve, send back or reject one sign-off. Returns the refusal, or null. */
  const decideApproval = (test: LoopTest, kind: ApprovalKind, verdict: ReviewVerdict, note = ""): string | null => {
    const result = decideTestApproval(kind, verdict, test, governanceOf(test.id), actorRef, note, designerRoleOf(test));
    if (result.ok === false) return result.error;
    writeGovernance(test.id, result.patch);
    return null;
  };
  const approve = (test: LoopTest, kind: ApprovalKind): string | null => decideApproval(test, kind, "Approved");

  /** Returns what stopped the launch. An empty list means it went ahead. */
  const launch = (test: LoopTest, overrideReason: string): LaunchBlocker[] => {
    const blockers = launchBlockers({ ...test, overrideReason }, governanceOf(test.id), modelsOf(test));
    if (blockers.length === 0 && canRun(test)) {
      tests.updateIn(test.id, launchPatch(test, overrideReason));
      /* XC-001 (U-59): the owner, the brand owners and the analyst hear that the test is live. */
      notify(launchNotices(test, brandIdsOf(test), actor, routablePeople(), DEMO_NOW_ISO));
    }
    return blockers;
  };

  const actor = { id: me?.id ?? role, role, name: actorName };
  /** EXP-001: the owner or the CMO stops a test; the stop is told to the others. */
  const mayStop = (test: LoopTest): boolean => canStopTest(test, actor) && canRun(test);
  /** EXP-001: anyone else who runs tests on the brand asks the owner and the CMO. */
  const mayRequestStop = (test: LoopTest): boolean => canStop(test) && canRun(test) && !canStopTest(test, actor);

  const stop = (test: LoopTest, reason: string): string | undefined => {
    const error = validateStopReason(reason);
    if (error || !mayStop(test)) return error;
    tests.updateIn(test.id, stopPatch(reason));
    notify(stopNotices(test, actor, reason, routablePeople(), DEMO_NOW_ISO));
    return undefined;
  };

  const requestStop = (test: LoopTest, reason: string): string | undefined => {
    const error = validateStopReason(reason);
    if (error || !mayRequestStop(test)) return error;
    notify(stopRequestNotices(test, actor, reason, routablePeople(), DEMO_NOW_ISO));
    return undefined;
  };

  const approveEarlyStop = (test: LoopTest): void => {
    if (canApproveEarlyStop(test, role)) tests.updateIn(test.id, { earlyStopApprovedBy: actorName });
  };

  const close = (test: LoopTest): void => {
    if (canClose(test) && canRun(test)) tests.updateIn(test.id, { status: "Complete" });
  };

  return {
    seed, db, edb, role, me, myBrandIds, actorName, programs, decisions, context, waitingOn,
    tests: tests.records, visible, scoped,
    scopeLabel: scopeText(scope, db),
    /** Role alone: whether this person designs tests at all. */
    canDesign: canRunTest(role, myBrandIds, []),
    governanceOf, brandIdsOf, modelsOf, canRun, kpiOf,
    kpiName: (id: string) => kpiOf(id)?.name ?? id,
    directionOf: (id: string) => kpiOf(id)?.direction ?? ("up" as const),
    saveDraft, approve, approvalBlockOf, decideApproval, launch, stop, requestStop, mayStop, mayRequestStop, approveEarlyStop, close,
  };
}

export type ExperimentsEnv = ReturnType<typeof useExperiments>;
