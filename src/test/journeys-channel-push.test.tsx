/**
 * JRN-001, at Meridian (the cpg pack). A role pushes a draft only to the channels it owns,
 * and the same rule gates "Recall draft". The Internal Communications Manager owns the
 * Employee intranet, the PR Manager the press desk, the Campaign Manager every channel, and
 * the Platform Admin reads the page only (XC-020).
 */

import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

import { canPushToChannel, channelPushRefusal } from '@/data/selectors/channelPush';
import { getPackDB } from '@/data/seed';
import type { AppRole, ChannelExecution } from '@/data/types';
import JourneysChannels from '@/pages/JourneysChannels';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

const db = getPackDB('cpg');
const channel = (name: string) => db.channels.find((c) => c.name === name)!;
const ROLES: AppRole[] = ['Campaign Manager', 'Internal Comms Manager', 'PR Manager', 'Platform Admin'];

/** Which channels each role may push to, by name, straight from the rule. */
const pushable = (role: AppRole) =>
  db.channels.filter((c) => canPushToChannel(db, role, c)).map((c) => c.name).sort();

describe('JRN-001: the rule', () => {
  it('the Internal Communications Manager pushes to the Employee intranet only', () => {
    expect(pushable('Internal Comms Manager')).toEqual(['Employee intranet']);
  });

  it('the PR Manager pushes to Press relations only, never to Lifecycle email', () => {
    expect(pushable('PR Manager')).toEqual(['Press relations']);
    expect(channelPushRefusal(db, 'PR Manager', channel('Lifecycle email'))).toBe(
      'Lifecycle email is owned by Content Lead, Enterprise Marketing; the PR Manager pushes only to the channels it owns.',
    );
  });

  it('the Campaign Manager pushes to every channel', () => {
    expect(pushable('Campaign Manager')).toEqual(db.channels.map((c) => c.name).sort());
  });

  it('the Platform Admin pushes to none, even where it would otherwise qualify', () => {
    expect(pushable('Platform Admin')).toEqual([]);
    expect(channelPushRefusal(db, 'Platform Admin', channel('Employee intranet'))).toMatch(/reads journeys and channels only/);
  });

  it('a role that cannot open the page pushes nowhere, even a channel it owns in the registry', () => {
    // Content Lead owns Lifecycle email and Brand website in the registry, but runs no delivery here.
    expect(pushable('Content Manager')).toEqual([]);
  });
});

describe('JRN-001 on the page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
    // The seed has drafts on the consumer channels and queued drafts on email (CHX-009) and
    // the intranet (CHX-040), but no draft on Press relations or the intranet. Add one on each
    // so every push button the rule allows has a row to appear on.
    const rows: ChannelExecution[] = [...db.channelExecutions];
    const press = db.channelExecutions.find((e) => e.channelId === channel('Press relations').id)!;
    const intranet = db.channelExecutions.find((e) => e.id === 'CHX-040')!;
    rows.push({ ...press, id: 'CHX-901', status: 'draft' }, { ...intranet, id: 'CHX-902', status: 'draft' });
    storeRows('channelExecutions', rows);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const pushButtons = () =>
    screen.queryAllByRole('button', { name: /^Push as draft to / }).map((b) => b.textContent?.trim());
  const recallCount = () => screen.queryAllByRole('button', { name: /^Recall draft$/ }).length;

  it('as Internal Communications Manager only "Push as draft to Employee intranet" appears', () => {
    mountPage(JourneysChannels, '/journeys', 'Internal Comms Manager');
    const pushes = pushButtons();
    expect(pushes.length).toBeGreaterThan(0);
    expect(new Set(pushes)).toEqual(new Set(['Push as draft to Employee intranet']));
    // CHX-040 is the intranet's queued draft: it may recall that one, and no consumer channel's.
    expect(recallCount()).toBe(1);
  });

  it('as PR Manager there is no Lifecycle email push and no intranet recall', () => {
    mountPage(JourneysChannels, '/journeys', 'PR Manager');
    const pushes = pushButtons();
    expect(pushes).not.toContain('Push as draft to Lifecycle email');
    expect(new Set(pushes)).toEqual(new Set(['Push as draft to Press relations']));
    expect(recallCount()).toBe(0);
  });

  it('as Campaign Manager every channel with a draft can be pushed, Lifecycle email included', () => {
    mountPage(JourneysChannels, '/journeys', 'Campaign Manager');
    const pushes = new Set(pushButtons());
    expect(pushes).toContain('Push as draft to Lifecycle email');
    expect(pushes).toContain('Push as draft to Employee intranet');
    expect(recallCount()).toBeGreaterThan(1);
  });

  it('as Platform Admin there is no push and no recall', () => {
    mountPage(JourneysChannels, '/journeys', 'Platform Admin');
    expect(pushButtons()).toEqual([]);
    expect(recallCount()).toBe(0);
  });

  it('the intranet push the Internal Communications Manager makes still goes through', () => {
    mountPage(JourneysChannels, '/journeys', 'Internal Comms Manager');
    const before = storedRows<ChannelExecution>('channelExecutions').find((e) => e.id === 'CHX-902');
    expect(before?.status).toBe('draft');
    const [button] = screen.getAllByRole('button', { name: 'Push as draft to Employee intranet' });
    expect(button).not.toBeDisabled();
    fireEvent.click(button);
    expect(storedRows<ChannelExecution>('channelExecutions').find((e) => e.id === 'CHX-902')?.status).toBe('queued');
  });

  it.each(ROLES)('%s: buttons match the rule on every row', (role) => {
    mountPage(JourneysChannels, '/journeys', role);
    const allowed = new Set(pushable(role).map((name) => `Push as draft to ${name}`));
    for (const label of pushButtons()) expect(allowed.has(label!)).toBe(true);
  });
});
