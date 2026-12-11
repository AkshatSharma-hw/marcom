/**
 * The X3 sweep. Seeded items get the approval rows that carry their open steps; a
 * lapsed sample goes back to the queue; reminders, escalations and re-approvals are
 * raised once. Each step is idempotent against the stored rows; the ref covers a
 * second run before the first write has landed.
 *
 * It runs from the shell: the rows it writes count on other pages, so what they show
 * must not depend on which page was opened first. It reads the whole graph, never
 * the scope.
 */

import { useEffect, useRef } from "react";

import {
  approvalRowsDue, brandOwnerOf, decisionRecords, escalationAlertsDue, escalationFollowUpsDue, escalationsDue, reapprovalsDue, remindersDue, rowForStep, sampleLapsesDue, stageFor,
} from "@/data/enterprise/approvalGov";
import { routablePeople } from "@/data/enterprise/access";
import { getSeedDB } from "@/data/seed";
import type { EntityName } from "@/data/types";
import { useGovData } from "./useGovData";
import { runAsSystem } from "@/store/DataStore";

export function ApprovalGovWatcher() {
  const gov = useGovData();
  const raised = useRef(new Set<string>());
  const { approvals, assets, contents, db, escalations, executionApprovals, assetVersions, graph, items, notifications, pauses, queue, records, nowIso, nowMs, personName, stageOf, titleOf, versionSources } = gov;

  useEffect(() => runAsSystem(() => {
    const once = (id: string, write: () => void) => {
      if (raised.current.has(id)) return;
      raised.current.add(id);
      write();
    };
    /* An approved subject stops counting as approved the moment its approval is void. */
    const revoke = (entity: EntityName, id: string) => {
      if (assets.records.find((a) => a.id === id)?.status === "Approved") assets.updateIn(id, { status: "Intake" });
      else if (contents.records.find((c) => c.id === id)?.status === "Approved") contents.updateIn(id, { status: "In Review", updatedAt: nowIso });
    };

    for (const row of approvalRowsDue(items.records, approvals.records, stageOf)) {
      once(row.id, () => {
        approvals.createIn(row);
        const content = contents.records.find((c) => c.id === row.subjectId);
        if (content && (content.status === "Draft" || content.status === "Rework")) contents.updateIn(content.id, { status: "In Review", updatedAt: row.createdAt });
      });
    }

    for (const lapse of sampleLapsesDue(items.records, nowMs)) {
      if (!approvals.records.some((a) => a.id === lapse.expiredApprovalId)) continue;
      once(`lapse-${lapse.expiredApprovalId}`, () => {
        const item = items.records.find((i) => i.id === lapse.itemId);
        if (!item) return;
        items.updateIn(item.id, lapse.patch);
        approvals.updateIn(lapse.expiredApprovalId, { status: "Expired", updatedAt: nowIso });
        approvals.createIn(rowForStep({ ...item, ...lapse.patch }, lapse.opened, stageOf(item, lapse.opened)));
        notifications.createIn(lapse.notification);
        revoke(lapse.subjectEntity, lapse.subjectId);
      });
    }

    for (const reminder of remindersDue(queue, notifications.records, pauses.records, nowMs)) {
      once(reminder.id, () => notifications.createIn(reminder));
    }

    for (const escalation of escalationsDue(queue, escalations.records, pauses.records, db.stakeholders, nowMs)) {
      once(escalation.id, () => {
        escalations.createIn(escalation);
        if (escalation.source === "Approvals") approvals.updateIn(escalation.rowId, { status: "Escalated", updatedAt: nowIso });
      });
    }

    for (const alert of escalationAlertsDue(escalations.records, queue, notifications.records, personName)) {
      once(alert.id, () => notifications.createIn(alert));
    }

    /* WF-012, AGOV-002: the approver passed over, and a campaign's owner, hear where it went. */
    const ownerOf = (row: { subjectEntity: EntityName; subjectId: string }) =>
      row.subjectEntity === "Campaign"
        ? (db.campaigns.find((c) => c.id === row.subjectId) ?? getSeedDB().campaigns.find((c) => c.id === row.subjectId))?.ownerStakeholderId
        : undefined;
    for (const notice of escalationFollowUpsDue(escalations.records, queue, notifications.records, personName, ownerOf)) {
      once(notice.id, () => notifications.createIn(notice));
    }

    const all = decisionRecords({
      logged: records.records,
      approvals: approvals.records,
      executionApprovals: executionApprovals.records,
      graph,
      versions: versionSources,
      assetVersions: assetVersions.records,
      titleOf,
    });
    const stageOfRecord = (entity: EntityName, id: string, approverId: string) => {
      const role = db.stakeholders.find((s) => s.id === approverId)?.role ?? "Brand Manager";
      return stageFor(entity === "Content" ? contents.records.find((c) => c.id === id)?.workflowId : undefined, role, db.workflows, db.workflowStages);
    };
    const due = reapprovalsDue({
      records: all,
      sources: versionSources,
      rows: queue,
      stageOf: (r) => stageOfRecord(r.subjectEntity, r.subjectId, r.approverStakeholderId),
      at: nowIso,
      /* APPR-003: a changed asset goes back to its brand's own Brand Manager, not to whoever cleared a step of it. */
      approverOf: (r) => (r.subjectEntity === "Asset" ? brandOwnerOf(r.brandId, routablePeople())?.id : undefined),
    });
    for (const { record, row, notification } of due) {
      once(row.id, () => {
        approvals.createIn(row);
        notifications.createIn(notification);
        revoke(record.subjectEntity, record.subjectId);
      });
    }
  }), [approvals, assets, assetVersions.records, contents, db, escalations, executionApprovals.records, graph, items, notifications, nowIso, nowMs, pauses.records, personName, queue, records.records, stageOf, titleOf, versionSources]);

  return null;
}
