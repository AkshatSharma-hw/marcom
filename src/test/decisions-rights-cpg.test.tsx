/**
 * Decisions round on Meridian (cpg), rights: CRE-010 (the Content Lead is view-only on
 * creative decisions; the role matrix and the module rule agree) and SOC-013 (the Social
 * Media Specialist and the Content Strategist read /guardrails and /dam; the composer links
 * the claim library, the brand style guide on Guardrails and the asset library) and
 * LOGIN-001 (kept: "Head of Brand" is a person-level title on a Brand Manager, not a base role).
 */

import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { canApproveDecision, creativeRoleNote } from '@/data/enterprise/creative';
import type { AppRole } from '@/data/types';
import { orgCodesOn } from '@/lib/orgRoles';
import { canDo, canReachPath } from '@/lib/rbac';
import { MODULE_RIGHTS } from '@/lib/roleMatrix';
import CreativePage from '@/pages/CreativePage';
import DamPage from '@/pages/DamPage';
import GuardrailsPage from '@/pages/GuardrailsPage';
import SocialPage from '@/pages/SocialPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const named = (name: string) => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} in ${PACK}`);
  return found;
};
const CONTENT_LEAD = named('Content Lead, Enterprise Marketing');
const CREATIVE_LEAD = named('Creative Lead, Enterprise Marketing');
const SPECIALIST = named('Social Media Specialist, Meridian');
const STRATEGIST = named('Content Strategist, Enterprise Marketing');
const as = (person: (typeof people)[number], Page: Parameters<typeof mountPage>[0], path: string) => {
  localStorage.setItem('marcomm-user', person.id);
  return mountPage(Page, path, person.role as AppRole);
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => cleanup());

describe('CRE-010 (decided): the Content Lead reads creative decisions; the Creative Lead approves', () => {
  const actor = (p: (typeof people)[number]) => ({ role: p.role as AppRole, brandIds: p.brandIds, agencyCampaignIds: null });
  const brand = CREATIVE_LEAD.brandIds[0];

  it('the rule, the role matrix and the org rights agree', () => {
    expect(CONTENT_LEAD.role).toBe('Content Manager');
    expect(canApproveDecision(actor(CONTENT_LEAD), brand)).toBe(false);
    expect(canApproveDecision(actor(CREATIVE_LEAD), brand)).toBe(true);
    expect(MODULE_RIGHTS.creative.approve).not.toContain('Content Manager');
    expect(canDo('Content Manager', 'creative', 'approve')).toBe(false);
    expect(canDo('Creative Lead' as AppRole, 'creative', 'approve')).toBe(true);
    expect(creativeRoleNote('Content Manager', { creativeLead: true })).toBe('View only: the Creative Lead approves decisions.');
  });

  it('on Decisions the Content Lead reads the banner and has no "Record a decision"', async () => {
    as(CONTENT_LEAD, CreativePage, '/creative?tab=decisions');
    expect(await screen.findByTestId('role-note')).toHaveTextContent('View only: the Creative Lead approves decisions.');
    expect(screen.getByText(/The Creative Lead approves each decision\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Record a decision on / })).toBeNull();
  });
});

describe('SOC-013 (decided): writers read the claim library, the brand style guide and the asset library', () => {
  it('gives the Specialist and the Strategist view, and nothing more, on /guardrails and /dam', () => {
    for (const role of ['Social Media Specialist', 'Content Strategist / Copywriter']) {
      expect(orgCodesOn(role, 'guardrails')).toBe('V');
      expect(orgCodesOn(role, 'dam')).toBe('V');
      expect(canReachPath(role as AppRole, '/guardrails?tab=claims')).toBe(true);
      expect(canReachPath(role as AppRole, '/dam')).toBe(true);
    }
  });

  it('the composer links all three references for the Strategist', async () => {
    as(STRATEGIST, SocialPage, '/social?tab=composer');
    const refs = await screen.findByTestId('composer-references');
    expect(within(refs).getByRole('link', { name: 'Claim library' })).toHaveAttribute('href', '/guardrails?tab=claims');
    expect(within(refs).getByRole('link', { name: 'Brand style guide' })).toHaveAttribute('href', '/guardrails?tab=rules');
    expect(within(refs).getByRole('link', { name: 'Asset library' })).toHaveAttribute('href', '/dam');
    expect(screen.getByRole('link', { name: 'asset library' })).toHaveAttribute('href', '/dam');
  });

  it('both pages open read only for the Strategist and the Specialist', async () => {
    for (const person of [STRATEGIST, SPECIALIST]) {
      as(person, GuardrailsPage, '/guardrails?tab=claims');
      expect(await screen.findByRole('tab', { name: /^Claim library/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^(New|Add|Edit|Approve|Sign|Request)\s/ })).toBeNull();
      cleanup();
      as(person, DamPage, '/dam');
      await screen.findAllByRole('tab');
      expect(screen.queryByRole('button', { name: /^(Upload|New|Edit|Approve|Submit)\s/ })).toBeNull();
      cleanup();
    }
  });
});

describe('LOGIN-001 (kept): "Head of Brand" stays a person-level title, with no base role', () => {
  it('the Head of Brand is a Brand Manager holding every brand, and no role is named Head of Brand', () => {
    const head = named('Head of Brand, Meridian');
    expect(head.role).toBe('Brand Manager');
    expect(people.some((p) => (p.role as string) === 'Head of Brand')).toBe(false);
    expect(Object.keys(MODULE_RIGHTS.creative)).not.toContain('Head of Brand');
  });
});
