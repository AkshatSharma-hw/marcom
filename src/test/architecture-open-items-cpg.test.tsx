/**
 * ARCH-001 on Meridian, the entry's own Check. Since ARCH-002 the seed places Silk Hair as a
 * product brand, so each test first takes its role away and puts its card back in draft,
 * the state the entry was found in. Silk Hair orphaned, neither
 * approver can sign version 3 and the page says why. Once Silk Hair has a role, the
 * CMO and the VP of Brand sign, and no brand reaches the Rulebook without a role.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

import { ARCHITECTURE_COLLECTIONS, getArchitectureSeed, type ArchitectureVersion } from '@/data/enterprise/architecture';
import { BRAND_COLLECTIONS, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';
import ArchitecturePage from '@/pages/ArchitecturePage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

const silk = getPackDB('cpg').brands.find((b) => b.name === 'Silk Hair');
const REASON = 'Resolve 2 open items before signing: give Silk Hair a brand role and a parent or endorser.';

const versions = (role: AppRole) => mountPage(ArchitecturePage, '/architecture?tab=versions', role);
const open = () => storedRows<ArchitectureVersion>(ARCHITECTURE_COLLECTIONS.versions).find((v) => v.id === 'ARV-003');
const approve = (gate: string) => screen.getByRole('button', { name: `Approve as ${gate}` });

/** The state ARCH-001 was found in: Silk Hair with no role and a draft card. */
function orphanSilkHair() {
  storeRows(ARCHITECTURE_COLLECTIONS.roles, getArchitectureSeed('cpg').roles.map((r) => (r.brandId === silk?.id ? { ...r, role: '' } : r)));
  storeRows(BRAND_COLLECTIONS.brandCards, getBrandMarketSeed('cpg').brandCards.map((c) => (c.brandId === silk?.id ? { ...c, status: 'Draft' } : c)));
}

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
  orphanSilkHair();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ARCH-001 on the cpg pack', () => {
  it('lists Silk Hair as open and shuts both gates with the reason', () => {
    expect(silk).toBeDefined();
    for (const gate of ['CMO', 'VP of Brand'] as const) {
      versions(gate);
      const panel = within(screen.getByTestId('approval-warnings'));
      expect(panel.getByText(/^Silk Hair is an orphan/)).toBeInTheDocument();
      expect(panel.getByText(/^Silk Hair does not fit/)).toBeInTheDocument();
      expect(approve(gate)).toBeDisabled();
      expect(approve(gate)).toHaveAccessibleDescription(REASON);
      expect(screen.getByTestId('approve-blocked')).toHaveTextContent(REASON);
      fireEvent.click(approve(gate));
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      cleanup();
    }
    expect(open()?.signOffs ?? []).toEqual([]);
  });

  it('opens the gates once Silk Hair has a role, and publishes it with that role', () => {
    mountPage(ArchitecturePage, `/architecture?brand=${silk?.id}`, 'CMO');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Role' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: 'Product brand' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    cleanup();

    versions('CMO');
    /* The draft note stays, and does not block: a draft card is left out of the version. */
    expect(screen.getByTestId('approval-warnings')).toHaveTextContent('To look at before approving (1)Silk Hair card is a draft');
    expect(screen.queryByText(/^Silk Hair is an orphan/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('approve-blocked')).not.toBeInTheDocument();
    expect(approve('CMO')).toBeEnabled();
    const sign = (gate: string) => {
      fireEvent.click(approve(gate));
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Approve' }));
    };
    sign('CMO');
    expect(open()).toMatchObject({ status: 'In approval', locked: false });
    cleanup();

    versions('VP of Brand');
    sign('VP of Brand');
    expect(open()).toMatchObject({ status: 'Approved', locked: true });
    /* What the entry was about: no brand reaches the Rulebook without a role. */
    const published = open() as ArchitectureVersion;
    expect(published.roles.length).toBeGreaterThan(0);
    expect(published.roles.every((r) => r.role !== '')).toBe(true);
  });
});
