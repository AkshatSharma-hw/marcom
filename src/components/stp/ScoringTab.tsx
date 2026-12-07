/** FR-3.2.01. Weights with a live re-rank preview. Every rank comes from `rankSegments`. */

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ListOrdered, Minus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { SEGMENT_CRITERIA, type SegmentCriterion } from "@/data/enterprise/brandMarket";
import {
  CRITERION_HINTS, CRITERION_LABELS, MAX_WEIGHT, SCORING_MODEL_ID, clampWeight, fmtScore, hasErrors, rankSegments,
  ranksById, sameWeights, validateWeights, weightShare, type CriterionWeights, type RankedSegment,
} from "@/data/enterprise/stp";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDateShort, plural } from "@/lib/format";
import type { StpEnv } from "./useStpEnv";

interface PreviewRow extends RankedSegment {
  savedRank: number;
  savedScore: number;
}

function Move({ row }: { row: PreviewRow }) {
  const moved = row.savedRank - row.rank;
  if (moved === 0) {
    return <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground"><Minus className="h-3 w-3" aria-hidden="true" /> Same</span>;
  }
  const Icon = moved > 0 ? ArrowUp : ArrowDown;
  return (
    <span className="inline-flex items-center gap-0.5 text-xs tabular-nums">
      <Icon className="h-3 w-3" aria-hidden="true" /> {moved > 0 ? "Up" : "Down"} {Math.abs(moved)}
    </span>
  );
}

export function ScoringTab({ env, onOpenTab }: { env: StpEnv; onOpenTab: (tab: string) => void }) {
  const [weights, setWeights] = useState<CriterionWeights>(env.model.weights);
  const change = (criterion: SegmentCriterion, value: number) =>
    setWeights((current) => ({ ...current, [criterion]: clampWeight(value) }));

  const errors = validateWeights(weights);
  const dirty = !sameWeights(weights, env.model.weights);

  const rows = useMemo<PreviewRow[]>(() => {
    const saved = rankSegments(env.scopedSegments, env.model.weights);
    const savedRanks = ranksById(saved);
    return rankSegments(env.scopedSegments, weights).map((row) => ({
      ...row,
      savedRank: savedRanks[row.id],
      savedScore: saved.find((s) => s.id === row.id)?.score ?? 0,
    }));
  }, [env.scopedSegments, env.model.weights, weights]);

  /* Bars are drawn against the best score on screen, saved or previewed, so neither runs off the track. */
  const topScore = Math.max(1, ...rows.flatMap((row) => [row.score, row.savedScore]));

  const save = () => {
    if (hasErrors(errors)) return;
    env.scoring.updateIn(SCORING_MODEL_ID, { weights, savedOn: TODAY, savedByStakeholderId: env.actorId });
    toast.success("Weights saved. The saved ranks now match the preview.");
  };

  const columns: Column<PreviewRow>[] = [
    { key: "preview", label: "Preview rank", right: true, sort: (r) => r.rank, csv: (r) => r.rank, cell: (r) => <span data-testid="preview-rank">{r.rank}</span> },
    { key: "move", label: "Move", cell: (r) => <Move row={r} />, sort: (r) => r.savedRank - r.rank, csv: (r) => r.savedRank - r.rank },
    { key: "segment", label: "Segment", sort: (r) => r.segment.name, csv: (r) => r.segment.name, cell: (r) => r.segment.name },
    ...SEGMENT_CRITERIA.map<Column<PreviewRow>>((criterion) => ({
      key: criterion,
      label: CRITERION_LABELS[criterion],
      right: true,
      sort: (r) => r.segment.scores[criterion],
      csv: (r) => r.segment.scores[criterion],
      cell: (r) => r.segment.scores[criterion],
    })),
    { key: "score", label: "Preview score", right: true, sort: (r) => r.score, csv: (r) => fmtScore(r.score), cell: (r) => <span data-testid="preview-score">{fmtScore(r.score)}</span> },
    { key: "saved", label: "Saved rank", right: true, sort: (r) => r.savedRank, csv: (r) => r.savedRank, cell: (r) => <span data-testid="saved-rank">{r.savedRank}</span> },
    { key: "savedScore", label: "Saved score", right: true, sort: (r) => r.savedScore, csv: (r) => fmtScore(r.savedScore), cell: (r) => fmtScore(r.savedScore) },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          title="Criterion weights"
          description={
            <>
              Each weight counts as its share of the total. A higher score is always better on every criterion.
              Last saved {fmtDateShort(env.model.savedOn)} by {env.personName(env.model.savedByStakeholderId)}.
            </>
          }
        />
        <CardContent className="space-y-3">
          <ErrorSummary errors={errors} />
          {SEGMENT_CRITERIA.map((criterion) => (
            <div key={criterion} className="grid items-center gap-2 sm:grid-cols-[12rem_1fr_5rem_4rem]">
              <Label htmlFor={`weight-${criterion}`}>
                {CRITERION_LABELS[criterion]}
                <span className="block text-xs font-normal text-muted-foreground">{CRITERION_HINTS[criterion]}</span>
              </Label>
              <Slider
                aria-label={`${CRITERION_LABELS[criterion]} slider`}
                max={MAX_WEIGHT}
                step={1}
                value={[weights[criterion]]}
                disabled={!env.canRun}
                onValueChange={([value]) => change(criterion, value)}
              />
              <Input
                id={`weight-${criterion}`}
                aria-label={`${CRITERION_LABELS[criterion]} weight`}
                type="number"
                min={0}
                max={MAX_WEIGHT}
                className="h-8"
                value={weights[criterion]}
                disabled={!env.canRun}
                onChange={(e) => change(criterion, Number(e.target.value))}
              />
              <span className="text-right text-xs tabular-nums text-muted-foreground">{weightShare(weights, criterion).toFixed(1)}%</span>
            </div>
          ))}
          {env.canRun ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={save} disabled={!dirty}>Save weights</Button>
              <Button size="sm" variant="outline" onClick={() => setWeights(env.model.weights)} disabled={!dirty}>Reset to saved</Button>
              <span className="text-xs text-muted-foreground" data-testid="preview-state">
                {dirty ? "Preview only. Nothing changes until you save." : "The preview matches the saved weights."}
              </span>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Your role can read the scoring model. A strategy lead or insights analyst changes it.</p>
          )}
        </CardContent>
      </Card>

      {rows.length > 0 && (
        <ChartCard
          title="Score by segment"
          basis={`Weighted score of each segment in this scope under the weights above, in preview rank order${dirty ? ". The grey tick is the saved score, so the gap is what saving would change" : ". The preview matches the saved weights"}.`}
          action={<CountChip>{plural(rows.length, "segment")}</CountChip>}
          legend={[
            { label: "Preview score", colour: CHART_PRIMARY },
            { label: "Saved score", colour: CHART_MUTED },
          ]}
        >
          <ul className="space-y-1.5" data-testid="score-chart">
            {rows.map((row) => (
              <li key={row.id} className="grid grid-cols-[1.5rem_minmax(6rem,14rem)_1fr_3rem] items-center gap-2 text-xs">
                <span className="text-right tabular-nums text-muted-foreground">{row.rank}</span>
                <span className="truncate">{row.segment.name}</span>
                <span className="relative h-2 rounded-full bg-muted" aria-hidden="true">
                  <span
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{ width: `${(row.score / topScore) * 100}%`, backgroundColor: CHART_PRIMARY }}
                  />
                  <span
                    className="absolute -inset-y-0.5 w-0.5 rounded-full"
                    style={{ left: `${(row.savedScore / topScore) * 100}%`, backgroundColor: CHART_MUTED }}
                  />
                </span>
                <span className="text-right tabular-nums">{fmtScore(row.score)}</span>
              </li>
            ))}
          </ul>
        </ChartCard>
      )}

      <p className="text-xs text-muted-foreground">
        Ranked among the {rows.length} segments in this scope. Ties break on the segment name.
      </p>
      <DataList
        id="stp-scoring"
        rows={rows}
        columns={columns}
        text={(r) => r.segment.name}
        empty={<EmptyState icon={ListOrdered} title="No segments to rank in this scope" hint="Scoring ranks the segments of the brands in scope." action={{ label: "Go to segments", onClick: () => onOpenTab("segments") }} />}
      />
    </div>
  );
}
