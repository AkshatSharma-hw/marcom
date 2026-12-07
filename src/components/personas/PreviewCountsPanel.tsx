/** FR-3.3.05. How many leads would cross the MQL threshold. Read-only, in the form and the sheet. */

import { SimulatedChip } from "@/components/programs/shared";
import { fmtCount, previewRuleSet, type ScoringRules } from "@/data/enterprise/personas";
import type { PersonasEnv } from "./usePersonasEnv";

export function PreviewCountsPanel({ env, rules }: { env: PersonasEnv; rules: ScoringRules }) {
  const preview = previewRuleSet(rules, env.scoring);
  const figures: [string, string, string][] = [
    ["crossing", "Would cross the MQL threshold", fmtCount(preview.crossing)],
    ["above", "At or above it with these rules", `${fmtCount(preview.atOrAbove)} of ${fmtCount(preview.leads)}`],
    ["now", "At or above it today", fmtCount(preview.atOrAboveNow)],
    ["falling", "Would fall below it", fmtCount(preview.fallingBelow)],
    ["capped", "Held at the score cap", fmtCount(preview.capped)],
  ];
  return (
    <div className="space-y-2 rounded-md border p-3" data-testid="scoring-preview">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-medium">Preview at an MQL threshold of {preview.threshold}</h4>
        <SimulatedChip>Preview only</SimulatedChip>
      </div>
      {preview.leads === 0 ? (
        <p className="text-xs text-muted-foreground">No lead in this scope is covered by these rules.</p>
      ) : (
        <dl className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {figures.map(([id, label, value]) => (
            <div key={id} data-testid={`preview-${id}`}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-lg font-normal tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-xs text-muted-foreground">Leads in scope: {env.scopeLabel}. Compared with the score lifecycle automation holds today. Nothing is written back to any lead.</p>
    </div>
  );
}
