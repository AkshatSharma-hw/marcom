/**
 * PR-001, PR-002, PR-003 on Meridian: the PR team keeps its own media records, the PR
 * Lead, Brazil works from Brazil by default, and the coverage tile chips read whole.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  PR_COLLECTIONS, canKeepPrRecords, defaultPrRegion, interactionsFor, validateCoverageDraft, validateInteractionDraft,
  type MediaInteraction,
} from '@/data/enterprise/prRecords';
import { getPackDB } from '@/data/seed';
import type { AppRole, MediaContact } from '@/data/types';
import MediaContactDetail from '@/pages/MediaContactDetail';
import PRMediaPage from '@/pages/PRMediaPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const named = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const prLead = named('PR Lead, Brazil');
const prUs = named('PR Manager, United States');
const corpComms = named('Corporate Communications Lead');
const cmo = named('Chief Marketing Officer');
const BR = db.regions.find((r) => r.code === 'BR')?.id as string;

const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const ACTIONS = ['Add contact', 'Log interaction', 'Log coverage', 'New press release'];
const coverageRows = () => screen.getAllByText(/^COV-\d{3}$/).map((el) => el.textContent);
const contactPage = () => (
  <Routes>
    <Route path="/pr/contacts/:id" element={<MediaContactDetail />} />
  </Routes>
);

describe('PR records as rules', () => {
  it('the three PR roles keep the records; others do not', () => {
    for (const person of [prLead, prUs, corpComms]) expect(canKeepPrRecords(person.role), person.name).toBe(true);
    expect(canKeepPrRecords(cmo.role)).toBe(false);
    expect(canKeepPrRecords('Brand Manager')).toBe(false);
  });

  it('PR-002: the PR Lead, Brazil works from Brazil; the PR Manager keeps the top-bar scope', () => {
    expect(defaultPrRegion(prLead.role, prLead, db.regions)).toBe(BR);
    expect(defaultPrRegion(prUs.role, prUs, db.regions)).toBeUndefined();
    expect(defaultPrRegion(corpComms.role, corpComms, db.regions)).toBeUndefined();
  });

  it('checks an interaction and a coverage item, and lists interactions newest first', () => {
    expect(validateInteractionDraft({ mediaContactId: '', date: '2026-11-05', note: '' }, '2026-10-31')).toEqual({
      mediaContactId: 'Choose the contact.',
      date: 'An interaction cannot be in the future.',
      note: 'Say what was discussed.',
    });
    expect(validateCoverageDraft({ headline: '', outlet: 'X', mediaContactId: '', campaignId: '', publishedOn: '2026-10-30', sentiment: '', reach: 'a' }, '2026-10-31'))
      .toEqual({ headline: 'Enter the headline.', sentiment: 'Choose the sentiment.', reach: 'Enter the reach as a whole number.' });
    const row = (id: string, date: string): MediaInteraction =>
      ({ id, mediaContactId: 'MCT-004', date, note: id, loggedByStakeholderId: 'x', loggedByName: 'x', createdAt: date, updatedAt: date });
    expect(interactionsFor('MCT-004', [row('A', '2026-10-01'), row('B', '2026-10-20'), { ...row('C', '2026-10-25'), mediaContactId: 'MCT-001' }]).map((r) => r.id))
      .toEqual(['B', 'A']);
  });
});

describe('PR & media as the PR team', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('PR-001: the PR Lead, PR Manager and Corporate Communications Lead see the four actions; the CMO does not', () => {
    for (const person of [prLead, prUs, corpComms]) {
      signIn(person.id);
      mountPage(PRMediaPage, '/pr', person.role as AppRole);
      for (const action of ACTIONS) expect(screen.getByRole('button', { name: action }), `${person.name}: ${action}`).toBeInTheDocument();
      cleanup();
    }
    signIn(cmo.id);
    mountPage(PRMediaPage, '/pr', cmo.role as AppRole);
    for (const action of ACTIONS) expect(screen.queryByRole('button', { name: action })).toBeNull();
  });

  it('PR-001: a form refuses empty fields inline', async () => {
    signIn(prLead.id);
    mountPage(PRMediaPage, '/pr', prLead.role as AppRole);
    fireEvent.click(screen.getByRole('button', { name: 'New press release' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create draft' }));
    expect(within(dialog).getAllByText('Enter the release title.').length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('Choose the brand.').length).toBeGreaterThan(0);
  });

  it('PR-001: an interaction logged on MCT-004 is listed on its page and moves its last interaction', async () => {
    signIn(prLead.id);
    mountPage(contactPage, '/pr/contacts/MCT-004', prLead.role as AppRole);
    fireEvent.click(screen.getByRole('button', { name: 'Log interaction' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-10-30' } });
    fireEvent.change(within(dialog).getByLabelText('Note'), { target: { value: 'Briefed on the Silk Hair salon partnership' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log interaction' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const stored = storedRows<MediaInteraction>(PR_COLLECTIONS.interactions);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ mediaContactId: 'MCT-004', date: '2026-10-30', loggedByStakeholderId: prLead.id });
    expect(storedRows<MediaContact>('mediaContacts').find((c) => c.id === 'MCT-004')?.lastInteractionAt).toBe('2026-10-30T12:00:00Z');

    const tab = screen.getByRole('tab', { name: 'Relationship' });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    const history = await screen.findByTestId('interaction-history');
    expect(within(history).getByText(/Briefed on the Silk Hair salon partnership/)).toBeInTheDocument();
    expect(within(history).getByText('by PR Lead, Brazil')).toBeInTheDocument();
  });

  it('PR-002: the PR Lead, Brazil sees Brazil only by default, and "All regions" shows all 8', () => {
    signIn(prLead.id);
    mountPage(PRMediaPage, '/pr', prLead.role as AppRole);
    expect(screen.getByTestId('pr-scope')).toHaveTextContent('Scope: Brazil · all brands');
    expect(coverageRows()).toEqual(['COV-007']);
    fireEvent.click(screen.getByRole('button', { name: 'All regions' }));
    expect(coverageRows()).toHaveLength(8);
    expect(screen.getByTestId('pr-scope')).toHaveTextContent('Scope: all regions · all brands');
  });

  it('PR-002: the PR Manager, United States keeps its brand scope (3 items) with no region toggle', () => {
    signIn(prUs.id);
    mountPage(PRMediaPage, '/pr', prUs.role as AppRole);
    expect(screen.queryByTestId('pr-scope')).toBeNull();
    expect(coverageRows()).toHaveLength(3);
  });

  it('PR-003: the chips read "7 of 8 in scope" and "3 of 8 items"', () => {
    signIn(corpComms.id);
    mountPage(PRMediaPage, '/pr', corpComms.role as AppRole);
    expect(screen.getByText('7 of 8 in scope')).toBeInTheDocument();
    expect(screen.getByText('3 of 8 items')).toBeInTheDocument();
  });
});
