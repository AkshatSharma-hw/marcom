/**
 * Report R41. An idea's stage gate: where it stands, the decisions on record, and Go, Hold
 * or Kill for the people who decide gates. The rule is `stageGates.ts`; this only shows it.
 */

import { useState } from "react";
import { toast } from "sonner";

import { CardHead } from "@/components/campaigns/CardHead";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { everyone } from "@/data/enterprise/accessUsers";
import {
  GATE_COLLECTION, NO_GATE_DECISIONS, GATE_NAMES, canDecideGateOf, decideStageGate, gateStateOf, promotionGateBlock,
  type GateDecision, type GateVerdict,
} from "@/data/enterprise/stageGates";
import type { Idea } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";

export function StageGateCard({ idea }: { idea: Idea }) {
  const { role, userId } = useRole();
  const decisions = useCollection<GateDecision>(GATE_COLLECTION, NO_GATE_DECISIONS);
  const [verdict, setVerdict] = useState<GateVerdict | null>(null);
  const state = gateStateOf(idea, decisions.records);
  const actor = { id: userId, role };
  const personName = (id: string) => everyone().find((p) => p.id === id)?.name ?? id;
  const mayDecide = !state.killed && canDecideGateOf(role);
  const promotion = promotionGateBlock(idea, decisions.records);

  const decide = (reason: string) => {
    if (!verdict) return;
    const chosen = verdict;
    setVerdict(null);
    const outcome = decideStageGate(idea, chosen, actor, decisions.records, reason);
    if (outcome.ok === false) return void toast.error(outcome.error);
    decisions.createIn(outcome.decision, "GTD-");
    toast.success(chosen === "Go" ? `Go at ${outcome.decision.gate}: ${idea.id} moves to ${outcome.nextGate}` : `${chosen} recorded at ${outcome.decision.gate}`);
  };

  return (
    <Card data-testid="stage-gate">
      <CardHead
        title="Stage gate"
        description={state.killed
          ? `Killed at ${state.killed.gate} on ${fmtDate(state.killed.decidedOn)}. No later gate decision is accepted.`
          : `At ${state.gate} (${GATE_NAMES[state.gate]}). ${promotion ?? "A Go is on record, so it can be promoted."}`}
      />
      <CardContent className="space-y-3 pb-4 text-sm">
        {state.decisions.length === 0 ? (
          <p className="text-xs text-muted-foreground">No gate decision is on record yet.</p>
        ) : (
          <ul className="space-y-1">
            {state.decisions.map((d) => (
              <li key={d.id}>
                {d.verdict} at {d.gate} by {personName(d.decidedByStakeholderId)}, {fmtDate(d.decidedOn)}{d.reason ? `: ${d.reason}` : ""}
              </li>
            ))}
          </ul>
        )}
        {mayDecide && !state.killed && (
          <div className="flex flex-wrap gap-2">
            {state.gate !== "G5" && <Button size="sm" onClick={() => setVerdict("Go")}>Go</Button>}
            <Button size="sm" variant="outline" onClick={() => setVerdict("Hold")}>Hold</Button>
            <Button size="sm" variant="outline" onClick={() => setVerdict("Kill")}>Kill</Button>
          </div>
        )}
      </CardContent>
      <DecisionConfirm
        open={verdict !== null}
        verb={verdict ?? ""}
        object={`${idea.id} at ${state.gate}`}
        consequence={verdict === "Go"
          ? "The idea passes this gate and moves to the next one."
          : verdict === "Kill"
            ? "The idea stops here. No later gate decision is accepted, and it cannot be promoted."
            : "The idea stays at this gate until a later decision."}
        reasonRequired={verdict !== "Go"}
        onCancel={() => setVerdict(null)}
        onConfirm={decide}
      />
    </Card>
  );
}
