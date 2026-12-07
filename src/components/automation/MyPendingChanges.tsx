/**
 * AUTO-004. The raiser's own held changes on this page: what they changed, who decides,
 * when they raised it and where it stands. Without it a held change only lived in a toast.
 */

import { DEFAULT_LOCALE } from "@/lib/i18n";
import { Clock } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { AUTOMATION_COLLECTIONS } from "@/data/enterprise/automation";
import { CONFIG_APPROVER_ROLES, type ConfigChange } from "@/data/enterprise/orgApproval";
import { fmtDateShort } from "@/lib/format";
import type { AutomationEnv } from "./useAutomationEnv";

const STATE_LABEL: Record<ConfigChange["status"], string> = { Waiting: "Awaiting VP", Approved: "Approved", Rejected: "Rejected" };
const STATE_TONE: Record<ConfigChange["status"], string> = { Waiting: "In review", Approved: "Approved", Rejected: "Rejected" };
const ANY_VP = `${CONFIG_APPROVER_ROLES.slice(0, -1).join(", ")} or ${CONFIG_APPROVER_ROLES[CONFIG_APPROVER_ROLES.length - 1]}`;

export function MyPendingChanges({ env }: { env: AutomationEnv }) {
  const mine = env.configChanges.records
    .filter((c) => c.area === "Automation" && c.raisedBy !== "" && c.raisedBy === env.actorId)
    .sort((a, b) => b.raisedAt.localeCompare(a.raisedAt, DEFAULT_LOCALE));
  if (mine.length === 0) return null;

  const recordName = (c: ConfigChange): string => {
    if (c.recordId === "") return "New record";
    const lists: Record<string, readonly { id: string; name?: string }[]> = {
      [AUTOMATION_COLLECTIONS.triggers]: env.triggers.records,
      [AUTOMATION_COLLECTIONS.rules]: env.rules.records,
    };
    return lists[c.collectionId]?.find((r) => r.id === c.recordId)?.name ?? c.recordId;
  };
  const approver = (c: ConfigChange): string => (c.decidedBy ? env.personName(c.decidedBy) : ANY_VP);

  const columns: Column<ConfigChange>[] = [
    { key: "record", label: "Trigger or rule", sort: recordName, csv: recordName, cell: recordName },
    { key: "change", label: "Change", csv: (c) => c.summary, cell: (c) => <span className="text-xs">{c.summary}</span> },
    { key: "approver", label: "Approver", csv: approver, cell: approver },
    { key: "raised", label: "Raised", sort: (c) => c.raisedAt, csv: (c) => c.raisedAt, cell: (c) => fmtDateShort(c.raisedAt) },
    {
      key: "state", label: "State", sort: (c) => c.status, csv: (c) => STATE_LABEL[c.status],
      cell: (c) => <StatusBadge status={STATE_TONE[c.status]}>{STATE_LABEL[c.status]}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-2" data-testid="my-pending-changes">
      <SectionHeading
        icon={<Clock />}
        title="My pending changes"
        summary={`${mine.filter((c) => c.status === "Waiting").length} awaiting a VP`}
      />
      <DataList id="automation-my-changes" rows={mine} columns={columns} text={(c) => `${recordName(c)} ${c.summary}`} empty={null} />
    </div>
  );
}
