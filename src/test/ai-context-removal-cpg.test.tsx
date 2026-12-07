/**
 * AIC-001 on Meridian. Taking Claim library, Guardrails, Budget ledger or Crisis register
 * off the assistant's source list is held as "Removal awaiting approval" for the Platform
 * Admin and the Legal/Compliance Reviewer. Until both approve, the source stays read, so
 * the Head of Brand's claim question still gets an answer.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AI_CONTEXT_COLLECTIONS, REMOVAL_AWAITING_LABEL, allowedSourceIds, getAiContextSeed, getAssistantKnowledge,
  type ContextSource,
} from '@/data/enterprise/aiContext';
import { getPackDB } from '@/data/seed';
import { activeDemoPackId } from '@/lib/demoPack';
import type { AppRole } from '@/lib/rbac';
import AiContextPage from '@/pages/AiContextPage';
import { routeIntent } from '@/services/copilot';
import { useCollection } from '@/store/DataStore';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getAiContextSeed(PACK);

const view = {} as { sources: ContextSource[] };
function Probe() {
  view.sources = useCollection<ContextSource>(AI_CONTEXT_COLLECTIONS.sources, seed.sources).records;
  return null;
}

const rowOf = (id: string) =>
  screen.getAllByTestId('aicontext.sources-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;

describe('AIC-001: removing a governed source on Meridian', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('holds the AI Operations Lead\'s removal of Claim library, and the Head of Brand still gets a claim answer', () => {
    expect(activeDemoPackId()).toBe(PACK);
    mountPage(AiContextPage, '/ai-context?tab=sources', 'AI Ops Lead' as AppRole, <Probe />);

    fireEvent.click(within(rowOf('claims')).getByRole('button', { name: /Remove/ }));
    fireEvent.change(screen.getByLabelText('Why is it coming off?'), { target: { value: 'Audit found stale proof' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove from list' }));

    expect(rowOf('claims')).toHaveTextContent(REMOVAL_AWAITING_LABEL);
    expect(view.sources.find((s) => s.id === 'claims')?.status).toBe('Awaiting approval');
    expect(allowedSourceIds(view.sources)).toContain('claims');

    const headOfBrand = db.stakeholders.find((s) => s.name === 'Head of Brand, Meridian')!;
    const sparkle = db.brands.find((b) => b.name === 'Sparkle Dish')!;
    const answer = routeIntent(`What can we claim for ${sparkle.name}?`, db, {
      role: headOfBrand.role as AppRole,
      stakeholderId: headOfBrand.id,
      knowledge: getAssistantKnowledge(PACK),
      allowedSourceIds: allowedSourceIds(view.sources),
    });
    expect(answer.answer).not.toMatch(/I cannot answer that/);
    expect(answer.sources).toContain('claims');
  });
});
