/** FR-7.2.04. Every contact's lifecycle stage, and the log of moves. */

import { useState } from "react";
import { History, Users } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Badge } from "@/components/ui/badge";
import { contactView, stageHistoryOf, type StageChange } from "@/data/enterprise/automation";
import { CONSUMER_STAGES, LAPSED_DAYS } from "@/data/enterprise/consumerLifecycle";
import { LIFECYCLE_STAGES, type Individual } from "@/data/enterprise/customerData";
import { fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { MaskedValue, Note, StageBadge } from "./shared";
import { StageDialog } from "./StageDialog";
import type { AutomationEnv } from "./useAutomationEnv";

export function StagesTab({ env, onOpenTab }: { env: AutomationEnv; onOpenTab: (tab: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const people = env.scopedPeople;
  const inScope = new Set(people.map((p) => p.id));
  const log = env.stageLog.records;
  const opened = people.find((p) => p.id === openId);
  const view = (p: Individual) => contactView(p, env.role);
  const brandsOf = (p: Individual) =>
    [...new Set(env.relationships.records.filter((r) => r.individualId === p.id).map((r) => env.brandName(r.brandId)))].join(", ");
  const accountOf = (p: Individual) => {
    const lead = env.leadOf(p.id);
    return lead ? env.accountName(lead.accountId) : "";
  };
  const householdOf = (p: Individual) => env.householdName(p.householdId);
  const lastMove = (p: Individual) => stageHistoryOf(p.id, log).at(-1)?.at ?? "";

  const columns: Column<Individual>[] = [
    {
      key: "name", label: "Contact", sort: (p) => p.name, csv: (p) => p.name,
      cell: (p) => (
        <div>
          <button
            type="button"
            className="rounded-sm text-left text-info transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setOpenId(p.id)}
          >
            {p.name}
          </button>
          {/* AUTO-002: the profile id, so a masked label still points at one person. */}
          <div className="text-xs text-muted-foreground">{p.customerId}</div>
        </div>
      ),
    },
    { key: "email", label: "Email", csv: (p) => view(p).email, cell: (p) => <MaskedValue value={view(p).email} masked={view(p).masked} /> },
    { key: "phone", label: "Phone", csv: (p) => view(p).phone, cell: (p) => <MaskedValue value={view(p).phone} masked={view(p).masked} /> },
    { key: "brands", label: "Brands", csv: brandsOf, cell: brandsOf },
    ...(env.showsLeads ? [{ key: "account", label: "Account", sort: accountOf, csv: accountOf, cell: accountOf }] : []),
    ...(env.showsConsumers ? [{ key: "household", label: "Household", sort: householdOf, csv: householdOf, cell: householdOf }] : []),
    env.consumerLifecycle
      ? {
          /* AUTO-001: the consumer stage, read from the person's orders. */
          key: "stage", label: "Lifecycle stage",
          sort: (p: Individual) => CONSUMER_STAGES.indexOf(env.consumerStage(p)), csv: (p: Individual) => env.consumerStage(p),
          cell: (p: Individual) => <Badge variant="outline" className="font-normal">{env.consumerStage(p)}</Badge>,
        }
      : {
          key: "stage", label: "Lifecycle stage",
          sort: (p: Individual) => LIFECYCLE_STAGES.indexOf(p.lifecycleStage), csv: (p: Individual) => p.lifecycleStage,
          cell: (p: Individual) => <StageBadge stage={p.lifecycleStage} />,
        },
    { key: "moved", label: "Last move", sort: lastMove, csv: lastMove, cell: (p) => (lastMove(p) ? fmtDateShort(lastMove(p)) : "None logged") },
  ];

  const logRows = log.filter((row) => inScope.has(row.individualId));
  const nameOf = (row: StageChange) => env.person(row.individualId)?.name ?? row.individualId;
  const move = (row: StageChange) => (row.from ? `${row.from} to ${row.to}` : `Entered at ${row.to}`);
  const logColumns: Column<StageChange>[] = [
    { key: "at", label: "When", sort: (r) => r.at, csv: (r) => r.at, cell: (r) => `${fmtStamp(r.at)} UTC` },
    { key: "contact", label: "Contact", sort: nameOf, csv: nameOf, cell: nameOf },
    { key: "move", label: "Move", sort: move, csv: move, cell: move },
    { key: "reason", label: "Reason code", sort: (r) => r.reasonCode, csv: (r) => r.reasonCode, cell: (r) => r.reasonCode || "None needed" },
    { key: "by", label: "By", csv: (r) => env.personName(r.actorStakeholderId), cell: (r) => (r.actorStakeholderId ? env.personName(r.actorStakeholderId) : "Seed") },
  ];

  return (
    <div className="space-y-4 pt-2">
      <div className="flex flex-wrap gap-2" data-testid="stage-counts">
        {env.consumerLifecycle
          ? CONSUMER_STAGES.map((stage) => (
              <Badge key={stage} variant="outline" className="font-normal">
                {stage}: {people.filter((p) => env.consumerStage(p) === stage).length}
              </Badge>
            ))
          : LIFECYCLE_STAGES.map((stage) => (
              <Badge key={stage} variant="outline" className="font-normal">
                {stage}: {people.filter((p) => p.lifecycleStage === stage).length}
              </Badge>
            ))}
      </div>
      {env.consumerLifecycle ? (
        <Note>
          A consumer's stage comes from their orders: a Prospect has none, a First purchase one, a Repeat buyer two or more,
          a Loyalty member holds the programme's top tier, and a buyer with no order for {LAPSED_DAYS} days is Lapsed.
        </Note>
      ) : (
        <Note>
          A move forward goes one stage at a time, and a consumer goes from Subscriber to Customer to Advocate.
          A lead needs the MQL score, an MQL needs a logged sales response before SQL, and a move backward needs a reason code.
        </Note>
      )}
      <DataList
        id="automation-contacts"
        rows={people}
        columns={columns}
        text={(p) => `${view(p).searchText} ${p.customerId} ${accountOf(p)}`}
        statusOf={(p) => (env.consumerLifecycle ? env.consumerStage(p) : p.lifecycleStage)}
        statusLabel="stages"
        defaultHidden={["phone"]}
        empty={<EmptyState icon={Users} title="Each contact shows a lifecycle stage here" hint="No contact sits in this scope." action={{ label: "Open triggers", onClick: () => onOpenTab("triggers") }} />}
      />
      <div className="space-y-2">
        <SectionHeading
          icon={<History />}
          title="Stage change log"
          summary={`${plural(logRows.length, "move")} across ${plural(people.length, "contact")}`}
        />
        <DataList
          id="automation-stage-log"
          rows={logRows}
          columns={logColumns}
          text={(r) => `${nameOf(r)} ${move(r)} ${r.reasonCode}`}
          statusOf={(r) => r.to}
          statusLabel="new stages"
          empty={<Note>Each stage move is logged here.</Note>}
        />
      </div>
      {opened && <StageDialog key={opened.id} env={env} person={opened} onClose={() => setOpenId(null)} />}
    </div>
  );
}
