/**
 * FR-6.2.05. Each page's title and description length, heading structure and Core
 * Web Vitals for the last 28 days. Everything here is advice: a page over a limit
 * shows a warning and still publishes.
 */

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FileSearch } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ContentEntry } from "@/data/enterprise/channelCreative";
import {
  CWV_BANDS, CWV_WINDOW_DAYS, DESCRIPTION_LIMIT, TITLE_LIMIT, coreWebVitals, isWebPage, seoCheck, type CoreWebVitals, type SeoCheck,
} from "@/data/enterprise/dxp";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDateShort, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import { RatingBadge, WarningLine } from "./shared";
import type { DxpActions, DxpEnv } from "./useDxpEnv";

type Metric = keyof typeof CWV_BANDS;

const METRICS: readonly { id: Metric; label: string; unit: string }[] = [
  { id: "lcpMs", label: "LCP", unit: "ms" },
  { id: "inpMs", label: "INP", unit: "ms" },
  { id: "cls", label: "CLS", unit: "" },
];

interface PageRow {
  id: string;
  entry: ContentEntry;
  seo: SeoCheck;
  vitals: CoreWebVitals;
  host: string;
  /** DXP-005: only pages carry Core Web Vitals. */
  page: boolean;
}

const NOT_SCORED = "Not a page";
const NotScored = () => <span className="whitespace-nowrap text-xs text-muted-foreground">{NOT_SCORED}</span>;

const lengthText = (length: number, limit: number): string => `${length} of ${limit}`;
const secs = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

function Length({ length, limit, over }: { length: number; limit: number; over: boolean }) {
  return <span className={cn("tabular-nums", over && "font-medium text-warning")}>{lengthText(length, limit)}</span>;
}

/** One metric at a time, so the three different scales never share an axis. */
function VitalsChart({ vitals }: { vitals: CoreWebVitals }) {
  const [metric, setMetric] = useState<Metric>("lcpMs");
  const spec = METRICS.find((m) => m.id === metric) ?? METRICS[0];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Daily {spec.label} for the last {CWV_WINDOW_DAYS} days. The dashed line is the good limit.</p>
        <Tabs value={metric} onValueChange={(next) => setMetric(next as Metric)}>
          <TabsList className="h-8">
            {METRICS.map((m) => <TabsTrigger key={m.id} value={m.id} className="text-xs">{m.label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </div>
      <div className="h-44" data-testid="cwv-chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={vitals.series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="day" tickFormatter={fmtDateShort} tick={{ fontSize: 11, fill: CHART_MUTED }} tickLine={false} axisLine={false} minTickGap={32} />
            <YAxis width={44} tick={{ fontSize: 11, fill: CHART_MUTED }} tickLine={false} axisLine={false} />
            <Tooltip
              labelFormatter={(value) => fmtDateShort(String(value))}
              formatter={(value) => [`${value}${spec.unit ? ` ${spec.unit}` : ""}`, spec.label]}
              contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 6, fontSize: 12 }}
            />
            <ReferenceLine y={CWV_BANDS[metric].good} stroke={CHART_MUTED} strokeDasharray="4 4" ifOverflow="extendDomain" />
            <Line type="monotone" dataKey={metric} stroke={CHART_PRIMARY} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {/* The legend every chart on the platform carries, in the chart's own two colours. */}
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5" data-testid="cwv-legend">
        <li className="flex items-center gap-1.5 text-xs">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: CHART_PRIMARY }} aria-hidden="true" />
          <span className="text-muted-foreground">Daily {spec.label}</span>
        </li>
        <li className="flex items-center gap-1.5 text-xs">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: CHART_MUTED }} aria-hidden="true" />
          <span className="text-muted-foreground">Good limit</span>
          <span className="tabular-nums">{CWV_BANDS[metric].good}{spec.unit ? ` ${spec.unit}` : ""}</span>
        </li>
      </ul>
    </div>
  );
}

function PageDetail({ env, row }: { env: DxpEnv; row: PageRow }) {
  const { seo, vitals, entry } = row;
  return (
    <Card data-testid="seo-detail">
      <CardHeading
        title={<>{entry.title}</>}
        right={
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <ExternalDataLabel feed="m6.2-web-vitals" compact />
              <SimulatedChip>{vitals.source}</SimulatedChip>
            </div>
          </>
        }
        className="pb-2"
      />
      <CardContent className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-medium">Page title, {lengthText(seo.titleLength, TITLE_LIMIT)} characters</p>
            <p className="text-sm">{seo.title}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium">Description, {lengthText(seo.descriptionLength, DESCRIPTION_LIMIT)} characters</p>
            <p className="text-sm text-muted-foreground">{seo.description || "No description"}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium">Heading structure</p>
            <ol className="space-y-0.5" data-testid="heading-structure">
              {seo.headings.map((heading, index) => (
                <li key={`${heading.text}-${index}`} className="text-sm" style={{ paddingLeft: `${(heading.level - 1) * 12}px` }}>
                  <span className="mr-1 font-mono text-[11px] text-muted-foreground">H{heading.level}</span>{heading.text}
                </li>
              ))}
            </ol>
          </div>
          {seo.warnings.map((warning) => <WarningLine key={warning}>{warning}</WarningLine>)}
          {seo.warnings.length === 0 && <p className="text-xs text-muted-foreground">No SEO warnings.</p>}
          <p className="text-xs text-muted-foreground">Warnings never block publishing. {env.canEditSeo ? "Fix them in the entry's SEO metadata." : ""}</p>
        </div>
        {!row.page ? (
          <p className="text-xs text-muted-foreground" data-testid="cwv-not-scored">Core Web Vitals are measured for web pages. This entry is not one, so it is not scored.</p>
        ) : (
        <div className="space-y-3">
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">LCP</dt><dd className="text-lg font-normal tabular-nums">{secs(vitals.lcpMs)}</dd><RatingBadge rating={vitals.ratings.lcpMs} /></div>
            <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">INP</dt><dd className="text-lg font-normal tabular-nums">{vitals.inpMs} ms</dd><RatingBadge rating={vitals.ratings.inpMs} /></div>
            <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">CLS</dt><dd className="text-lg font-normal tabular-nums">{vitals.cls.toFixed(2)}</dd><RatingBadge rating={vitals.ratings.cls} /></div>
          </dl>
          <VitalsChart vitals={vitals} />
        </div>
        )}
      </CardContent>
    </Card>
  );
}

export function SeoTab({ env, actions }: { env: DxpEnv; actions: DxpActions }) {
  const [picked, setPicked] = useState<string | null>(null);

  const rows = env.scopedEntries.map((entry): PageRow => ({
    id: entry.id,
    entry,
    seo: seoCheck(entry.fields, env.pageOf(entry)),
    vitals: coreWebVitals(entry.id, env.liveOf(entry.id) !== undefined),
    host: env.seed.domains.find((d) => d.brandId === entry.brandId && d.channel === "web")?.host ?? "",
    page: isWebPage(entry),
  }));
  const shown = rows.find((r) => r.id === picked) ?? rows.find((r) => r.seo.warnings.length > 0) ?? rows[0];

  const columns: Column<PageRow>[] = [
    {
      key: "page",
      label: "Page",
      sort: (r) => r.entry.title,
      csv: (r) => r.entry.title,
      cell: (r) => (
        <button type="button" className="text-left font-medium text-info hover:underline" aria-pressed={r.id === shown?.id} onClick={() => setPicked(r.id)}>
          {r.entry.title}
        </button>
      ),
    },
    { key: "domain", label: "Domain", sort: (r) => r.host, csv: (r) => r.host, cell: (r) => <span className="font-mono text-xs">{r.host}</span> },
    {
      key: "title",
      label: "Title length",
      right: true,
      sort: (r) => r.seo.titleLength,
      csv: (r) => lengthText(r.seo.titleLength, TITLE_LIMIT),
      cell: (r) => <Length length={r.seo.titleLength} limit={TITLE_LIMIT} over={r.seo.titleOver} />,
    },
    {
      key: "description",
      label: "Description length",
      right: true,
      sort: (r) => r.seo.descriptionLength,
      csv: (r) => lengthText(r.seo.descriptionLength, DESCRIPTION_LIMIT),
      cell: (r) => <Length length={r.seo.descriptionLength} limit={DESCRIPTION_LIMIT} over={r.seo.descriptionOver} />,
    },
    {
      key: "headings",
      label: "Headings",
      sort: (r) => r.seo.headingProblems.length,
      csv: (r) => r.seo.headingProblems.join(" ") || plural(r.seo.headings.length, "heading"),
      cell: (r) =>
        r.seo.headingProblems.length > 0
          ? (
            /* DXP-007: the count opens the page's heading detail below. */
            <button type="button" className="text-warning underline-offset-2 hover:underline" onClick={() => setPicked(r.id)}>
              {plural(r.seo.headingProblems.length, "problem")}
            </button>
          )
          : <span className="whitespace-nowrap">{plural(r.seo.headings.length, "heading")}</span>,
    },
    /* DXP-005: Core Web Vitals are scored for pages only. */
    { key: "lcp", label: "LCP", right: true, sort: (r) => r.vitals.lcpMs, csv: (r) => (r.page ? r.vitals.lcpMs : NOT_SCORED), cell: (r) => (r.page ? <span className="whitespace-nowrap">{secs(r.vitals.lcpMs)}</span> : <NotScored />) },
    { key: "inp", label: "INP", right: true, sort: (r) => r.vitals.inpMs, csv: (r) => (r.page ? r.vitals.inpMs : NOT_SCORED), cell: (r) => (r.page ? <span className="whitespace-nowrap">{r.vitals.inpMs} ms</span> : <NotScored />) },
    { key: "cls", label: "CLS", right: true, sort: (r) => r.vitals.cls, csv: (r) => (r.page ? r.vitals.cls : NOT_SCORED), cell: (r) => (r.page ? r.vitals.cls.toFixed(2) : <NotScored />) },
    { key: "overall", label: `Vitals, ${CWV_WINDOW_DAYS} days`, sort: (r) => r.vitals.overall, csv: (r) => (r.page ? r.vitals.overall : NOT_SCORED), cell: (r) => (r.page ? <RatingBadge rating={r.vitals.overall} /> : <NotScored />) },
    { key: "source", label: "Source", sort: (r) => r.vitals.source, csv: (r) => r.vitals.source, cell: (r) => <span className="text-xs text-muted-foreground">{r.vitals.source}</span> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m6.2-web-vitals" />
      </div>
      <DataList
        id="dxp-seo"
        rows={rows}
        columns={columns}
        defaultHidden={["domain"]}
        text={(r) => `${r.entry.title} ${r.seo.title}`}
        statusOf={(r) => r.vitals.overall}
        statusLabel="ratings"
        empty={<EmptyState icon={FileSearch} title="Each entry's page is checked here for length, headings and speed." action={{ label: "Go to entries", onClick: () => actions.openTab("entries") }} />}
      />
      {shown && <PageDetail key={shown.id} env={env} row={shown} />}
    </div>
  );
}
