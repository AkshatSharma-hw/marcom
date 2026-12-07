/** FR-X3.04. Every decision: approver, date, comment and the version it covers. */

import { Link } from "react-router-dom";
import { ScrollText } from "lucide-react";

import { Section } from "@/components/execution/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import type { ApprovalRecord } from "@/data/enterprise/approvalGov";
import { fmtStamp } from "@/lib/format";
import { RecordBadge } from "./shared";
import type { ApprovalGovEnv } from "./useApprovalGovEnv";
import { useRestrictedRedactor } from "@/lib/useRestrictedRedactor";

export function RecordTab({ env, onOpenQueue }: { env: ApprovalGovEnv; onOpenQueue: () => void }) {
  const { gov } = env;
  /* A row's title is its subject's name, resolved for the whole queue without
     knowing who reads it. An approval on a Restricted communication is masked here. */
  const redact = useRestrictedRedactor();
  const stateOf = (r: ApprovalRecord) => env.stateOfRecord(r.id);
  const columns: Column<ApprovalRecord>[] = [
    {
      key: "subject", label: "Subject", sort: (r) => redact(r.title), csv: (r) => redact(r.title),
      cell: (r) => (
        <div>
          {(() => { const row = env.rowOf(r.approvalId); return row?.href && env.opensRecord(row); })()
            ? <Link to={env.rowOf(r.approvalId)?.href ?? ""} className="font-medium text-info hover:underline">{redact(r.title)}</Link>
            : <span className="font-medium">{redact(r.title)}</span>}
          <div className="text-xs text-muted-foreground">{r.approvalId}</div>
        </div>
      ),
    },
    { key: "decision", label: "Decision", sort: (r) => r.decision, csv: (r) => r.decision, cell: (r) => <StatusBadge status={r.decision} className="whitespace-nowrap" /> },
    { key: "approver", label: "Approver", sort: (r) => gov.personName(r.approverStakeholderId), csv: (r) => gov.personName(r.approverStakeholderId), cell: (r) => gov.personName(r.approverStakeholderId) },
    { key: "date", label: "Date", sort: (r) => r.decidedAt, csv: (r) => r.decidedAt, cell: (r) => <span className="whitespace-nowrap text-xs">{fmtStamp(r.decidedAt)} UTC</span> },
    { key: "comment", label: "Comment", csv: (r) => r.comment, cell: (r) => <span className="text-xs">{r.comment || "No comment"}</span> },
    { key: "version", label: "Version", sort: (r) => r.versionLabel, csv: (r) => r.versionLabel, cell: (r) => r.versionLabel },
    { key: "state", label: "Does it still stand", sort: stateOf, csv: stateOf, cell: (r) => <RecordBadge state={stateOf(r)} /> },
  ];

  return (
    <Section
      title="Approval record"
      hint="Read only. If an item changes after approval, the approval no longer covers it: a new request opens on the new version, and the item stops counting as approved until it is decided."
    >
      <DataList
        id="approvalgov-records"
        rows={env.scopedRecords}
        columns={columns}
        text={(r) => `${redact(r.title)} ${r.comment} ${gov.personName(r.approverStakeholderId)}`}
        statusOf={stateOf}
        statusLabel="states"
        empty={<EmptyState icon={ScrollText} title="No decisions in this scope yet" hint="This record lists every approval decision, with its approver, date, comment and version." action={{ label: "Open the queue", onClick: onOpenQueue }} />}
      />
    </Section>
  );
}
