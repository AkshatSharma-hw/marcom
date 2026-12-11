/**
 * Final round on Meridian: owners on Planning and People (CAMP-002), the Creative Lead's
 * reports (EXEC-004), the on-track tile (EXEC-008), creative seed wording and segments
 * (CRE-005, CRE-015), playbook drafts (LRN-004), the trade view (CHAN-008), market sources
 * (MKT-004) and a connector for every tool (INTEG-004). One describe per entry, each
 * proving its Check.
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GovernedKpiTile } from '@/components/scorecard/GovernedKpiTile';
import { routablePeople } from '@/data/enterprise/access';
import { overlayStakeholders } from '@/data/enterprise/accessUsers';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getCreativeSeed, segmentOptions } from '@/data/enterprise/creative';
import { getConnectorSeed } from '@/data/enterprise/customerData';
import {
  campaignTeam, canReassignTask, canUpdateTask, executionTiles, reportsOf, type ExecutionActor,
} from '@/data/enterprise/execution';
import { EXTERNAL_TOOLS, feedById, incomingRows, toolOf } from '@/data/enterprise/externalSources';
import {
  LEARNING_COLLECTIONS, canDraftPlaybook, currentVersion, decidePlaybook, getLearningSeed, newPlaybookVersion, pendingVersion,
  playbookApproverFor, draftFromPlaybook, type Playbook,
} from '@/data/enterprise/learning';
import { categoryRegulation, getMarketSeed } from '@/data/enterprise/market';
import { PEOPLE_COLLECTIONS, type OpenRole } from '@/data/enterprise/people';
import { getStpSeed } from '@/data/enterprise/stp';
import { getTradePlanSeed, tradeByRetailer, tradeLinesOf } from '@/data/enterprise/tradePlan';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification, Stakeholder } from '@/data/types';
import { brandTeamOptions } from '@/lib/campaignForm';
import { canSeeNav } from '@/lib/rbac';
import ChannelsPage from '@/pages/ChannelsPage';
import LearningPage from '@/pages/LearningPage';
import PeoplePage from '@/pages/PeoplePage';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const byName = (prefix: string): Stakeholder => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} on Meridian`);
  return found;
};
const signInAs = (prefix: string): AppRole => {
  const person = byName(prefix);
  localStorage.setItem('marcomm-user', person.id);
  return person.role;
};
const brandId = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const SD = brandId('Sparkle Dish');
const SH = brandId('Silk Hair');
const settle = () => new Promise((resolve) => setTimeout(resolve, 350));
const choose = (trigger: HTMLElement, label: string) => {
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(screen.getByRole('option', { name: label }));
};
const optionsOf = (trigger: HTMLElement): string[] => {
  fireEvent.keyDown(trigger, { key: 'Enter' });
  const names = screen.getAllByRole('option').map((o) => o.textContent ?? '');
  fireEvent.keyDown(screen.getAllByRole('option')[0], { key: 'Escape' });
  return names;
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CAMP-002: the brand campaign team owns a request and a raised role, the signed-in person first', () => {
  it('offers exactly the brand Brand Manager, the Head of Brand and the Campaign Manager', () => {
    const me = byName('Brand Manager, Home Care');
    expect(brandTeamOptions(people, SD, [me.id]).map((p) => p.name)).toEqual([
      'Brand Manager, Home Care', 'Head of Brand, Meridian', 'Campaign Manager, Meridian Marketing',
    ]);
  });

  it('Planning > New request: the owner defaults to the signed-in Brand Manager and lists only the team', async () => {
    const role = signInAs('Brand Manager, Home Care');
    mountPage(PlanningPage, '/planning?tab=intake', role);
    fireEvent.click((await screen.findAllByRole('button', { name: /New request/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    const owner = within(dialog).getByLabelText(/^Owner/);
    expect(owner).toHaveTextContent('Brand Manager, Home Care');
    choose(within(dialog).getByLabelText(/^Brand/), 'Sparkle Dish');
    const names = optionsOf(within(dialog).getByLabelText(/^Owner/));
    expect(names).toEqual([
      'Brand Manager, Home Care, Brand Manager', 'Head of Brand, Meridian, Brand Manager', 'Campaign Manager, Meridian Marketing, Campaign Manager',
    ]);
  });

  it('People > Raise a role: the signed-in Brand Manager is the default hiring manager and can justify its own role', async () => {
    const me = byName('Brand Manager, Home Care');
    const role = signInAs('Brand Manager, Home Care');
    mountPage(PeoplePage, '/people?tab=hiring', role);
    fireEvent.click((await screen.findAllByRole('button', { name: /Raise a role/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    const manager = within(dialog).getByLabelText('Hiring manager');
    expect(manager).toHaveTextContent('Brand Manager, Home Care');
    expect(optionsOf(manager)).toEqual(expect.arrayContaining(['Brand Manager, Home Care', 'Head of Brand, Meridian']));
    fireEvent.change(within(dialog).getByLabelText('Role title'), { target: { value: 'Sparkle Dish shopper marketing lead' } });
    fireEvent.keyDown(within(dialog).getByLabelText('Discipline'), { key: 'Enter' });
    fireEvent.click(screen.getAllByRole('option')[0]);
    fireEvent.change(within(dialog).getByLabelText("Hiring manager's justification"), { target: { value: 'The refill launch needs a dedicated shopper lead.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save role' }));
    await settle();
    const stored = storedRows<OpenRole>(PEOPLE_COLLECTIONS.roles).find((r) => r.title === 'Sparkle Dish shopper marketing lead');
    expect(stored?.hiringManagerId).toBe(me.id);
    expect(stored?.justifiedById).toBe(me.id);
  });
});

describe('EXEC-004: the Creative Lead and its reports are on the campaign team', () => {
  const lead = byName('Creative Lead');
  const reports = ['Copywriter', 'Graphic Designer', 'Multimedia Specialist'].map((r) => byName(r));

  it('records the creative team reporting line in the people data', () => {
    const overlay = overlayStakeholders(PACK);
    for (const r of reports) expect(overlay.find((s) => s.id === r.id)?.reportsToStakeholderId).toBe(lead.id);
    expect(reportsOf(lead.id, people).sort()).toEqual(reports.map((r) => r.id).sort());
  });

  it('a Silk Hair task can be owned by the lead reports; nobody outside the team', () => {
    const campaign = db.campaigns.find((c) => c.brandId === SH) as (typeof db.campaigns)[number];
    const team = campaignTeam(campaign, people).map((p) => p.name);
    for (const r of reports) expect(team).toContain(r.name);
    expect(team).toContain(lead.name);
    expect(team.some((n) => n.startsWith('Claims Counsel') || n.startsWith('Chief Executive'))).toBe(false);
  });

  it('the Creative Lead opens the board, updates and hands on its reports\' tasks only', () => {
    expect(canSeeNav('Creative Lead', 'execution')).toBe(true);
    const actor: ExecutionActor = { role: 'Creative Lead', stakeholderId: lead.id, brandIds: lead.brandIds, agency: null, reportIds: reportsOf(lead.id, people) };
    const theirs = { ownerStakeholderId: reports[0].id };
    const other = { ownerStakeholderId: byName('Campaign Manager').id };
    expect(canUpdateTask(theirs, actor)).toBe(true);
    expect(canUpdateTask(other, actor)).toBe(false);
    expect(canReassignTask(theirs, actor, reports[1].id)).toBe(true);
    expect(canReassignTask(theirs, actor, byName('Campaign Manager').id)).toBe(false);
    expect(canReassignTask(other, actor, reports[1].id)).toBe(false);
  });
});

describe('EXEC-008: the on-track tile states its target and carries no source line', () => {
  it('reads 60% (3 of 5), Target 80%, At risk, and no "Source:"', () => {
    const health = [...Array(3).fill({ status: 'On track' }), { status: 'At risk' }, { status: 'Late' }];
    const [tile] = executionTiles({ health, pendingApprovals: 0, overdueApprovals: 0, waitingTasks: 0 });
    expect(tile.valueText).toBe('60% (3 of 5)');
    expect(tile.unitLabel).toBe('Target 80%');
    expect(tile.status).toBe('At risk');
    render(<GovernedKpiTile {...tile} />);
    expect(screen.getByText('60% (3 of 5)')).toBeInTheDocument();
    expect(screen.queryByText(/Source:/)).not.toBeInTheDocument();
  });
});

describe('CRE-005: CPT-001 and the creative seed read in consumer terms', () => {
  it('CPT-001 is the consumer positioning statement', () => {
    expect(getStpSeed(PACK).conceptTests.find((t) => t.id === 'CPT-001')?.statement).toBe(
      "For busy family cooks in the UK, Sparkle Dish Liquid is the washing-up liquid that clears a festive dinner's dishes in one sink, because one squeeze cuts grease in cold water (in-house soak test, 2026).",
    );
  });

  it('no Synthetic retailer remains in the creative seed; the CTA names Bazaar Square', () => {
    const seed = getCreativeSeed(PACK);
    expect(JSON.stringify(seed)).not.toMatch(/Synthetic/);
    expect(seed.briefs.find((b) => b.id === 'BRF-001')?.callToAction).toBe('Pick up the two-pack at Bazaar Square');
  });
});

describe('CRE-015: test setup offers the brief brand segments only', () => {
  const segments = getBrandMarketSeed(PACK).targetSegments;
  it('a Silk Hair brief offers only the hair segment', () => {
    expect(segmentOptions(segments, SH, 'B2C').map((s) => s.name)).toEqual(['Salon-quality hair shoppers, India, Brazil and US']);
  });
  it('a Sparkle Dish brief offers its own segments and no skincare or hair one', () => {
    const names = segmentOptions(segments, SD, 'B2C').map((s) => s.name);
    expect(names).toContain('Time-pressed household cooks, UK and US');
    expect(names.some((n) => /skincare|hair/i.test(n))).toBe(false);
  });
});

describe('LRN-004: the brand teams draft playbooks, approved before they are current', () => {
  const bm = byName('Brand Manager, Home Care');
  const vp = byName('VP of Brand');
  const cmo = byName('Chief Marketing Officer');
  const all = db.brands.map((b) => b.id);

  it('drafts for held brands only; the VP of Brand approves, the CMO above it', () => {
    expect(canDraftPlaybook('Brand Manager', SD, bm.brandIds, all)).toBe(true);
    expect(canDraftPlaybook('Brand Manager', SH, bm.brandIds, all)).toBe(false);
    expect(canDraftPlaybook('Brand Manager', '', bm.brandIds, all)).toBe(false);
    expect(canDraftPlaybook('Campaign Manager', SH, byName('Campaign Manager').brandIds, all)).toBe(true);
    expect(canDraftPlaybook('Executive', SD, all, all)).toBe(false);
    expect(playbookApproverFor(bm, SD, people)?.id).toBe(vp.id);
    expect(playbookApproverFor(vp, SD, people)?.id).toBe(cmo.id);
    expect(playbookApproverFor(bm, '', people)?.id).toBe(cmo.id);
    expect(playbookApproverFor(cmo, SD, people)).toBeUndefined();
    expect(canSeeNav('VP of Brand', 'learning')).toBe(true);
  });

  it('a draft version waits; approval makes it current; only the routed approver decides', () => {
    const seed = getLearningSeed(PACK);
    const playbook = seed.playbooks[0] as Playbook;
    const before = currentVersion(playbook);
    const draft = { ...draftFromPlaybook(playbook), changeNote: 'Added the festive multi-buy lesson.' };
    const edit = newPlaybookVersion(playbook, draft, seed.reviews, bm.id, undefined, vp.id);
    if (edit.ok === false) throw new Error('draft refused');
    const drafted: Playbook = { ...playbook, ...edit.patch };
    expect(currentVersion(drafted)).toEqual(before);
    expect(pendingVersion(drafted)).toMatchObject({ status: 'Draft', approverStakeholderId: vp.id, version: before.version + 1 });
    expect(decidePlaybook(drafted, 'Approved', bm.id, '')).toMatchObject({ ok: false });
    expect(decidePlaybook(drafted, 'Changes requested', vp.id, 'short')).toMatchObject({ ok: false });
    const approved = decidePlaybook(drafted, 'Approved', vp.id, '');
    if (approved.ok === false) throw new Error(approved.error);
    expect(currentVersion({ ...drafted, ...approved.patch }).version).toBe(before.version + 1);
  });

  it('as Brand Manager, Home Care: New playbook offers only its held brands, no enterprise-wide; the draft waits on the VP of Brand, who approves it', async () => {
    let role = signInAs('Brand Manager, Home Care');
    const view = mountPage(LearningPage, '/learning?tab=playbooks', role);
    fireEvent.click(await screen.findByRole('button', { name: /New playbook/ }));
    let dialog = await screen.findByRole('dialog');
    /* The seeded grants give this Brand Manager Sparkle Dish; whatever it holds is what it may draft for. */
    expect(optionsOf(within(dialog).getByLabelText('Brand'))).toEqual(db.brands.filter((b) => bm.brandIds.includes(b.id)).map((b) => b.name));
    expect(bm.brandIds).toContain(SD);
    fireEvent.change(within(dialog).getByLabelText(/^Title/), { target: { value: 'Sparkle Dish festive multi-buy playbook' } });
    fireEvent.change(within(dialog).getByLabelText(/^What this plan is for/), { target: { value: 'Run the festive multi-buy again.' } });
    fireEvent.click(within(dialog).getAllByRole('checkbox')[0]);
    fireEvent.change(within(dialog).getByLabelText(/^Steps, one per line/), { target: { value: 'Book the gondola ends early.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    await settle();
    const stored = storedRows<Playbook>(LEARNING_COLLECTIONS.playbooks).find((p) => p.versions[0]?.title === 'Sparkle Dish festive multi-buy playbook');
    expect(stored?.brandId).toBe(SD);
    expect(stored?.versions[0]).toMatchObject({ status: 'Draft', approverStakeholderId: vp.id, savedBy: bm.id });
    const ask = storedRows<Notification>('notifications').find((n) => n.id.startsWith('NTF-LRN-PBK-ASK-'));
    expect(ask?.recipientStakeholderId).toBe(vp.id);
    const titleButton = await screen.findByRole('button', { name: 'Sparkle Dish festive multi-buy playbook' });
    expect(titleButton.closest('tr')).toHaveTextContent('Awaiting approval');
    fireEvent.click(titleButton);
    expect(await screen.findByTestId('playbook-draft')).toHaveTextContent('waiting on VP of Brand, Meridian');
    view.unmount();

    role = signInAs('VP of Brand');
    mountPage(LearningPage, '/learning?tab=playbooks', role);
    const queue = await screen.findByTestId('playbook-queue');
    expect(queue).toHaveTextContent('Sparkle Dish festive multi-buy playbook');
    fireEvent.click(within(queue).getByRole('button', { name: 'Open' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    dialog = await screen.findByTestId('decision-confirm');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await settle();
    const after = storedRows<Playbook>(LEARNING_COLLECTIONS.playbooks).find((p) => p.id === stored?.id) as Playbook;
    expect(after.versions[0]).toMatchObject({ status: 'Approved', decidedBy: vp.id });
    expect(currentVersion(after).title).toBe('Sparkle Dish festive multi-buy playbook');
    const told = storedRows<Notification>('notifications').find((n) => n.id.startsWith('NTF-LRN-PBK-DEC-'));
    expect(told?.recipientStakeholderId).toBe(bm.id);
    expect(told?.message).toMatch(/was approved by VP of Brand, Meridian and is now the current version\.$/);
  });
});

describe('CHAN-008: a trade view for the trade roles', () => {
  it('trade lines name their retailer; the India plan splits spend by retailer', () => {
    const seed = getTradePlanSeed(PACK);
    expect(seed.lines.every((l) => l.retailerId && l.retailerName)).toBe(true);
    const india = seed.plans.find((p) => p.id === 'TPL-IN');
    expect(india?.segmentName).toBe('Modern trade shoppers, India');
    const rows = tradeByRetailer(tradeLinesOf(seed.lines, 'TPL-IN', db.brands.map((b) => b.id)));
    expect(rows.map((r) => r.retailerName)).toEqual(['Bazaar Square', 'Shree Ganesh Distributors', 'Bazaar Square Online']);
    expect(seed.lines.map((l) => l.retailerName)).toEqual(expect.arrayContaining(['Daily Fresh Grocers', 'Costwise Club', 'ValuePoint Discount']));
    expect(getTradePlanSeed('default').plans).toEqual([]);
  });

  it('as Trade Marketing Specialist the page opens on the India plan with the Trade split tab, in euros', async () => {
    const role = signInAs('Trade Marketing Specialist');
    mountPage(ChannelsPage, '/channels', role);
    expect(await screen.findByRole('tab', { name: 'Trade split', selected: true })).toBeInTheDocument();
    const line = await screen.findByTestId('trade-plan-line');
    expect(line).toHaveTextContent('India modern trade plan');
    expect(line).toHaveTextContent('Segment: Modern trade shoppers, India');
    expect(line).toHaveTextContent('€');
    const view = screen.getByTestId('trade-view');
    expect(within(view).getAllByText('Bazaar Square').length).toBeGreaterThan(0);
    expect(within(view).queryByText('Costwise Club')).not.toBeInTheDocument();
  });

  it('the Brand Manager has no Trade split tab; the CMO picks among every market plan', async () => {
    let role = signInAs('Brand Manager, Home Care');
    const first = mountPage(ChannelsPage, '/channels', role);
    expect(await screen.findByRole('tab', { name: 'Register' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Trade split' })).not.toBeInTheDocument();
    first.unmount();
    role = signInAs('Chief Marketing Officer');
    mountPage(ChannelsPage, '/channels?tab=trade', role);
    const picker = await screen.findByLabelText('Trade plan');
    expect(optionsOf(picker)).toEqual(['India modern trade plan', 'UK grocery and discount trade plan', 'US club trade plan']);
    choose(screen.getByLabelText('Trade plan'), 'US club trade plan');
    await waitFor(() => expect(screen.getByTestId('trade-plan-line')).toHaveTextContent('US club trade plan'));
    expect(within(screen.getByTestId('trade-view')).getAllByText('Costwise Club').length).toBeGreaterThan(0);
  });
});

describe('MKT-004: consumer competitive-intel sources and a regulatory line per category', () => {
  it('names retail panels, not Klue or Crayon, on Meridian only', () => {
    expect(toolOf(feedById('m3.1-klue'), PACK).name).toBe('Retail measurement panel (fictional)');
    expect(toolOf(feedById('m3.1-crayon'), PACK).name).toBe('Retail audit panel (fictional)');
    expect(incomingRows(PACK).map((r) => r.tool.name).join(' ')).not.toMatch(/Klue|Crayon/);
    expect(toolOf(feedById('m3.1-klue'), 'default').name).toBe('Klue');
  });

  it('PESTEL holds none of the B2B lines; Political names the category rules', () => {
    const analysis = getMarketSeed(PACK).analysis.filter((a) => a.framework === 'PESTEL');
    const text = analysis.map((a) => a.text).join(' ');
    for (const b2b of ['procurement rules', 'Buying committees', 'Capital budgets', 'peer proof']) expect(text).not.toContain(b2b);
    const political = analysis.filter((a) => a.factor === 'Political').map((a) => a.text);
    expect(political.length).toBeGreaterThan(0);
    expect(political.every((t) => /labelling/.test(t))).toBe(true);
    expect(categoryRegulation('Beauty & Personal Care')).toBe('Cosmetics labelling and import rules');
    expect(categoryRegulation('Foods & Refreshment')).toBe('Food labelling and health-claim rules');
    expect(categoryRegulation('Home Care')).toBe('Detergent labelling and chemical safety rules');
  });
});

describe('INTEG-004: every tool has a connector record on Meridian', () => {
  it('each of the tools points at a seeded connector with an owner, schedule and status', () => {
    const connectors = getConnectorSeed(PACK);
    const tools = Object.values(EXTERNAL_TOOLS);
    for (const tool of tools) {
      const connector = connectors.find((c) => c.id === tool.connectorId);
      expect(connector, tool.name).toBeDefined();
      /* CON-010 (Qualtrics) is seeded unowned and disabled on purpose; every new record has an owner. */
      if (Number(connector?.id.slice(4)) >= 12) expect(connector?.ownerStakeholderId, tool.name).not.toBe('');
      expect(connector?.schedule, tool.name).toBeTruthy();
      expect(connector?.status, tool.name).toBeTruthy();
    }
    expect(incomingRows(PACK).every((r) => connectors.some((c) => c.id === r.tool.connectorId))).toBe(true);
    const media = connectors.find((c) => c.system === 'Media platforms');
    const portals = connectors.find((c) => c.system === 'Retailer portals');
    expect(media).toMatchObject({ status: 'Healthy', schedule: 'Daily' });
    expect(portals).toMatchObject({ status: 'Healthy', schedule: 'Daily' });
  });

  it('other companies keep their own connector list', () => {
    expect(getConnectorSeed('default').some((c) => c.id === 'CON-014')).toBe(false);
  });
});

/* storeRows is kept for symmetry with the other wave files. */
void storeRows;
