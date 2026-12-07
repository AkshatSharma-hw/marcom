/**
 * Highlighted labels for data that comes in from an outside tool.
 *
 * - `ExternalDataLabel` sits on the panel, tile or column header where the data shows,
 *   and names the tool and what it sends.
 * - `ExternalSourcesStrip` sits under a module's page header and lists every outside
 *   tool feeding that page, what each sends and which tabs show it.
 *
 * Either opens the same details: the tool, what comes in, where it shows, the X7
 * connector's status and last successful sync when one is seeded, and the
 * requirement that brings it in. Both read `src/data/enterprise/externalSources`.
 * They render without the app's providers, so a tab tested alone still mounts.
 */

import { useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import { ChevronDown, ChevronUp, PlugZap } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DATA_COLLECTIONS, getConnectorSeed, type Connector } from "@/data/enterprise/customerData";
import {
  dataOf, feedById, feedsByTool, shownInOf, toolOf,
  type ExternalTool, type FeedId, type InboundFeed, type ModuleId,
} from "@/data/enterprise/externalSources";
import { fmtStamp } from "@/lib/format";
import { canSeeNav, useOptionalRole } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { useOptionalRecords } from "@/store/DataStore";

const STATUS_DOT: Record<Connector["status"], string> = {
  Healthy: "bg-success",
  Delayed: "bg-warning",
  Failed: "bg-destructive",
};

function useConnector(tool: ExternalTool): Connector | undefined {
  const records = useOptionalRecords<Connector>(DATA_COLLECTIONS.connectors, getConnectorSeed());
  return tool.connectorId ? records.find((c) => c.id === tool.connectorId) : undefined;
}

function StatusDot({ connector }: { connector?: Connector }) {
  if (!connector || !connector.enabled) return null;
  return (
    <span
      className={cn("inline-block h-1.5 w-1.5 shrink-0 rounded-full", STATUS_DOT[connector.status])}
      aria-label={`Connector ${connector.status.toLowerCase()}`}
      role="img"
    />
  );
}

function FeedDetails({ tool, feeds, connector }: { tool: ExternalTool; feeds: readonly InboundFeed[]; connector?: Connector }) {
  const inRouter = useInRouterContext();
  const role = useOptionalRole()?.role;
  const linksToIntegrations = inRouter && role !== undefined && canSeeNav(role, "integrations");
  const specs = [...new Set(feeds.map((f) => f.spec).filter((s): s is string => Boolean(s)))];

  return (
    <div className="space-y-2 text-xs">
      <div>
        <p className="text-sm font-medium">Comes in from {tool.name}</p>
        <p className="text-muted-foreground">{tool.kind}</p>
      </div>
      <div>
        <p className="font-medium">What comes in</p>
        <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
          {dataOf(feeds).map((item) => <li key={item}>{item}</li>)}
        </ul>
      </div>
      <p><span className="font-medium">Shown in:</span> {shownInOf(feeds).join(", ")}</p>
      {connector ? (
        <p className="flex items-start gap-1.5">
          <span className="mt-1 flex"><StatusDot connector={connector} /></span>
          <span>
            Connector {connector.id}, {connector.name}: {connector.enabled ? connector.status.toLowerCase() : "not enabled"}, {connector.schedule.toLowerCase()}.
            {/* Only a feed in trouble shows its time, as the spec's failed-integration rule asks;
                a page may already show its own load time for a healthy feed. */}
            {connector.enabled && connector.status !== "Healthy" && ` Last successful sync ${fmtStamp(connector.lastSuccessAt)} UTC.`}
            {connector.lastError && ` ${connector.lastError}`}
          </span>
        </p>
      ) : (
        <p className="text-muted-foreground">No connector for this tool is set up in Integrations yet.</p>
      )}
      {specs.length > 0 && <p className="text-muted-foreground">Requirement {specs.join(", ")}</p>}
      <p className="text-muted-foreground">In this demo the data is seeded. Nothing is fetched from {tool.name}.</p>
      {linksToIntegrations && (
        <Link to="/integrations?tab=incoming" className="inline-block text-info underline underline-offset-2">
          All incoming data
        </Link>
      )}
    </div>
  );
}

const CHIP =
  "inline-flex max-w-full items-center gap-1 rounded-md border border-external-border bg-external px-1.5 py-0.5 text-left text-xs font-medium text-external-foreground hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function ToolChip(props: { tool: ExternalTool; feeds: readonly InboundFeed[]; summary?: boolean; testId: string; feedId?: string }) {
  const { tool, feeds, summary, testId, feedId } = props;
  const connector = useConnector(tool);
  const items = dataOf(feeds);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={CHIP}
          data-testid={testId}
          data-feed={feedId}
          data-tool={tool.id}
          aria-label={`From ${tool.name}: ${items.join(", ")}. Show details`}
        >
          <PlugZap className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className={summary ? "whitespace-nowrap" : "min-w-0 truncate"}>From {tool.name}</span>
          {/* min-w-0 and anywhere-wrapping: in a narrow card the summary gives way
              and wraps inside the chip. Without them the chip could not shrink
              below its longest word and pushed its status dot out of the card. */}
          {summary && <span className="min-w-0 font-normal [overflow-wrap:anywhere]">· {items.join(", ")}</span>}
          <StatusDot connector={connector} />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80" align="start">
        <FeedDetails tool={tool} feeds={feeds} connector={connector} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * Put this on the panel, tile, list or column header where the feed's data shows.
 * `compact` drops the list of what comes in from the chip, for tight spots such as a
 * table header; the details still list it.
 */
export function ExternalDataLabel({ feed, compact = false }: { feed: FeedId; compact?: boolean }) {
  const found = feedById(feed);
  return <ToolChip tool={toolOf(found)} feeds={[found]} summary={!compact} testId="external-data-label" feedId={found.id} />;
}

const STRIP_KEY = "marcomm-external-strip";

function readOpen(): boolean {
  try {
    return window.localStorage.getItem(STRIP_KEY) !== "closed";
  } catch {
    return true;
  }
}

function writeOpen(open: boolean) {
  try {
    window.localStorage.setItem(STRIP_KEY, open ? "open" : "closed");
  } catch {
    /* Storage can be blocked; the strip still works for this visit. */
  }
}

/** Under a module's page header: every outside tool feeding this page. Renders nothing when none does. */
export function ExternalSourcesStrip({ module, className, without = [] }: {
  module: ModuleId;
  className?: string;
  /** Feeds the page holds no data from, so they are not claimed (FIN-015). */
  without?: readonly string[];
}) {
  const [open, setOpen] = useState(readOpen);
  const groups = feedsByTool(module)
    .map((group) => ({ ...group, feeds: group.feeds.filter((f) => !without.includes(f.id)) }))
    .filter((group) => group.feeds.length > 0);
  if (groups.length === 0) return null;

  const toggle = () => {
    setOpen((was) => {
      writeOpen(!was);
      return !was;
    });
  };

  return (
    <section
      aria-label="Data from outside tools"
      data-testid="external-sources-strip"
      data-page-info
      className={cn("rounded-lg border border-l-4 border-external-border bg-card p-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-xs font-medium">
          <PlugZap className="mr-1.5 inline h-3.5 w-3.5 align-[-3px] text-external-foreground" aria-hidden="true" />
          Data from outside tools on this page
          <span className="font-normal text-muted-foreground">
            {` · ${groups.length === 1 ? "1 tool" : `${groups.length} tools`}, seeded in this demo`}
          </span>
        </p>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? "Hide" : "Show"}
          {open ? <ChevronUp className="h-3 w-3" aria-hidden="true" /> : <ChevronDown className="h-3 w-3" aria-hidden="true" />}
        </button>
      </div>
      {open ? (
        /* Two aligned columns from small screens up: the tool, then what it sends and where. */
        <ul className="mt-2 grid gap-y-2 sm:grid-cols-[max-content_minmax(0,1fr)] sm:gap-x-3 sm:gap-y-1.5">
          {groups.map(({ tool, feeds }) => (
            <li key={tool.id} className="grid gap-1 text-xs sm:col-span-2 sm:grid-cols-subgrid sm:items-start">
              <div><ToolChip tool={tool} feeds={feeds} testId="external-sources-tool" /></div>
              <p className="sm:pt-0.5">
                {dataOf(feeds).join(", ")}
                <span className="text-muted-foreground"> · shown in {shownInOf(feeds).join(", ")}</span>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {groups.map(({ tool, feeds }) => <ToolChip key={tool.id} tool={tool} feeds={feeds} testId="external-sources-tool" />)}
        </div>
      )}
    </section>
  );
}
