/** FR-X5.02. Quarterly scores with their weights, and the threshold that opens a review. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Gauge, ListChecks, TrendingUp } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  EXIT_THRESHOLD, MEASURE_LABELS, SCORE_MEASURES, belowExitThreshold, draftFromScorecard, emptyScorecardDraft, recentQuarters,
  scorecardId, validateScorecardDraft, weightedScore,
  latestScorecard, type AgencyFocus, type AgencyScorecard, type ScoreMeasure, type ScorecardDraft,
} from "@/data/enterprise/agencies";
import type { DraftErrors } from "@/data/enterprise/programs";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { ScoreBadge } from "./shared";
import type { AgenciesEnv } from "./useAgenciesEnv";

function ScorecardDialog({ env, agencyId, onClose }: { env: AgenciesEnv; agencyId?: string; onClose: () => void }) {
  const quarters = recentQuarters(4);
  const editable = env.scoped.filter((r) => env.canEdit(r));
  const [agency, setAgency] = useState(agencyId ?? editable[0]?.id ?? "");
  const [draft, setDraft] = useState<ScorecardDraft>(() => emptyScorecardDraft(quarters[0]));
  const [errors, setErrors] = useState<DraftErrors>({});

  /* A quarter is scored once, so picking a scored one opens that card to correct. */
  const load = (nextAgency: string, quarter: string) => {
    const card = env.scorecards.records.find((c) => c.id === scorecardId(nextAgency, quarter));
    setDraft(card ? draftFromScorecard(card) : emptyScorecardDraft(quarter));
  };
  const setMeasure = (field: "scores" | "weights", measure: ScoreMeasure, value: string) =>
    setDraft((d) => ({ ...d, [field]: { ...d[field], [measure]: value } }));

  const save = () => {
    const found = validateScorecardDraft(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    env.saveScorecard(agency, draft);
    toast.success(`${draft.quarter} scored for ${env.agencyName(agency)}.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Score a quarter</DialogTitle>
          <DialogDescription>Scores run from 0 to 100, and the weights add up to 100.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-2">
          {!agencyId && (
            <PickList
              id="score-agency" label="Agency" value={agency}
              options={editable.map((r) => ({ value: r.id, label: r.name }))}
              onChange={(next) => { setAgency(next); load(next, draft.quarter); }}
            />
          )}
          <PickList
            id="score-quarter" label="Quarter" value={draft.quarter} error={errors.quarter}
            options={quarters.map((q) => ({ value: q, label: q }))} onChange={(quarter) => load(agency, quarter)}
          />
        </div>
        <div className="grid grid-cols-[1fr_6rem_6rem] items-start gap-2">
          <span className="text-xs text-muted-foreground">Measure</span>
          <span className="text-xs text-muted-foreground">Score</span>
          <span className="text-xs text-muted-foreground">Weight</span>
          {SCORE_MEASURES.map((measure) => (
            <div key={measure} className="contents">
              <span className="pt-2 text-sm">{MEASURE_LABELS[measure]}</span>
              <div>
                <Input aria-label={`${MEASURE_LABELS[measure]} score`} inputMode="numeric" value={draft.scores[measure]} onChange={(e) => setMeasure("scores", measure, e.target.value)} />
                {errors[`score-${measure}`] && <p className="mt-1 text-xs text-destructive">{errors[`score-${measure}`]}</p>}
              </div>
              <Input aria-label={`${MEASURE_LABELS[measure]} weight`} inputMode="numeric" value={draft.weights[measure]} onChange={(e) => setMeasure("weights", measure, e.target.value)} />
            </div>
          ))}
        </div>
        {errors.weights && <p className="text-xs text-destructive">{errors.weights}</p>}
        <Field id="score-note" label="Note">
          <Textarea id="score-note" rows={2} value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save scores</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ScorecardsTab({ env, agencyId, focus }: { env: AgenciesEnv; agencyId?: string; focus?: AgencyFocus }) {
  const [open, setOpen] = useState(false);
  /* AGY-001: from the threshold tile, each agency's latest quarter when it is below the threshold. */
  const below = (c: AgencyScorecard) => latestScorecard(c.agencyId, env.scorecards.records)?.id === c.id && belowExitThreshold(c);
  const rows = env.scopedCards.filter((c) => (!agencyId || c.agencyId === agencyId) && (focus !== "below-threshold" || below(c)));
  const canScore = env.scoped.some((r) => (!agencyId || r.id === agencyId) && env.canEdit(r));

  const measureColumn = (measure: ScoreMeasure): Column<AgencyScorecard> => ({
    key: measure, label: `${MEASURE_LABELS[measure]} score`, right: true, sort: (c) => c.scores[measure],
    csv: (c) => `${c.scores[measure]} at ${c.weights[measure]}%`,
    cell: (c) => <span>{c.scores[measure]} <span className="text-xs text-muted-foreground">at {c.weights[measure].toFixed(1)}%</span></span>,
  });
  const columns: Column<AgencyScorecard>[] = [
    ...(agencyId ? [] : [{
      key: "agency", label: "Agency", sort: (c: AgencyScorecard) => env.agencyName(c.agencyId), csv: (c: AgencyScorecard) => env.agencyName(c.agencyId),
      cell: (c: AgencyScorecard) => <Link to={`/agencies/${c.agencyId}?tab=scorecard`} className="text-info underline-offset-2 hover:underline">{env.agencyName(c.agencyId)}</Link>,
    }]),
    { key: "quarter", label: "Quarter", sort: (c) => c.quarter, csv: (c) => c.quarter, cell: (c) => c.quarter },
    ...SCORE_MEASURES.map(measureColumn),
    {
      key: "weighted", label: "Weighted score", right: true, sort: (c) => weightedScore(c),
      csv: (c) => weightedScore(c).toFixed(1), cell: (c) => <ScoreBadge card={c} />,
    },
    { key: "note", label: "Note", csv: (c) => c.note, cell: (c) => <span className="text-xs text-muted-foreground">{c.note}</span> },
    ...(focus === "below-threshold" ? [{
      key: "open", label: "Actions",
      cell: (c: AgencyScorecard) => (
        <Button asChild variant="outline" size="sm">
          <Link to={`/agencies/${c.agencyId}?tab=scorecard`} aria-label={`Open scorecard for ${env.agencyName(c.agencyId)}`}>Open scorecard</Link>
        </Button>
      ),
    }] : []),
  ];

  const action = canScore ? <Button size="sm" onClick={() => setOpen(true)}>Score a quarter</Button> : undefined;

  /* One agency's headline figures, on its own record. The tone is the exit
     threshold the score pill already applies: under it is amber, a review is
     waiting on the agency manager. */
  const byQuarter = agencyId ? [...rows].sort((a, b) => b.quarter.localeCompare(a.quarter, DEFAULT_LOCALE)) : [];
  const [latest, previous] = byQuarter;
  const change = latest && previous ? Math.round((weightedScore(latest) - weightedScore(previous)) * 10) / 10 : null;
  const underThreshold = byQuarter.filter((c) => belowExitThreshold(c)).length;

  return (
    <div className="space-y-2">
      {latest && (
        <div className="grid gap-3 sm:grid-cols-3" data-testid="agency-scorecard-tiles">
          <KpiTile
            label="Latest weighted score"
            value={weightedScore(latest).toFixed(1)}
            tone={belowExitThreshold(latest) ? "warning" : "success"}
            alert={belowExitThreshold(latest)}
            icon={<Gauge />}
            count={latest.quarter}
            sub={`Out of 100, against an exit threshold of ${EXIT_THRESHOLD}`}
            metrics={SCORE_MEASURES.map((measure) => ({
              label: `${MEASURE_LABELS[measure]}, ${latest.weights[measure]}% weight`,
              value: latest.scores[measure],
            }))}
          />
          <KpiTile
            label="Change on the quarter before"
            value={change === null ? "—" : `${change > 0 ? "+" : ""}${change.toFixed(1)}`}
            icon={<TrendingUp />}
            sub={previous ? `${latest.quarter} against ${previous.quarter}, in weighted points` : "Only one quarter is scored"}
          />
          <KpiTile
            label="Quarters scored"
            value={byQuarter.length}
            icon={<ListChecks />}
            tone={underThreshold > 0 ? "warning" : "neutral"}
            sub={`${underThreshold} of ${byQuarter.length} under the exit threshold`}
          />
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        The exit threshold is {EXIT_THRESHOLD}. A latest quarter under it opens one review task for the agency manager.
      </p>
      <DataList
        id={agencyId ? "agency-scorecards" : "agencies-scorecards"}
        rows={rows}
        columns={columns}
        text={(c) => `${env.agencyName(c.agencyId)} ${c.quarter} ${c.note}`}
        statusOf={(c) => c.quarter}
        statusLabel="quarters"
        actions={action}
        empty={
          <EmptyState
            icon={Gauge}
            title="No quarters scored"
            hint="Scorecards record how an agency did each quarter on delivery, quality, cost and outcome."
            actionSlot={action}
          />
        }
      />
      {open && <ScorecardDialog env={env} agencyId={agencyId} onClose={() => setOpen(false)} />}
    </div>
  );
}
