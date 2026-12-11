/**
 * The governed KPI tile (global KPI convention, FR-8.1.06, FR-8.3.05, SC-07).
 *
 * It shows the definition on hover, the unit, the period covered, the last
 * refresh, the source label, the confidence label and a stale warning. It takes
 * plain data (`GovernedTileView`), so another module can build one for any KPI
 * without touching the scorecard's store.
 *
 * It is the platform summary tile (see KpiTile with `metrics`) carrying a
 * KPI's provenance, so the tiles on every page read as one family: the mark in
 * a tinted circle with the status opposite, the name and the figure on one
 * line, a rule, and four sub-figures under it. Here the four are what stands
 * behind the number: its trend, its confidence, the period and the last
 * refresh, with the source on the line below.
 */

import { MASKED_FIELD } from "@/lib/restricted";
import type { ReactNode } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Info, Lock, TriangleAlert } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { statusTone } from "@/components/marcomm/statusTone";
import { cardIconFor } from "@/components/platform/cardIcon";
import { IconBadge } from "@/components/platform/IconBadge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import type { ConfidenceLabel } from "@/data/enterprise/loop";
import { fmtTrend, type CellTrend, type GovernedTileView } from "@/data/enterprise/scorecard";
import { fmtStamp } from "@/lib/format";
import { cn } from "@/lib/utils";

import { TargetBar, type TargetTone } from "./TargetBar";

/** The bar takes the colour of the tile's own status pill, and grey where the pill is neutral. */
function barTone(status: string): TargetTone {
  const tone = statusTone(status);
  return tone === "success" || tone === "warning" || tone === "destructive" ? tone : "neutral";
}

/**
 * The value is coloured by the same status as the pill beside the name. A
 * status that carries no judgement ("No target", "Draft") leaves it near-black,
 * so colour on a value always means the figure itself is good, close or off.
 */
const VALUE_TONE: Record<TargetTone, string> = {
  neutral: "text-foreground",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

const CONFIDENCE_STYLE: Record<ConfidenceLabel, string> = {
  Tested: "border-primary/40 text-primary",
  Modelled: "border-border text-muted-foreground",
  Judgement: "border-dashed border-foreground/40 text-foreground",
};

/** Not a status, so it keeps clear of the status colours. */
export function ConfidenceChip({ label, className }: { label: ConfidenceLabel | null; className?: string }) {
  if (!label) {
    return (
      <Badge variant="outline" className={cn("border-destructive/40 font-normal text-destructive", className)}>
        No label
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className={cn("font-normal", CONFIDENCE_STYLE[label], className)}>
      {label}
    </Badge>
  );
}

/** Falling is not a breach, so a worsening trend stays neutral rather than red. */
export function TrendMark({ trend, className }: { trend: CellTrend | null; className?: string }) {
  if (!trend) return <span className={cn("text-xs text-muted-foreground", className)}>No trend</span>;
  const Icon = trend.movement === "up" ? ArrowUpRight : trend.movement === "down" ? ArrowDownRight : ArrowRight;
  const meaning = trend.improving === null ? "flat" : trend.improving ? "improving" : "worsening";
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs tabular-nums", trend.improving ? "text-success" : "text-muted-foreground", className)}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {fmtTrend(trend)}
      <span className="sr-only"> {meaning} against the previous period</span>
    </span>
  );
}

interface KpiHoverProps {
  name: string;
  definition: string;
  formula?: string;
  version?: number;
  children: ReactNode;
}

/** The definition on hover or focus, and always available to a screen reader. */
export function KpiHover({ name, definition, formula, version, children }: KpiHoverProps) {
  return (
    <HoverCard openDelay={120} closeDelay={60}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {children}
          <Info className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">{definition}</span>
        </button>
      </HoverCardTrigger>
      <HoverCardContent className="w-72 space-y-1.5 text-xs" data-testid="kpi-definition">
        <p className="font-medium">
          {name}
          {version !== undefined && <span className="ml-1 font-normal text-muted-foreground">v{version}</span>}
        </p>
        <p>{definition}</p>
        {formula && <p className="font-mono text-[11px] text-muted-foreground">{formula}</p>}
      </HoverCardContent>
    </HoverCard>
  );
}

export function StaleNote({ text, className }: { text: string; className?: string }) {
  return (
    <p className={cn("flex items-start gap-1 text-xs text-destructive", className)} data-testid="stale-warning">
      <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      {text}
    </p>
  );
}

export interface GovernedKpiTileProps extends GovernedTileView {
  /** A heading above the KPI name, when the tile has its own title. */
  title?: string;
  /**
   * Share of target reached, where the caller holds the figure and its target
   * as numbers. Draws the bar of a target card; left out, the tile is unchanged.
   */
  attainment?: number | null;
  /** One line under the bar saying how the figure is judged against its target. */
  targetNote?: string;
  /** Extra rows at the foot of the card, such as actions. */
  footer?: ReactNode;
  className?: string;
}

export function GovernedKpiTile({
  title,
  name,
  definition,
  formula,
  version,
  unitLabel,
  valueText,
  valueHint,
  targetText,
  targetLabel,
  status,
  hideStatus,
  trend,
  trendNote,
  scopeNote,
  confidence,
  periodLabel,
  lastRefreshAt,
  sourceLabel,
  stale,
  staleText,
  masked,
  maskedText = MASKED_FIELD,
  attainment,
  targetNote,
  footer,
  className,
}: GovernedKpiTileProps) {
  const tone = barTone(status);
  const Mark = cardIconFor(name);
  return (
    <Card className={className} data-testid="governed-tile">
      <CardContent className="flex h-full flex-col p-4">
        {title && <div className="mb-2 text-sm font-medium">{title}</div>}

        {/* The summary-tile corner row: the KPI's mark, and its status opposite. */}
        <div className="mb-3 flex items-start justify-between gap-2">
          <IconBadge tone={tone === "neutral" ? "info" : tone} size="lg"><Mark /></IconBadge>
          {!masked && !hideStatus && <StatusBadge status={status} className="shrink-0" />}
        </div>

        {/* The name and the figure share a line, as on the summary tile. In a
            narrow tile there is not room for both: the name keeps at least 6rem
            and the figure drops under it, still at the right edge. Without the
            wrap a seven-figure amount ran 41px past its card at laptop width. */}
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5">
          <div className="min-w-[6rem] flex-1">
            <KpiHover name={name} definition={definition} formula={formula} version={version}>
              <span className="text-[15px] font-medium leading-tight">{name}</span>
            </KpiHover>
          </div>
          {masked ? (
            <span className="ml-auto flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              {maskedText}
            </span>
          ) : (
            /* text-2xl, not the headline tile's text-3xl: these tiles sit five
               across with figures like "1,151,365", which overflow the card
               at the larger size. A test also reads the value by this class. */
            <span
              className={cn(
                "ml-auto max-w-full shrink-0 text-2xl font-normal leading-none tabular-nums",
                // 20px for every figure. A full amount ("$4,152,000") at 24px
                // squeezed the name onto two or three lines in a four-across
                // row; sizing by length instead mixed two sizes in one row.
                // Set as a property so `text-2xl`, which tests read, survives
                // the class merge.
                "[font-size:1.25rem]",
                VALUE_TONE[tone],
              )}
              title={valueHint}
            >
              {valueText}
            </span>
          )}
        </div>

        {!masked && (
          <>
            <div className="mt-1.5 text-xs text-muted-foreground">
              {unitLabel || <span className="text-destructive">No unit label</span>}
              {targetText ? (targetLabel ? `, ${targetLabel}` : `, target ${targetText}`) : ", no target"}
            </div>
            {scopeNote && <div className="mt-0.5 text-xs text-muted-foreground" data-testid="tile-scope">{scopeNote}</div>}
            {attainment !== undefined && attainment !== null && targetText && (
              <div className="mt-2 space-y-1">
                <TargetBar attainment={attainment} tone={tone} label={`${name} against target`} />
                {targetNote && <p className="text-[11px] text-muted-foreground">{targetNote}</p>}
              </div>
            )}
          </>
        )}

        {/* What stands behind the figure, as the tile's four sub-figures. mt-auto
            pins them to the foot so a row of tiles lines up; the padding above
            is the gap when the tile has no spare height. */}
        <div className="mt-auto pt-3">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t pt-3">
            {!masked && (
              <>
                <Figure label="Trend">
                  <TrendMark trend={trend} className="text-sm" />
                  {trendNote && <span className="block text-[11px] text-muted-foreground">{trendNote}</span>}
                </Figure>
                <Figure label="Confidence">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <ConfidenceChip label={confidence} />
                    {version !== undefined && <span className="text-xs text-muted-foreground">v{version}</span>}
                  </span>
                </Figure>
              </>
            )}
            <Figure label="Period">{periodLabel}</Figure>
            <Figure label="Last refresh">{lastRefreshAt ? <Stamp iso={lastRefreshAt} /> : "Not refreshed yet"}</Figure>
          </dl>
          {/* EXEC-008: a tile with no source (XC-DEMO) prints no "Source:" line. */}
          {sourceLabel && (
            <p className="mt-2.5 truncate text-[11px] text-muted-foreground" title={sourceLabel}>
              Source: <span>{sourceLabel}</span>
            </p>
          )}
        </div>
        {stale && staleText && <StaleNote text={staleText} className="mt-2" />}
        {footer && <div className="mt-2">{footer}</div>}
      </CardContent>
    </Card>
  );
}

/**
 * A refresh time that only ever breaks between its date and its time. In a
 * narrow tile the plain string broke wherever it ran out of room, into three
 * ragged lines; this is two at most, the same on every tile in the row.
 */
function Stamp({ iso }: { iso: string }) {
  const text = `${fmtStamp(iso)} UTC`;
  const cut = text.lastIndexOf(", ");
  if (cut === -1) return <>{text}</>;
  return (
    <>
      <span className="whitespace-nowrap">{text.slice(0, cut + 1)}</span>{" "}
      <span className="whitespace-nowrap">{text.slice(cut + 2)}</span>
    </>
  );
}

/**
 * One of the tile's sub-figures: a small grey label over its value. The colon
 * is there for a screen reader and for anything reading the tile as text
 * ("Period: FY2026"); on screen the label stands alone, as on the summary tile.
 */
function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">
        {label}
        <span className="sr-only">: </span>
      </dt>
      <dd className="mt-0.5 text-sm tabular-nums">{children}</dd>
    </div>
  );
}
