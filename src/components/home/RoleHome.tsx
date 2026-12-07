/**
 * XC-008. The top row of a role's landing page: "Waiting on me" (oldest first, with age)
 * and the role's driver tiles (src/lib/homes.ts), above whatever the page already shows.
 * PageHeader renders it on the page the role lands on, so every landing page gets the same
 * header without each page carrying its own copy.
 */

import { useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Inbox } from "lucide-react";

import { useAdtechEnv } from "@/components/adtech/useAdtechEnv";
import { useFinanceEnv } from "@/components/finance/useFinanceEnv";
import { useBudgetBook } from "@/components/finance/useBudgetBook";
import { useBrandHealth } from "@/components/guardrails/useBrandHealth";
import { useGuardrailsEnv } from "@/components/guardrails/useGuardrailsEnv";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { CardHeading } from "@/components/platform/CardHeading";
import { CountChip } from "@/components/platform/CountChip";
import { Card, CardContent } from "@/components/ui/card";
import { monitorRows } from "@/data/enterprise/adtech";
import { scopeTotal, type BookScope } from "@/data/enterprise/budgetBook";
import { invoiceRows } from "@/data/enterprise/finance";
import { studySeries, trendChanges } from "@/data/enterprise/guardrailsHealth";
import { subjectTitleOf } from "@/data/enterprise/approvalGov";
import { NO_DATA_IN_SCOPE, ageText, readDriver, waitingOnMe, type HomeInput } from "@/data/selectors/homeDrivers";
import { useLiveDB } from "@/data/useLiveDB";
import type { DriverKey, HomeSpec } from "@/lib/homes";
import { canReachPath, useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { useHomeInput, type HomeExtras } from "./useHomeInput";

/** Rows the "Waiting on me" card lists before it counts the rest. */
const WAITING_SHOWN = 6;

/* ------------------------------------------------------------------ */
/* The module environments, read only for a role that needs them      */
/* ------------------------------------------------------------------ */

type Part = "guardrails" | "adtech" | "invoices" | "health" | "spend";

const PART_OF: Partial<Record<DriverKey, Part>> = {
  claimsAwaitingReview: "guardrails",
  claimRequestsInReview: "guardrails",
  claimsExpiring90: "guardrails",
  assetsClaimConflicts: "guardrails",
  linesOffPace: "adtech",
  linesAtFrequencyCap: "adtech",
  bidsNearGuardrail: "adtech",
  pausedLines: "adtech",
  mediaSpendVsPlan: "adtech",
  conversions: "adtech",
  costPerConversion: "adtech",
  invoicesAboveTolerance: "invoices",
  brandHealth: "health",
  trackerMovesOutside: "health",
  spendVsPlan: "spend",
};

function partsFor(spec: HomeSpec): ReadonlySet<Part> {
  return new Set(spec.drivers.flatMap((d) => PART_OF[d.key] ?? []));
}

function useGuardrailsPart(): HomeExtras {
  const env = useGuardrailsEnv();
  const conflicts = env.tiles.find((t) => t.name === "Assets with conflicts")?.valueText ?? "0";
  return { claims: env.scopedClaims, claimRequests: env.scopedRequests, assetsWithClaimConflicts: Number(conflicts) };
}

function useAdtechPart(): HomeExtras {
  const env = useAdtechEnv();
  return {
    monitor: monitorRows(env.scopedLines, env.facts.records, env.conversions.records, "flight", env.asOf),
    ruleOf: (line) => env.ruleFor(line)?.rule ?? null,
    conversions: env.scopedConversions.length,
  };
}

function useInvoicesPart(): HomeExtras {
  const env = useFinanceEnv();
  return { invoicesAboveTolerance: invoiceRows(env.scopedLines, env.sources).filter((r) => r.flagged).length };
}

function useHealthPart(): HomeExtras {
  const { tile, scopedStudies } = useBrandHealth();
  const moves = scopedStudies.reduce(
    (sum, study) => sum + study.measures.reduce((n, measure) => n + trendChanges(studySeries(study, measure)).length, 0),
    0,
  );
  return { brandHealth: { valueText: tile.valueText, targetText: tile.targetText }, trackerMovesOutside: moves };
}

function useSpendPart(): HomeExtras {
  const db = useLiveDB();
  const { brandId, businessUnitId, regionId } = useScope();
  const env = useBudgetBook();
  const units = db.businessUnits.filter((bu) => !businessUnitId || bu.id === businessUnitId).map((bu) => bu.id);
  const scoped: BookScope = { brandId, businessUnitId, regionId, ...env.limits };
  const total = scopeTotal(env.book, scoped, units);
  return { spend: { planned: total.planned, committed: total.committed } };
}

/** Mounts `use` only when `on`, so a role reads only the environments its tiles need. */
function Gate({ on, use, children }: { on: boolean; use: () => HomeExtras; children: (extras: HomeExtras) => ReactNode }) {
  return on ? <Run use={use}>{children}</Run> : <>{children({})}</>;
}

function Run({ use, children }: { use: () => HomeExtras; children: (extras: HomeExtras) => ReactNode }) {
  return <>{children(use())}</>;
}

/* ------------------------------------------------------------------ */
/* The header                                                          */
/* ------------------------------------------------------------------ */

export function RoleHome({ spec }: { spec: HomeSpec }) {
  const base = useHomeInput();
  const parts = partsFor(spec);
  return (
    <Gate on={parts.has("guardrails")} use={useGuardrailsPart}>
      {(a) => (
        <Gate on={parts.has("adtech")} use={useAdtechPart}>
          {(b) => (
            <Gate on={parts.has("invoices")} use={useInvoicesPart}>
              {(c) => (
                <Gate on={parts.has("health")} use={useHealthPart}>
                  {(d) => (
                    <Gate on={parts.has("spend")} use={useSpendPart}>
                      {(e) => <RoleHomeView spec={spec} input={{ ...base, ...a, ...b, ...c, ...d, ...e }} />}
                    </Gate>
                  )}
                </Gate>
              )}
            </Gate>
          )}
        </Gate>
      )}
    </Gate>
  );
}

export function RoleHomeView({ spec, input }: { spec: HomeSpec; input: HomeInput }) {
  const { role } = useRole();
  const waiting = useMemo(
    () => waitingOnMe(input, (item) => subjectTitleOf(item.subjectEntity, item.subjectId, input.db)),
    [input],
  );
  return (
    <section data-role-home aria-label="Waiting on me and my drivers" className="grid gap-3 lg:grid-cols-3">
      <Card data-testid="waiting-on-me" className="lg:col-span-1">
        <CardHeading
          title="Waiting on me"
          icon={<Inbox />}
          description={
            spec.basedOn
              ? `Oldest first. This home follows the ${spec.basedOn}'s.`
              : "Oldest first: the items whose current step names you."
          }
          right={<CountChip className="shrink-0">{waiting.length} waiting</CountChip>}
          className="pb-2"
        />
        <CardContent>
          {waiting.length === 0 ? (
            <EmptyState icon={Inbox} title="Nothing waits on you" hint={input.me.name ? `No open step names ${input.me.name}.` : undefined} />
          ) : (
            <ul className="divide-y">
              {waiting.slice(0, WAITING_SHOWN).map((item) => (
                <li key={item.key} className="relative py-2" data-testid="waiting-row">
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      {canReachPath(role, item.href) ? (
                        <Link to={item.href} className="block truncate text-sm font-medium after:absolute after:inset-0 hover:underline">
                          {item.title}
                        </Link>
                      ) : (
                        <span className="block truncate text-sm font-medium">{item.title}</span>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {item.label}
                        {item.since ? ` · ${ageText(item.since, input.today)}` : ""}
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {waiting.length > WAITING_SHOWN && (
            <p className="mt-2 text-xs text-muted-foreground">{waiting.length - WAITING_SHOWN} more, oldest shown first.</p>
          )}
        </CardContent>
      </Card>
      <div className="grid content-start gap-3 sm:grid-cols-2 lg:col-span-2 xl:grid-cols-3" data-testid="driver-tiles">
        {spec.drivers.map((driver) => {
          const reading = readDriver(driver.key, input);
          const over = reading?.count !== undefined && driver.threshold !== undefined && reading.count > driver.threshold;
          const tile = (
            <KpiTile
              label={driver.label}
              value={reading ? reading.value : "—"}
              sub={reading ? reading.sub : NO_DATA_IN_SCOPE}
              tone={over ? "warning" : "neutral"}
              className={cn("h-full", !reading && "bg-muted/30")}
            />
          );
          return (
            <div key={driver.key} data-driver={driver.key} className="min-w-0">
              {reading && canReachPath(role, driver.href) ? (
                <Link to={driver.href} className="block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {tile}
                </Link>
              ) : (
                tile
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
