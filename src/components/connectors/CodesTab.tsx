/** FR-5.3.02. Every code and link with its status and usage, flagged when used out of window. */

import { useState } from "react";
import { Plus, Ticket } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty, OpenRowButton } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ganttTone } from "@/components/platform/tones";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  codeAddress, codeState, outsideWindowUses, usageCount, type CodeState, type TrackingCode,
} from "@/data/enterprise/connectors";
import { outsideWindowLine } from "@/data/enterprise/retailHandoffs";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { CodeDetailSheet } from "./CodeDetailSheet";
import { CodeDialog } from "./CodeDialogs";
import { CodeStateBadge } from "./shared";
import { CODE_TONE } from "./tones";
import type { ConnectorsEnv } from "./useConnectorsEnv";

interface CodeRow extends TrackingCode {
  state: CodeState;
  usage: number;
  outside: number;
}

/* A flagged code is its own card, as it is its own entry in the list's status filter. */
const OUTSIDE = "Outside window";
const STATES: readonly CodeState[] = ["Live", "Scheduled", "Paused", "Ended"];
type Bucket = "all" | CodeState | typeof OUTSIDE;
type View = "list" | "timeline";

const bucketOf = (row: CodeRow): CodeState | typeof OUTSIDE => (row.outside > 0 ? OUTSIDE : row.state);

export function CodesTab({ env }: { env: ConnectorsEnv }) {
  const [issuing, setIssuing] = useState(false);
  const [bucket, setBucket] = useState<Bucket>("all");
  const [view, setView] = useState<View>("list");
  const [openId, setOpenId] = useState("");
  const [pausing, setPausing] = useState<TrackingCode | null>(null);
  const canIssue = env.brandOptions.some((id) => env.editableChannels(id).length > 0);

  const rows = env.visibleCodes.map((code): CodeRow => {
    const campaign = env.campaignOf(code.campaignId);
    return {
      ...code,
      state: codeState(code, campaign),
      usage: usageCount(code),
      outside: outsideWindowUses(code, campaign).reduce((total, use) => total + use.count, 0),
    };
  });
  const flagged = rows.filter((r) => r.outside > 0);
  const shown = bucket === "all" ? rows : rows.filter((r) => bucketOf(r) === bucket);
  /* Read from the live list by id, so the sheet follows a use recorded behind it. */
  const opened = env.visibleCodes.find((c) => c.id === openId);

  /* One row per code against its campaign's window, a diamond on each day a use
     was recorded. Built from the same rows as the list, so scope and the
     agency's assigned campaigns hold here without being restated. */
  const timeline = (): { groups: GanttGroup[]; start: string; end: string } => {
    const byCampaign = new Map<string, CodeRow[]>();
    for (const row of shown) byCampaign.set(row.campaignId, [...(byCampaign.get(row.campaignId) ?? []), row]);
    const dates: string[] = [];
    const groups = [...byCampaign.entries()]
      .sort(([a], [b]) => {
        const first = env.campaignName(a);
        const second = env.campaignName(b);
        return first.localeCompare(second, DEFAULT_LOCALE);
      })
      .map(([campaignId, codes]): GanttGroup => {
        const campaign = env.campaignOf(campaignId);
        if (campaign) dates.push(campaign.startDate, campaign.endDate);
        return {
          id: campaignId || "none",
          label: env.campaignName(campaignId) || "No campaign",
          summary: campaign ? `Window ${windowOf(codes[0])}` : "No campaign window",
          rows: codes.map((code) => {
            const outside = outsideWindowUses(code, campaign);
            for (const use of code.uses) dates.push(use.on);
            return {
              id: code.id,
              label: <span className="font-mono">{codeAddress(code)}</span>,
              sub: `${env.channelName(code.channelId)} · ${code.kind}`,
              bars: campaign
                ? [{
                    id: code.id,
                    start: campaign.startDate,
                    end: campaign.endDate,
                    label: plural(code.usage, "use"),
                    tone: ganttTone(CODE_TONE[code.state]),
                    detail: code.outside > 0 ? `${code.state} · ${plural(code.outside, "use")} outside window` : code.state,
                    onSelect: () => setOpenId(code.id),
                  }]
                : [],
              milestones: code.uses.map((use, index) => ({
                id: `${code.id}-${index}`,
                date: use.on,
                label: `${codeAddress(code)}: ${plural(use.count, "use")}${outside.includes(use) ? " outside window" : ""}`,
                tone: outside.includes(use) ? "destructive" as const : "success" as const,
              })),
            };
          }),
        };
      });
    const sorted = [...dates].sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
    return { groups, start: sorted[0] ?? TODAY, end: sorted[sorted.length - 1] ?? TODAY };
  };

  const windowOf = (code: TrackingCode) => {
    const campaign = env.campaignOf(code.campaignId);
    return campaign ? `${fmtDateShort(campaign.startDate)} to ${fmtDateShort(campaign.endDate)}` : "No campaign";
  };

  const columns: Column<CodeRow>[] = [
    {
      key: "code",
      label: "Code or link",
      cell: (r) => (
        <span>
          <span className="font-mono text-xs">{codeAddress(r)}</span>
          <span className="block text-xs text-muted-foreground">{r.kind}</span>
        </span>
      ),
      sort: (r) => r.value,
      csv: (r) => codeAddress(r),
    },
    { key: "channel", label: "Channel", cell: (r) => env.channelName(r.channelId), sort: (r) => env.channelName(r.channelId), csv: (r) => env.channelName(r.channelId) },
    {
      key: "campaign",
      label: "Campaign",
      cell: (r) => (
        <span>
          {env.campaignName(r.campaignId)}
          <span className="block text-xs text-muted-foreground">{windowOf(r)}</span>
        </span>
      ),
      sort: (r) => env.campaignName(r.campaignId),
      csv: (r) => `${env.campaignName(r.campaignId)} (${windowOf(r)})`,
    },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "product", label: "Product", cell: (r) => env.productName(r.productId), sort: (r) => env.productName(r.productId), csv: (r) => env.productName(r.productId) },
    { key: "persona", label: "Persona", cell: (r) => env.personaName(r.personaId), sort: (r) => env.personaName(r.personaId), csv: (r) => env.personaName(r.personaId) },
    { key: "status", label: "Status", cell: (r) => <CodeStateBadge state={r.state} />, sort: (r) => r.state, csv: (r) => r.state },
    { key: "usage", label: "Usage", right: true, cell: (r) => r.usage.toLocaleString(DEFAULT_LOCALE), sort: (r) => r.usage, csv: (r) => r.usage },
    {
      key: "flag",
      label: "Window check",
      cell: (r) =>
        r.outside > 0
          ? <StatusBadge status="Failed">{plural(r.outside, "use")} outside window</StatusBadge>
          : <span className="text-xs text-muted-foreground">In window</span>,
      sort: (r) => r.outside,
      csv: (r) => (r.outside > 0 ? `${r.outside} outside window` : "In window"),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => (env.canEdit(r.channelId, r.brandId) || env.canPause(r)) && (
        <div className="flex gap-1">
          {env.canPause(r) && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`${r.paused ? "Resume" : "Pause"} ${r.value}`}
              onClick={() => {
                /* CONN-008: a pause stops shoppers' codes, so it is confirmed with a reason. */
                if (!r.paused) return setPausing(r);
                env.setCodePaused(r.id, false);
                toast.success("Code resumed", { description: `${r.value} is accepted again. Its owners were told.` });
              }}
            >
              {r.paused ? "Resume" : "Pause"}
            </Button>
          )}
        </div>
      ),
    },
    {
      key: "details",
      label: "Details",
      cell: (r) => <OpenRowButton label={`Open details of ${r.value}`} onClick={() => setOpenId(r.id)} />,
    },
  ];

  const chart = view === "timeline" && shown.length > 0 ? timeline() : null;

  return (
    <div className="space-y-3">
      {flagged.length > 0 && (
        <div role="status" data-testid="codes-flagged" className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <p>{plural(flagged.length, "code")} used outside the campaign window. Check whether the code leaked or the window is wrong.</p>
          {/* CONN-005: each code by name, when it was used, its window and who checks it. */}
          <ul className="space-y-0.5">
            {flagged.map((r) => {
              const campaign = env.campaignOf(r.campaignId);
              const owner = campaign?.ownerStakeholderId ? env.personName(campaign.ownerStakeholderId) : "";
              return (
                <li key={r.id} data-testid="codes-flagged-line" data-row-id={r.id}>
                  <button type="button" className="text-left underline" onClick={() => setOpenId(r.id)}>
                    {outsideWindowLine(r, outsideWindowUses(r, campaign), campaign, owner)}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {rows.length > 0 && (
        <>
          <StatusFilterCards<Bucket>
            label="Filter codes and links by status"
            value={bucket}
            onChange={setBucket}
            options={[
              { value: "all", label: "All codes and links", count: rows.length },
              ...STATES.map((value) => ({
                value,
                label: value,
                count: rows.filter((r) => bucketOf(r) === value).length,
                // The card takes the colour of the status pill in the grid.
                tone: filterTone(CODE_TONE[value]),
              })),
              { value: OUTSIDE, label: OUTSIDE, count: flagged.length, tone: "destructive" as const },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {view === "timeline"
                ? "Each code against its campaign's window, with a mark on every day a use was recorded. Select a bar to open the code."
                : "Every code and link with its campaign window, status and usage."}
            </p>
            <SegmentedToggle<View>
              label="Codes view"
              value={view}
              onChange={setView}
              options={[{ value: "list", label: "List" }, { value: "timeline", label: "Timeline" }]}
            />
          </div>
        </>
      )}
      {view === "timeline" && rows.length > 0 ? (
        chart ? (
          <GanttChart
            label="Codes and links against their campaign windows"
            rowHeader="Code or link"
            start={chart.start}
            end={chart.end}
            groups={chart.groups}
            legend={[
              { label: "Live", tone: "success" },
              { label: "Scheduled or paused", tone: "info" },
              { label: "Ended", tone: "neutral" },
              { label: "Use outside window", tone: "destructive" },
            ]}
          />
        ) : (
          <FilteredEmpty onClear={() => setBucket("all")}>No code or link in this scope has that status.</FilteredEmpty>
        )
      ) : (
        <DataList
          id="connector-codes"
          rows={shown}
          outside={{ total: rows.length, active: bucket !== "all", onClear: () => setBucket("all"), keepStatusFilter: true }}
          columns={columns}
          text={(r) => `${r.value} ${env.channelName(r.channelId)} ${env.campaignName(r.campaignId)} ${env.personaName(r.personaId)}`}
          statusOf={(r) => (r.outside > 0 ? "Outside window" : r.state)}
          defaultHidden={["brand"]}
          empty={
            rows.length > 0 ? (
              <FilteredEmpty onClear={() => setBucket("all")}>No code or link in this scope has that status.</FilteredEmpty>
            ) : (
              <EmptyState
                icon={Ticket}
                title="No codes or links in this scope"
                hint="Promo codes and redirect links tie a channel's results to one campaign."
                action={canIssue ? { label: "Issue a code", onClick: () => setIssuing(true) } : undefined}
              />
            )
          }
          actions={canIssue && <Button size="sm" onClick={() => setIssuing(true)}><Plus className="mr-1 h-3 w-3" aria-hidden="true" /> New code or link</Button>}
        />
      )}
      {opened && <CodeDetailSheet env={env} code={opened} onClose={() => setOpenId("")} />}
      {issuing && <CodeDialog env={env} onClose={() => setIssuing(false)} />}
      <DecisionConfirm
        open={pausing !== null}
        verb="Pause"
        object={pausing?.value ?? ""}
        consequence="Shoppers using it will be refused from now. The code's owner and the campaign owner are told."
        destructive
        onCancel={() => setPausing(null)}
        onConfirm={(reason) => {
          if (!pausing) return;
          env.setCodePaused(pausing.id, true, reason);
          toast.success("Code paused", { description: `${pausing.value} is refused from now. Its owners were told.` });
          setPausing(null);
        }}
      />
    </div>
  );
}
