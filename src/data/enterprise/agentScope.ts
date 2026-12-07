/**
 * AGENT-001. Which agents a role is shown in the agent catalogue. An outside agency
 * sees only the agents that work on content and assets: drafting, variants, localization
 * and the brand check its work is held to. Agents that reach budget, crisis, planning,
 * finance or analytics stay hidden, as the AI context page tells the agency it gets "no
 * budget, KPI, policy or crisis data". Every other role reads the whole catalogue.
 */

import type { MarcomAgent } from '@/data/types';

/**
 * The lifecycle stages an agency's agents may sit in. Create is drafting, variants and
 * localization; comply and govern are the brand check (the Brand Governance Agent holds
 * no budget or crisis record). **Assumption**: the brand check is shown although its
 * agent is named for governance, because the fix list names the brand check.
 */
export const AGENCY_AGENT_STAGES: readonly string[] = ['govern', 'create', 'comply'];

export const agentVisibleTo = (role: string, agent: Pick<MarcomAgent, 'stageKeys'>): boolean =>
  role !== 'Agency User' || (agent.stageKeys.length > 0 && agent.stageKeys.every((key) => AGENCY_AGENT_STAGES.includes(key)));

export const agentsFor = <T extends Pick<MarcomAgent, 'stageKeys'>>(role: string, agents: readonly T[]): T[] =>
  agents.filter((agent) => agentVisibleTo(role, agent));
