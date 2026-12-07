/** FR-5.1.03. Every channel line of the brand, with its criteria and approval state. */

import { useState } from "react";
import { ListChecks } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { STAGE_LABELS, lineState, type ChannelLine } from "@/data/enterprise/channels";
import { fmtDateShort } from "@/lib/format";
import { ownerScopeOf } from "@/data/enterprise/accessOwnerScope";
import { LineDialog } from "./LineDialog";
import { LineStateBadge, Money } from "./shared";
import type { ChannelsEnv } from "./useChannelsEnv";

export function LinesTab({ env, onOpenTab }: { env: ChannelsEnv; onOpenTab: (tab: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = env.plan.find((l) => l.id === openId);

  const channelName = (line: ChannelLine) => env.channelOf(line.channelId)?.name ?? line.channelId;
  const persona = (line: ChannelLine) => (line.personaId ? env.personaName(line.personaId) : "All personas");
  const state = (line: ChannelLine) => lineState(line, env.budgetRows);

  const columns: Column<ChannelLine>[] = [
    {
      key: "channel",
      label: "Channel",
      cell: (l) => (
        <button type="button" className="text-left text-info underline" onClick={() => setOpenId(l.id)}>{channelName(l)}</button>
      ),
      sort: channelName,
      csv: channelName,
    },
    { key: "segment", label: "Segment", cell: (l) => env.segmentName(l.segmentId), sort: (l) => env.segmentName(l.segmentId), csv: (l) => env.segmentName(l.segmentId) },
    { key: "owner", label: "Owner scope", cell: (l) => ownerScopeOf(l), sort: (l) => ownerScopeOf(l), csv: (l) => ownerScopeOf(l) },
    { key: "stage", label: "Stage", cell: (l) => STAGE_LABELS[l.stage], sort: (l) => STAGE_LABELS[l.stage], csv: (l) => STAGE_LABELS[l.stage] },
    { key: "persona", label: "Persona", cell: persona, sort: persona, csv: persona },
    { key: "budget", label: "Budget", right: true, money: env.currency, cell: (l) => <Money env={env} value={l.budget} />, sort: (l) => (env.budgetHidden ? 0 : l.budget), csv: (l) => env.csvMoney(l.budget) },
    { key: "criteria", label: "Criteria", right: true, cell: (l) => l.criteria.length, sort: (l) => l.criteria.length, csv: (l) => l.criteria.length },
    {
      key: "review",
      label: "Review date",
      cell: (l) => (l.reviewDate ? fmtDateShort(l.reviewDate) : <span className="text-destructive">Not set</span>),
      sort: (l) => l.reviewDate,
      csv: (l) => l.reviewDate,
    },
    { key: "state", label: "State", cell: (l) => <LineStateBadge state={state(l)} />, sort: state, csv: state },
    { key: "hypothesis", label: "Hypothesis", cell: (l) => l.hypothesis, csv: (l) => l.hypothesis },
  ];

  return (
    <div className="pt-2">
      <DataList
        id="channels-lines"
        rows={env.plan}
        columns={columns}
        defaultHidden={["hypothesis"]}
        text={(l) => `${channelName(l)} ${env.segmentName(l.segmentId)} ${persona(l)} ${l.hypothesis}`}
        statusOf={state}
        statusLabel="states"
        empty={
          <EmptyState
            icon={ListChecks}
            title="Channel lines fund a channel for a segment and stage"
            action={{ label: "Open the mix planner", onClick: () => onOpenTab("planner") }}
          />
        }
      />
      {open && (
        <LineDialog
          key={open.id}
          env={env}
          target={{ segmentId: open.segmentId, stage: open.stage, line: open }}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}
