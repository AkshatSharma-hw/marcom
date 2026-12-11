/**
 * The module's shared reads, rights and writes, built once and handed to each tab.
 * Every rule is in `src/data/enterprise/integrations.ts`; each write here checks it
 * again, so a blocked action stays blocked however it is reached.
 */

import type { AppRole } from "@/data/types";
import { useMemo } from "react";
import { toast } from "sonner";
import { useConfigHold } from "@/components/approvals/useConfigHold";

import {
  DATA_COLLECTIONS, connectorAlertsDue, getCustomerDataSeed, type Connector,
} from "@/data/enterprise/customerData";
import {
  INTEGRATION_COLLECTIONS, approveChange, canConfigure, changeDecidedNotice, canRaiseChange, canReviewSecurity, canWithdraw,
  connectorAlertView, connectorInScope, coverageBlockers, coverageLabel, decisionBlockers, enableBlockers,
  getIntegrationsSeed, lastErrorOf, markSecurityReviewed, needsRecovery, operateBlockers, ownerBlockers,
  ownerCandidates, raiseChange, rejectChange, retryBlockers, runReplay, runRetry, runsOf, simulateFailedRun,
  stakeholderForRole, validateChangeDraft, validateRejection, validateReplay, withdrawChange,
  type ChangeDraft, type ChangeRequest, type ConnectorMapping, type ConnectorRun, type ConnectorThreshold,
  type DraftErrors, type IntegrationScope, type ReplayDraft, type TargetTable, changeApproverName } from "@/data/enterprise/integrations";
import { needsVpApproval } from "@/data/enterprise/orgApproval";
import { scopeText } from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { feedRecoveredNotices } from "@/data/enterprise/retailHandoffs";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import type { DecisionEvent } from "@/lib/notify";
import { useCollection } from "@/store/DataStore";

const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);

export function useIntegrationsEnv() {
  const seed = getIntegrationsSeed();
  const db = useLiveDB();
  const { role } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<IntegrationScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const connectorRows = useHeldCollection<Connector>(DATA_COLLECTIONS.connectors, getCustomerDataSeed().connectors);
  const connectors = useConfigHold(connectorRows, DATA_COLLECTIONS.connectors, "Integrations");
  /* U-67, INTEG-002: a run's outcome (status, last run, last error) is not configuration, so
     a retry, replay or simulated failure by the specialist lands at once. Owner, enablement
     and coverage still go through the hold above. */
  const recordRunState = (id: string, patch: Partial<Connector>) => connectorRows.updateIn(id, patch);
  const mappings = useHeldCollection<ConnectorMapping>(INTEGRATION_COLLECTIONS.mappings, seed.mappings);
  const runs = useHeldCollection<ConnectorRun>(INTEGRATION_COLLECTIONS.runs, seed.runs);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const targets = useHeldCollection<TargetTable>(INTEGRATION_COLLECTIONS.targets, seed.targets);
  const changes = useHeldCollection<ChangeRequest>(INTEGRATION_COLLECTIONS.changes, seed.changes);

  const actorId = stakeholderForRole(role, db.stakeholders);
  const candidates = ownerCandidates(db.stakeholders);
  const personName = (id: string): string => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  /* INTEG-001: the person holding a role, named on a change routed to that role. */
  const personOfRole = (r: AppRole): string | undefined => db.stakeholders.find((s) => s.role === r)?.name;
  const brandName = (id: string): string => brandLabel(db.brands, id);
  const connectorOf = (id: string) => connectors.records.find((c) => c.id === id) as Connector;
  const connectorName = (id: string): string => connectors.records.find((c) => c.id === id)?.name ?? id;
  const mappingOf = (id: string) => mappings.records.find((m) => m.connectorId === id) as ConnectorMapping;
  const tableOf = (id: string) => targets.records.find((t) => t.connectorId === id) as TargetTable;
  const thresholdOf = (id: string) => seed.thresholds.find((t) => t.connectorId === id) as ConnectorThreshold;
  const runsFor = (id: string) => runsOf(id, runs.records);

  const scoped = connectors.records.filter((c) => connectorInScope(c, scope));
  const inScope = new Set(scoped.map((c) => c.id));
  const canRaise = canRaiseChange(role, actorId, connectors.records);
  /* A held edit changes nothing yet, and `useConfigHold` has already said so. The
     message that the edit took effect is for an edit that did. */
  const held = needsVpApproval(role);

  const refuse = (message: string): false => {
    toast.error(message);
    return false;
  };

  /* XC-001: a decided change tells the person who raised it, never the decider. */
  const tellRaiser = (change: ChangeRequest, event: DecisionEvent, note: string) => {
    const notice = changeDecidedNotice({ change, connectorName: connectorName(change.connectorId), event, deciderName: personName(actorId), note, at: DEMO_NOW_ISO });
    if (notice && !notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
  };

  const write = {
    /** FR-X7.01 */
    assignOwner(connector: Connector, ownerId: string) {
      if (!canConfigure(role)) return refuse("Only a Platform Admin can assign an owner.");
      const [blocker] = ownerBlockers(ownerId, candidates);
      if (blocker) return refuse(blocker);
      connectors.updateIn(connector.id, { ownerStakeholderId: ownerId });
      if (!held) toast.success(`${personName(ownerId)} now owns ${connector.name}.`);
      return true;
    },
    setEnabled(connector: Connector, enabled: boolean) {
      if (!canConfigure(role)) return refuse("Only a Platform Admin can enable or disable a connector.");
      const [blocker] = enabled ? enableBlockers(connector) : [];
      if (blocker) return refuse(blocker);
      connectors.updateIn(connector.id, { enabled });
      if (!held) toast.success(`${connector.name} ${enabled ? "enabled" : "disabled"}.`);
      return true;
    },
    setCoverage(connector: Connector, brandIds: string[]) {
      if (!canConfigure(role)) return refuse("Only a Platform Admin can change brand coverage.");
      const [blocker] = coverageBlockers(connector, brandIds);
      if (blocker) return refuse(blocker);
      connectors.updateIn(connector.id, { brandIds });
      if (!held) toast.success(`${connector.name} now covers ${coverageLabel({ brandIds }, brandName)}.`);
      return true;
    },

    /** FR-X7.03. Writes the failure; `ConnectorAlertWatcher` decides on the alert. */
    simulateFailure(connector: Connector) {
      const [blocker] = operateBlockers(role, actorId, connector);
      if (blocker) return refuse(blocker);
      const { run, connectorPatch } = simulateFailedRun({
        connector, runs: runs.records, threshold: thresholdOf(connector.id), actorId,
      });
      runs.createIn(run);
      recordRunState(connector.id, connectorPatch);
      toast.warning(`Simulated a failed run on ${connector.name}.`);
      return true;
    },

    /** FR-X7.04 */
    retry(connector: Connector) {
      const [blocker] = retryBlockers(role, actorId, connector, runsFor(connector.id));
      if (blocker) return refuse(blocker);
      const table = tableOf(connector.id);
      const result = runRetry({ connector, runs: runs.records, mapping: mappingOf(connector.id), table, actorId });
      runs.createIn(result.run);
      targets.updateIn(table.id, { rows: result.rows });
      recordRunState(connector.id, result.connectorPatch);
      /* CMRC-001, WF-007 step 7: whoever told the owner about the failure hears it is back. */
      for (const n of feedRecoveredNotices(connector, notifications.records, DEMO_NOW_ISO)) notifications.createIn(n);
      toast.success(
        `${connector.name} is healthy. ${result.run.rowsWritten} rows written, ${result.run.rowsSkipped} skipped as duplicates.`,
      );
      return true;
    },
    replay(connector: Connector, draft: ReplayDraft): DraftErrors {
      const [blocker] = operateBlockers(role, actorId, connector);
      if (blocker) return { from: blocker };
      const errors = validateReplay(draft, runsFor(connector.id));
      if (hasErrors(errors)) return errors;
      const table = tableOf(connector.id);
      const result = runReplay({ connector, runs: runs.records, mapping: mappingOf(connector.id), table, actorId, draft });
      runs.createIn(result.run);
      targets.updateIn(table.id, { rows: result.rows });
      recordRunState(connector.id, result.connectorPatch);
      toast.success(`Replay finished. ${result.run.rowsWritten} rows written, ${result.run.rowsSkipped} skipped as duplicates.`);
      return {};
    },

    /** FR-X7.05. Writes a request and nothing else. */
    raise(connector: Connector, draft: ChangeDraft): DraftErrors {
      if (!canRaise) return { connector: "Only a Platform Admin or a system owner can propose a change." };
      const mapping = mappingOf(connector.id);
      const errors = validateChangeDraft(draft, connector, mapping, changes.records);
      if (hasErrors(errors)) return errors;
      const change = raiseChange(draft, connector, mapping, changes.records, actorId, role);
      changes.createIn(change);
      toast.success(`${change.id} raised. It waits on ${changeApproverName(change, connector, personName, personOfRole)}.`);
      return {};
    },
    approve(change: ChangeRequest, note: string) {
      const connector = connectorOf(change.connectorId);
      const [blocker] = decisionBlockers(change, connector, actorId, personName, role);
      if (blocker) return refuse(blocker);
      const mapping = mappingOf(connector.id);
      const outcome = approveChange(change, mapping, actorId, note);
      changes.updateIn(change.id, outcome.change);
      if (outcome.connector) connectors.updateIn(connector.id, outcome.connector);
      if (outcome.mapping) mappings.updateIn(mapping.id, outcome.mapping);
      tellRaiser(change, outcome.event, note);
      toast.success(`${change.id} approved and deployed (simulated).`);
      return true;
    },
    reject(change: ChangeRequest, note: string): DraftErrors {
      const [blocker] = decisionBlockers(change, connectorOf(change.connectorId), actorId, personName, role);
      if (blocker) return { note: blocker };
      const errors = validateRejection(note);
      if (hasErrors(errors)) return errors;
      const outcome = rejectChange(change, actorId, note);
      changes.updateIn(change.id, outcome.change);
      tellRaiser(change, outcome.event, note);
      toast.success(`${change.id} rejected. The live configuration stays as it was.`);
      return {};
    },
    withdraw(change: ChangeRequest) {
      if (!canWithdraw(change, actorId)) return refuse("Only the person who raised a waiting change can withdraw it.");
      changes.updateIn(change.id, withdrawChange(change, actorId));
      toast.success(`${change.id} withdrawn.`);
      return true;
    },
    reviewSecurity(change: ChangeRequest) {
      if (!canReviewSecurity(role, change)) return refuse("Security review is already recorded, or is not yours to record.");
      changes.updateIn(change.id, markSecurityReviewed(change, actorId));
      toast.success(`Security review recorded on ${change.id}.`);
      return true;
    },
  };

  return {
    db, role, actorId, scope, candidates, write, personOfRole,
    connectors, mappings, runs, targets, changes,
    scoped,
    scopeLabel: scopeText(scope, db),
    scopedRuns: runs.records.filter((r) => inScope.has(r.connectorId)),
    scopedChanges: changes.records.filter((c) => inScope.has(c.connectorId)),
    canConfigure: canConfigure(role),
    canRaise,
    /* The watcher raises these. They are read here only to show that none is due. */
    alertsDue: connectorAlertsDue(connectors.records, db.notifications),
    alertOf: (connector: Connector) => connectorAlertView(connector, db.notifications, personName),
    lastErrorFor: (connector: Connector) => lastErrorOf(connector, runsFor(connector.id)),
    needsRecoveryFor: (connector: Connector) => needsRecovery(connector, runsFor(connector.id)),
    retryBlockersFor: (connector: Connector) => retryBlockers(role, actorId, connector, runsFor(connector.id)),
    operateBlockersFor: (connector: Connector) => operateBlockers(role, actorId, connector),
    personName, brandName, connectorName, connectorOf, mappingOf, tableOf, thresholdOf, runsFor,
  };
}

export type IntegrationsEnv = ReturnType<typeof useIntegrationsEnv>;
