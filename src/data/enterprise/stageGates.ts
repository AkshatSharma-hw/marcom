/**
 * Report R41. Stage gates on an idea, as one pure rule every page reads: an idea is
 * promoted to a campaign only on a Go at its gate, a Go moves the idea to the next gate,
 * nothing is decided after a Kill, and a launch campaign reaches Planned only once its
 * idea has passed to the launch gate (G4).
 *
 * The seed names an idea's gate in its words ("RD-2026-005 at G2"); an idea that names
 * none starts at G0. Decisions are records of their own, so the history stays.
 */

import { TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Campaign, Idea } from '@/data/types';
import { reasonProblem } from '@/lib/decisionConfirm';

export const GATE_COLLECTION = 'ideas.gateDecisions';

/** The seed holds no gate decision: every one is recorded in the app. */
export const NO_GATE_DECISIONS: GateDecision[] = [];

export const STAGE_GATES = ['G0', 'G1', 'G2', 'G3', 'G4', 'G5'] as const;
export type StageGate = (typeof STAGE_GATES)[number];

export const GATE_NAMES: Readonly<Record<StageGate, string>> = {
  G0: 'Idea', G1: 'Concept', G2: 'Development', G3: 'Test', G4: 'Launch', G5: 'Live review',
};

/** The gate a launch campaign has to have reached before it is Planned. */
export const LAUNCH_GATE: StageGate = 'G4';

export type GateVerdict = 'Go' | 'Hold' | 'Kill';

export interface GateDecision {
  id: string;
  ideaId: string;
  gate: StageGate;
  verdict: GateVerdict;
  decidedByStakeholderId: string;
  /** ISO date */
  decidedOn: string;
  reason: string;
}

/** The portfolio review decides gates: the CMO, and the VP of Brand for the brands. */
export const GATE_DECIDER_ROLES: readonly AppRole[] = ['CMO', 'VP of Brand' as AppRole];

export const canDecideGateOf = (role: AppRole): boolean => GATE_DECIDER_ROLES.includes(role);

const gateIndex = (gate: StageGate): number => STAGE_GATES.indexOf(gate);

/** The gate the idea's own words name, else G0. */
export function seededGateOf(idea: Pick<Idea, 'description'>): StageGate {
  const named = /\bG([0-5])\b/.exec(idea.description)?.[1];
  return named ? (`G${named}` as StageGate) : 'G0';
}

export interface GateState {
  gate: StageGate;
  /** The Kill that ended it, if one did. */
  killed?: GateDecision;
  /** The latest decision on record. */
  last?: GateDecision;
  decisions: GateDecision[];
}

/** Where an idea stands: its seeded gate moved on by each Go, ended by a Kill. */
export function gateStateOf(idea: Pick<Idea, 'id' | 'description'>, decisions: readonly GateDecision[]): GateState {
  const own = decisions.filter((d) => d.ideaId === idea.id);
  let gate = seededGateOf(idea);
  let killed: GateDecision | undefined;
  for (const d of own) {
    if (killed) break;
    if (d.verdict === 'Kill') killed = d;
    else if (d.verdict === 'Go' && gateIndex(d.gate) === gateIndex(gate) && gateIndex(gate) < STAGE_GATES.length - 1) {
      gate = STAGE_GATES[gateIndex(gate) + 1];
    }
  }
  return { gate, killed, last: own[own.length - 1], decisions: own };
}

/** Why this person cannot record this verdict on this idea now, or null. */
export function gateDecisionBlock(
  idea: Pick<Idea, 'id' | 'description'>,
  verdict: GateVerdict,
  actor: { id: string; role: AppRole },
  decisions: readonly GateDecision[],
  reason: string,
): string | null {
  const state = gateStateOf(idea, decisions);
  if (state.killed) {
    return `${idea.id} was killed at ${state.killed.gate} on ${state.killed.decidedOn}, so no later gate decision is accepted.`;
  }
  if (!canDecideGateOf(actor.role)) return 'The CMO or the VP of Brand decides a stage gate.';
  if (verdict === 'Go' && state.gate === 'G5') return `${idea.id} is at its last gate.`;
  return verdict === 'Go' ? null : reasonProblem(reason, true);
}

export type GateOutcome = { ok: true; decision: Omit<GateDecision, 'id'>; nextGate: StageGate } | { ok: false; error: string };

/** A Go moves the idea to the next gate; a Hold keeps it where it is; a Kill ends it. */
export function decideStageGate(
  idea: Pick<Idea, 'id' | 'description'>,
  verdict: GateVerdict,
  actor: { id: string; role: AppRole },
  decisions: readonly GateDecision[],
  reason: string,
  today: string = TODAY,
): GateOutcome {
  const blocked = gateDecisionBlock(idea, verdict, actor, decisions, reason);
  if (blocked) return { ok: false, error: blocked };
  const { gate } = gateStateOf(idea, decisions);
  const decision = { ideaId: idea.id, gate, verdict, decidedByStakeholderId: actor.id, decidedOn: today, reason: reason.trim() };
  const nextGate = verdict === 'Go' ? STAGE_GATES[gateIndex(gate) + 1] : gate;
  return { ok: true, decision, nextGate };
}

/** Why an idea cannot be promoted to a campaign yet, or null: it needs a standing Go. */
export function promotionGateBlock(idea: Pick<Idea, 'id' | 'description'>, decisions: readonly GateDecision[]): string | null {
  const state = gateStateOf(idea, decisions);
  if (state.killed) return `${idea.id} was killed at ${state.killed.gate}, so it cannot be promoted.`;
  if (!state.last) return `Record a Go at ${state.gate} (${GATE_NAMES[state.gate]}) first: no stage-gate decision is on record for ${idea.id}.`;
  if (state.last.verdict !== 'Go') return `${idea.id} is on hold at ${state.last.gate}; it is promoted after a Go.`;
  return null;
}

/** Why a launch campaign cannot move to Planned yet, or null: its idea has to reach the launch gate. */
export function launchGateBlock(
  campaign: Pick<Campaign, 'ideaId' | 'campaignType'>,
  ideas: readonly Pick<Idea, 'id' | 'description'>[],
  decisions: readonly GateDecision[],
): string | null {
  if (campaign.campaignType !== 'product-launch' || !campaign.ideaId) return null;
  const idea = ideas.find((i) => i.id === campaign.ideaId);
  if (!idea) return null;
  const state = gateStateOf(idea, decisions);
  if (state.killed) return `its idea ${idea.id} was killed at ${state.killed.gate}`;
  return gateIndex(state.gate) < gateIndex(LAUNCH_GATE)
    ? `a launch campaign is Planned only at ${LAUNCH_GATE} (${GATE_NAMES[LAUNCH_GATE]}); its idea ${idea.id} is at ${state.gate}`
    : null;
}
