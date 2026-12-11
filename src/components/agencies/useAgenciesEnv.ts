/** The module's shared reads, rights and writes, built once and handed to each tab. */

import { useMemo } from "react";
import { toast } from "sonner";

import { getEnterpriseDB } from "@/data/enterprise";
import {
  AGENCY_COLLECTIONS, agencyInScope, agencyPatch, agencyVisibleTo, canAddAgency, canCompleteManagerTask, canDecideFee, canEditAgency, canReleaseFee,
  canEditContract, contractPatch, decideFeeApproval, decideRateChange, feeApprovalBlock, rateChangeBlock,
  completeManagerTask, confirmOutcome, feeCellRef, feeFromDraft, feeHoldReason, feeState, getAgenciesSeed, managerTaskList,
  releaseFee, releaseNotices, scorecardFromDraft, staleReminders, submitResult, taskDoneText,
  type AgencyActor, type CompleteTaskResult, type AgencyDraft, type AgencyFee, type AgencyListScope, type AgencyManagerTask, type AgencyRecord,
  type AgencyScorecard, type FeeDraft, type FeeResult, type ScorecardDraft,
} from "@/data/enterprise/agencies";
import {
  EXECUTION_COLLECTIONS, assignAgencyTask, getExecutionSeed,
  type AgencyTaskResult, type ExecutionTask, type TaskDraft,
} from "@/data/enterprise/execution";
import { LOOP_COLLECTIONS, getLoopSeed, type LoopTest } from "@/data/enterprise/loop";
import { scopeText } from "@/data/enterprise/programs";
import type { ReviewVerdict } from "@/data/enterprise/orgApproval";
import {
  SCORECARD_COLLECTIONS, SCORECARD_PERIODS, cellFor, currencyOf, currentKpi, getScorecardSeed, scorecardAccess,
  type GovernedKpi, type JudgementFigure, type RefreshRun, type ScorecardContext,
} from "@/data/enterprise/scorecard";
import { getSeedDB } from "@/data/seed";
import type { Campaign, Notification } from "@/data/types";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import type { AgencyScope } from "@/lib/agencyScope";
import { activitiesOf, campaignsTouched } from "@/lib/agencyWorkload";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { useCollection } from "@/store/DataStore";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function useAgenciesEnv() {
  const seed = getAgenciesSeed();
  const scorecard = getScorecardSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<AgencyListScope>(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);

  const records = useHeldCollection<AgencyRecord>(AGENCY_COLLECTIONS.records, seed.records);
  const scorecards = useHeldCollection<AgencyScorecard>(AGENCY_COLLECTIONS.scorecards, seed.scorecards);
  const fees = useHeldCollection<AgencyFee>(AGENCY_COLLECTIONS.fees, seed.fees);
  const managerTasks = useHeldCollection<AgencyManagerTask>(AGENCY_COLLECTIONS.tasks, seed.tasks);
  const campaignTasks = useHeldCollection<ExecutionTask>(EXECUTION_COLLECTIONS.tasks, getExecutionSeed().tasks);
  const judgements = useHeldCollection<JudgementFigure>(SCORECARD_COLLECTIONS.judgements, scorecard.judgements).records;
  const dictionary = useHeldCollection<GovernedKpi>(SCORECARD_COLLECTIONS.dictionary, scorecard.dictionary).records;
  const refreshLog = useHeldCollection<RefreshRun>(SCORECARD_COLLECTIONS.refreshLog, scorecard.refreshLog).records;
  const tests = useHeldCollection<LoopTest>(LOOP_COLLECTIONS.tests, getLoopSeed().tests).records;
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  /* The signed-in person, not the first holder of their role (AGY-002, AGY-003). */
  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actor: AgencyActor = { role, stakeholderId: me?.id ?? "", brandIds: me?.brandIds ?? [] };

  /* Every figure, not the viewer's cut: a fee's state cannot depend on who is looking.
     What the viewer may read of it is decided per row, by `figureVisible`. */
  const access = useMemo(() => scorecardAccess(role, db), [role, db]);
  const ctx = useMemo<ScorecardContext>(
    () => ({ facts: [...scorecard.facts, ...judgements], dictionary, tests, refreshLog, edb, access }),
    [scorecard.facts, judgements, dictionary, tests, refreshLog, edb, access],
  );

  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const brandName = (id: string) => brandLabel(db.brands, id);
  const agencyName = (id: string) => records.records.find((r) => r.id === id)?.name ?? id;
  const periodLabel = (id: string) => SCORECARD_PERIODS.find((p) => p.id === id)?.label ?? id;
  const regionsOf = (id: string) => db.agencies.find((a) => a.id === id)?.regionIds ?? [];
  const campaignsOf = (id: string) => campaignsTouched(db, activitiesOf(db, id));

  /* SC-16 and then the scope switcher. */
  const scoped = records.records.filter(
    (r) => agencyVisibleTo(r, actor) && agencyInScope(r, regionsOf(r.id), campaignsOf(r.id), scope),
  );
  const scopedIds = new Set(scoped.map((r) => r.id));

  const feeRows = fees.records
    .filter((f) => scopedIds.has(f.agencyId) && (!brandId || f.brandId === brandId))
    .map((fee) => {
      const record = records.records.find((r) => r.id === fee.agencyId);
      const cell = cellFor(ctx, feeCellRef(fee));
      const kpi = currentKpi(dictionary, fee.kpiId);
      const direction = kpi?.direction ?? "up";
      return {
        id: fee.id, fee, cell, kpi, direction,
        state: feeState(fee, cell, direction),
        hold: feeHoldReason(fee, cell),
        currency: currencyOf([fee.brandId], edb),
        figureVisible: access.brandIds === null || access.brandIds.has(fee.brandId),
        /* AGY-002: the agency manager, and the CMO on a major partner. Nobody else sees the buttons. */
        decidable: record !== undefined && canDecideFee(record, actor),
        /* Report R30: the finance analyst releases too, so the person who confirmed need not. */
        releasable: record !== undefined && canReleaseFee(record, actor),
        /* Report R30: an added fee waits on the CMO or procurement, never its adder. */
        approvable: feeApprovalBlock(fee, actor) === null,
      };
    });

  const announce = (result: FeeResult, fee: AgencyFee, done: string): FeeResult => {
    if (result.ok === false) {
      toast.error(result.reason);
      return result;
    }
    fees.updateIn(fee.id, result.patch);
    toast.success(done);
    return result;
  };

  return {
    seed, edb, db, role, actor, me, scope, ctx,
    records, scorecards, fees, managerTasks, campaignTasks,
    scopeLabel: scopeText(scope, db),
    scoped, scopedIds, feeRows,
    scopedCards: scorecards.records.filter((c) => scopedIds.has(c.agencyId)),
    scopedManagerTasks: managerTaskList(managerTasks.records, actor).filter((t) => scopedIds.has(t.agencyId)),
    personName, brandName, agencyName, periodLabel, campaignsOf,
    canEdit: (record: AgencyRecord) => canEditAgency(record, actor),
    recordOf: (id: string) => records.records.find((r) => r.id === id),

    /** Report R63: a new agency on the roster, under review and without a contract. */
    canAdd: canAddAgency(role),
    canEditContract: canEditContract(role),
    addRecord: (draft: AgencyDraft): string | null => {
      if (!canAddAgency(role)) {
        toast.error("Only the agency manager or the CMO adds an agency.");
        return null;
      }
      const { status: _status, majorPartner: _major, ...fields } = draft;
      return records.createIn({
        ...fields, name: draft.name.trim(), feeTerms: draft.feeTerms.trim(),
        contractReference: canEditContract(role) ? draft.contractReference.trim() : "",
        status: "Under review", majorPartner: false,
      }, "AGY-");
    },
    /** Report R63: procurement enters the contract on a record it does not otherwise edit. */
    saveContract: (record: AgencyRecord, draft: AgencyDraft): boolean => {
      const patch = contractPatch(draft, role);
      if (Object.keys(patch).length === 0) {
        toast.error("Procurement (the Executive) or the CMO holds the contract.");
        return false;
      }
      records.updateIn(record.id, patch);
      return true;
    },
    saveRecord: (record: AgencyRecord, draft: AgencyDraft) => {
      const patch = agencyPatch(draft, record, role, actor.stakeholderId);
      records.updateIn(record.id, patch);
      for (const task of staleReminders({ ...record, ...patch }, managerTasks.records)) {
        managerTasks.updateIn(task.id, { status: "Done" });
      }
    },
    saveScorecard: (agencyId: string, draft: ScorecardDraft) => {
      const card = scorecardFromDraft(agencyId, draft, actor.stakeholderId);
      if (scorecards.records.some((c) => c.id === card.id)) scorecards.updateIn(card.id, card);
      else scorecards.createIn(card);
    },
    createFee: (agencyId: string, draft: FeeDraft) => fees.createIn(feeFromDraft(agencyId, draft, actor.stakeholderId), "FEE-"),
    /** Report R30, R39. Approve, send back or reject a fee someone else added. */
    decideFeeApproval: (fee: AgencyFee, verdict: ReviewVerdict, note: string): FeeResult =>
      announce(decideFeeApproval(fee, verdict, actor, note), fee,
        verdict === "Approved" ? `${fee.label} approved.` : verdict === "Rejected" ? `${fee.label} rejected.` : `${fee.label} sent back for changes.`),
    /** Report R30. Approve or reject a rate change someone else raised. */
    decideRateChange: (record: AgencyRecord, verdict: "Approved" | "Rejected", note: string): string | null => {
      const result = decideRateChange(record, verdict, actor, note);
      if (result.ok === false) {
        toast.error(result.reason);
        return result.reason;
      }
      records.updateIn(record.id, result.patch);
      toast.success(verdict === "Approved" ? `New fee terms for ${record.name} approved.` : `Rate change for ${record.name} rejected.`);
      return null;
    },
    rateChangeBlock: (record: AgencyRecord) => rateChangeBlock(record, actor),
    confirmFee: (row: { fee: AgencyFee; cell: Parameters<typeof confirmOutcome>[2] }): FeeResult => {
      const record = records.records.find((r) => r.id === row.fee.agencyId);
      if (!record) return announce({ ok: false, reason: "This fee's agency is no longer on the roster." }, row.fee, "");
      return announce(confirmOutcome(row.fee, record, row.cell, actor), row.fee, "Outcome confirmed.");
    },
    releaseFee: (row: { fee: AgencyFee; cell: Parameters<typeof confirmOutcome>[2]; direction: "up" | "down"; currency: string }, note = ""): FeeResult => {
      const record = records.records.find((r) => r.id === row.fee.agencyId);
      if (!record) return announce({ ok: false, reason: "This fee's agency is no longer on the roster." }, row.fee, "");
      const held = feeState(row.fee, row.cell, row.direction) === "Held";
      const result = announce(releaseFee(row.fee, record, row.cell, row.direction, actor, undefined, note), row.fee,
        held ? "Fee released before its outcome was confirmed; the CMO is told. Simulated: no payment was sent." : "Fee released. Simulated: no payment was sent.");
      if (result.ok) {
        const notices = releaseNotices({
          fee: { ...row.fee, ...result.patch }, record, currency: row.currency, people: db.stakeholders,
          actor: { id: actor.stakeholderId, name: personName(actor.stakeholderId) },
        });
        for (const notice of notices) notifications.createIn(notice);
      }
      return result;
    },
    submitFeeResult: (fee: AgencyFee, input: { value: string; note: string }, agency: AgencyScope | null) =>
      announce(submitResult(fee, input, agency, actor.stakeholderId), fee, "Result submitted for confirmation."),
    assignTask: (record: AgencyRecord, campaign: Campaign, draft: TaskDraft): AgencyTaskResult => {
      const result = assignAgencyTask(draft, record, campaign, campaignTasks.records);
      if (result.ok) campaignTasks.createIn(result.task, "TSK-");
      return result;
    },
    canCompleteTask: (task: AgencyManagerTask) => canCompleteManagerTask(task, actor),
    completeManagerTask: (task: AgencyManagerTask, note: string): CompleteTaskResult => {
      const result = completeManagerTask({
        task, actor, actorName: personName(actor.stakeholderId), note, notifications: notifications.records,
      });
      if (result.ok === false) {
        toast.error(result.reason);
        return result;
      }
      managerTasks.updateIn(task.id, result.patch);
      for (const notice of result.notifications) notifications.createIn(notice);
      for (const id of result.readIds) notifications.updateIn(id, { read: true });
      toast.success(taskDoneText(task, agencyName(task.agencyId)));
      return result;
    },
  };
}

export type AgenciesEnv = ReturnType<typeof useAgenciesEnv>;
export type FeeRow = AgenciesEnv["feeRows"][number];
