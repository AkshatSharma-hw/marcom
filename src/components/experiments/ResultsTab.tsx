/** FR-8.2.04 and FR-8.2.05: results, the review agenda and the decision link. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { FlaskConical, SearchX } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_RESULTS_VIEW, decisionHref, monitorTests, queryResults, resultCsvRows, resultTests, reviewAgenda,
  segmentCsvRows, type ResultVerdict, type ResultsView,
} from "@/data/enterprise/experiments";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { fmtDateShort, plural } from "@/lib/format";
import { canSeeNav } from "@/lib/rbac";
import { ResultPanel } from "./ResultPanel";
import { DecisionPanel, FilterToggle, NeedsDecisionBadge, TestStatusBadge } from "./parts";
import type { ExperimentsEnv } from "./useExperiments";

const VERDICTS: ResultVerdict[] = ["Winner", "Inconclusive", "Worse than control"];

function ReviewAgenda(props: { env: ExperimentsEnv; onOpen: (id: string) => void }) {
  const { env, onOpen } = props;
  const open = reviewAgenda(env.scoped, env.decisions);
  if (open.length === 0) return null;
  return (
    <Card data-testid="review-agenda">
      <CardHeading
        title="Review agenda"
        description="Completed tests with no decision yet. Program review records the decision."
        className="pb-2"
      />
      <CardContent className="space-y-2">
        {open.map((test) => (
          <div key={test.id} className="flex flex-wrap items-center gap-2 text-sm">
            <NeedsDecisionBadge />
            <button type="button" className="text-left hover:underline" onClick={() => onOpen(test.id)}>
              {test.name}
            </button>
            {canSeeNav(env.role, "programs") && (
              <Link to={decisionHref(test.id)} className="ml-auto text-info underline-offset-2 hover:underline">
                Record decision
              </Link>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function ResultsTab(props: { env: ExperimentsEnv; onOpen: (id: string) => void }) {
  const { env, onOpen } = props;
  const [view, setView] = useState<ResultsView>(DEFAULT_RESULTS_VIEW);
  const all = resultTests(env.scoped);
  const rows = queryResults(env.scoped, view, env.directionOf);
  const hidden = monitorTests(env.scoped).filter((t) => !all.includes(t)).length;
  const toggle = (verdict: ResultVerdict): void =>
    setView((prev) => ({
      ...prev,
      verdicts: prev.verdicts.includes(verdict)
        ? prev.verdicts.filter((v) => v !== verdict)
        : [...prev.verdicts, verdict],
    }));

  return (
    <div className="space-y-3">
      <ReviewAgenda env={env} onOpen={onOpen} />

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={view.search}
          onChange={(e) => setView((prev) => ({ ...prev, search: e.target.value }))}
          placeholder="Search results"
          aria-label="Search results"
          className="h-8 w-56"
        />
        {VERDICTS.map((verdict) => (
          <FilterToggle key={verdict} on={view.verdicts.includes(verdict)} onClick={() => toggle(verdict)}>
            {verdict}
          </FilterToggle>
        ))}
        <FilterToggle
          on={view.sort === "lift"}
          onClick={() => setView((prev) => ({ ...prev, sort: prev.sort === "lift" ? "endDate" : "lift" }))}
        >
          Highest lift first
        </FilterToggle>
        <ExternalDataLabel feed="m8.2-arm-results" />
        <div className="ml-auto flex gap-2">
          <ExportButton filename="experiments-results.csv" rows={() => resultCsvRows(rows, env.context)} disabled={rows.length === 0} />
          <ExportButton
            filename="experiments-segments.csv"
            rows={() => segmentCsvRows(rows, env.seed.segmentPools, env.directionOf)}
            disabled={rows.length === 0}
            label="Export segments"
            icon={null}
          />
        </div>
      </div>

      {hidden > 0 && (
        <p className="text-xs text-muted-foreground">
          {plural(hidden, "test")} not listed: the estimate stays hidden until the end date or an approved early stop.
        </p>
      )}

      {all.length === 0 ? (
        <EmptyState
          icon={FlaskConical}
          title="No results in this scope yet"
          hint={`This list shows finished tests, and none matches ${env.scopeLabel}.`}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No results match these filters"
          hint={`None of the ${plural(all.length, "result")} in scope fits the filters set above.`}
          action={{ label: "Clear filters", onClick: () => setView(DEFAULT_RESULTS_VIEW) }}
        />
      ) : (
        rows.map((test) => (
          <Card key={test.id} data-testid={`result-${test.id}`}>
            <CardHeading
              icon={<FlaskConical />}
              title={
                <button type="button" className="text-left hover:underline" onClick={() => onOpen(test.id)}>
                  {test.name}
                </button>
              }
              beside={<TestStatusBadge status={test.status} />}
              description={
                <>
                  {test.id} · {env.kpiName(test.primaryKpiId)} · ended {fmtDateShort(test.endDate)}
                </>
              }
              className="pb-2"
            />
            <CardContent className="space-y-3">
              <ResultPanel test={test} env={env} />
              <DecisionPanel test={test} env={env} />
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
