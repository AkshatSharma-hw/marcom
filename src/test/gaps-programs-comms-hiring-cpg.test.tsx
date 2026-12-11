/**
 * Three gaps the 7 Dec final round noted outside any fix-list entry, on Meridian:
 *  1. U-62: a pool allocation on /programs is checked against the reallocation rule's limit as
 *     Budget governance holds it now (edited in the store), less what the month already moved
 *     between the same brands, and says that figure in euros.
 *  2. Communications > New communication: the draft is owned by the signed-in person, not the
 *     first holder of the role, and that owner shows in the list and on the draft.
 *  3. U-73: moving a hiring role on, or handing it to another hiring manager, tells the hiring
 *     manager(s), their line manager and HR through the shared notify builder, and the
 *     "Who gets told" table on Administration lists it.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { FINANCE_COLLECTIONS, getFinanceSeed, poolAllocationLimit, type ReallocationRule } from '@/data/enterprise/finance';
import {
  HIRING_MOVE_PREFIX, PEOPLE_COLLECTIONS, getPeopleSeed, hiringMoveNotices, type OpenRole,
} from '@/data/enterprise/people';
import {
  POOL_COLLECTION, getProgramsSeed, poolBalances, poolLimitNote, type PoolAllocation, type PoolEntry,
} from '@/data/enterprise/programs';
import type { AppRole, Communication, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { HELD_CURRENCY, fmtMoneyIn } from '@/lib/money';
import { noticeRoute, whoGetsTold } from '@/lib/notify';
import CommunicationDetail from '@/pages/CommunicationDetail';
import CommunicationsPage from '@/pages/CommunicationsPage';
import PeoplePage from '@/pages/PeoplePage';
import ProgramsPage from '@/pages/ProgramsPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 120_000 });

/*
 * Gap 2. The served people list happens to put the signed-in person ahead of the other holders
 * of their role, which hid the role join ("the first Brand Manager"). With `ahead` set, the
 * list keeps another holder first, as any list in roster order does, so only a join on the
 * signed-in person finds the right owner.
 */
const order = vi.hoisted(() => ({ ahead: null as string | null }));
vi.mock('@/data/useLiveDB', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/data/useLiveDB')>();
  const served = new WeakMap<object, ReturnType<typeof real.useLiveDB>>();
  return {
    ...real,
    useLiveDB: () => {
      const db = real.useLiveDB();
      const first = order.ahead;
      if (!first) return db;
      const cached = served.get(db);
      if (cached) return cached;
      const lead = db.stakeholders.filter((s) => s.id === first);
      const out = { ...db, stakeholders: [...lead, ...db.stakeholders.filter((s) => s.id !== first)] };
      served.set(db, out);
      return out;
    },
  };
});

const PACK = 'cpg';
const people = routablePeople(PACK);
const named = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const cmo = named('Chief Marketing Officer');
const ceo = named('Chief Executive');
const corpComms = named('Corporate Communications Lead');
const headOfBrand = named('Head of Brand');
const homeCareBm = named('Brand Manager, Home Care');

/** Signs in as the person: their id, and the role the mount sets. */
function mountAs(person: { id: string; role: string }, Page: Parameters<typeof mountPage>[0], path: string) {
  localStorage.setItem('marcomm-user', person.id);
  return mountPage(Page, path, person.role as AppRole);
}
const pick = (name: string, option: RegExp) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name }), { key: 'ArrowDown' });
  fireEvent.click(screen.getAllByRole('option').find((o) => option.test(o.textContent ?? '')) as HTMLElement);
};
const notices = () => storedRows<Notification>('notifications');

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  order.ahead = null;
});

it('runs on Meridian', () => {
  expect(activeDemoPackId()).toBe(PACK);
});

/* ------------------------------------------------------------------ */
/* 1. Pool allocations read the live limit                             */
/* ------------------------------------------------------------------ */

describe('Gap 1 (U-62): a pool allocation on /programs reads the live rule limit', () => {
  const seeded = getProgramsSeed(PACK).approvalLimit;
  const rules = getFinanceSeed(PACK).rules;
  const LOWERED = 500;
  const lowered: ReallocationRule[] = rules.map((r) => (r.id === 'RUL-002' ? { ...r, limit: LOWERED } : r));
  const source = poolBalances(getProgramsSeed(PACK).pool).find((b) => b.available >= 2000);

  it('the rule: the edited within-brand limit, not the seeded one; between brands, the between-brands rule', () => {
    expect(poolAllocationLimit(rules, { sourceBrandId: 'B1', targetBrandId: 'B1' }, seeded)).toBe(seeded);
    expect(poolAllocationLimit(lowered, { sourceBrandId: 'B1', targetBrandId: 'B1' }, seeded)).toBe(LOWERED);
    const between = lowered.map((r) => (r.id === 'RUL-003' ? { ...r, limit: 900 } : r));
    expect(poolAllocationLimit(between, { sourceBrandId: 'B1', targetBrandId: 'B2' }, seeded)).toBe(900);
    /* A rule turned off leaves the seeded limit standing. */
    const off = rules.map((r) => (r.id === 'RUL-002' ? { ...r, limit: LOWERED, active: false } : r));
    expect(poolAllocationLimit(off, { sourceBrandId: 'B1', targetBrandId: 'B1' }, seeded)).toBe(seeded);
  });

  it('the note states the live figure, less what already moved this month, in euros', () => {
    expect(poolLimitNote(LOWERED, 0)).toBe(`The limit is ${fmtMoneyIn(LOWERED, HELD_CURRENCY)} on Budget governance; nothing is allocated between these brands this month yet.`);
    expect(poolLimitNote(1000, 400)).toBe(
      `The limit is ${fmtMoneyIn(1000, HELD_CURRENCY)} on Budget governance; ${fmtMoneyIn(400, HELD_CURRENCY)} already allocated between these brands this month leaves ${fmtMoneyIn(600, HELD_CURRENCY)}.`,
    );
    expect(poolLimitNote(1000, 400)).toMatch(/€/);
    expect(poolLimitNote(1000, 400)).not.toMatch(/\$/);
  });

  it('with the within-brand limit lowered on Budget governance, an allocation above it waits for the CFO', () => {
    /* Released money to draw on, and an amount the seeded limit would let through. */
    expect(source).toBeDefined();
    expect(1000).toBeLessThan(seeded);
    storeRows(FINANCE_COLLECTIONS.rules, lowered);
    mountAs(cmo, ProgramsPage, '/programs?tab=reallocation');
    expect(screen.getByTestId('move-approval-rule')).toHaveTextContent(`Above ${fmtMoneyIn(LOWERED, HELD_CURRENCY)}`);
    fireEvent.click(screen.getByRole('button', { name: 'New allocation' }));
    pick('Draw on', /available/);
    const drawOn = screen.getByRole('combobox', { name: 'Draw on' }).textContent ?? '';
    pick('Allocate to', /test reserve/);
    /* The reserve of the brand the money comes from: an allocation within one brand. */
    pick('Reserve brand', new RegExp(`^${drawOn.split(',')[0]}$`));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Top up the test reserve.' } });
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByTestId('allocation-limit')).toHaveTextContent(`The limit is ${fmtMoneyIn(LOWERED, HELD_CURRENCY)} on Budget governance`);
    expect(dialog.getByTestId('allocation-gates')).toHaveTextContent('Needs CFO approval');
    fireEvent.click(dialog.getByRole('button', { name: 'Send for approval' }));
    const made = storedRows<PoolEntry>(POOL_COLLECTION).find((e) => e.id === 'MOV-006') as PoolAllocation;
    expect(made).toMatchObject({ kind: 'Allocation', amount: 1000, status: 'In approval', approvals: [{ gate: 'CFO', status: 'Pending' }] });
    expect(made.sourceBrandId).toBe(made.targetBrandId);
    /* The CFO's bell names the live limit, not the seeded one. */
    const asked = notices().find((n) => n.subjectId === 'MOV-006' && n.recipientStakeholderId === ceo.id);
    expect(asked?.message).toContain(`above ${fmtMoneyIn(LOWERED, HELD_CURRENCY)}`);
  });

  it('with the seeded limit standing, the same allocation applies at once', () => {
    mountAs(cmo, ProgramsPage, '/programs?tab=reallocation');
    fireEvent.click(screen.getByRole('button', { name: 'New allocation' }));
    pick('Draw on', /available/);
    const drawOn = screen.getByRole('combobox', { name: 'Draw on' }).textContent ?? '';
    pick('Allocate to', /test reserve/);
    pick('Reserve brand', new RegExp(`^${drawOn.split(',')[0]}$`));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Top up the test reserve.' } });
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByTestId('allocation-limit')).toHaveTextContent(`The limit is ${fmtMoneyIn(seeded, HELD_CURRENCY)} on Budget governance`);
    expect(dialog.queryByTestId('allocation-gates')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Save allocation' }));
    expect(storedRows<PoolEntry>(POOL_COLLECTION).find((e) => e.id === 'MOV-006')).toMatchObject({ status: 'Approved' });
  });
});

/* ------------------------------------------------------------------ */
/* 2. Communications: the new draft's owner                            */
/* ------------------------------------------------------------------ */

describe('Gap 2: a new communication draft is owned by the signed-in person', () => {
  const comPage = () => (
    <Routes>
      <Route path="/communications/:id" element={<CommunicationDetail />} />
    </Routes>
  );

  it('the Brand Manager, Home Care owns the draft, not the Head of Brand who also holds Brand Manager', () => {
    expect(homeCareBm.role).toBe('Brand Manager');
    expect(headOfBrand.role).toBe('Brand Manager');
    order.ahead = headOfBrand.id;
    mountAs(homeCareBm, CommunicationsPage, '/communications');
    fireEvent.click(screen.getByRole('button', { name: 'New communication' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(`Owner: ${homeCareBm.name} (signed-in identity)`)).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText('Subject'), { target: { value: 'Sparkle Dish refill launch note' } });
    pick('Audience', /./);
    fireEvent.click(dialog.getByRole('button', { name: 'Create draft' }));

    const made = storedRows<Communication>('communications').find((c) => c.subject === 'Sparkle Dish refill launch note') as Communication;
    expect(made).toBeDefined();
    expect(made.ownerStakeholderId).toBe(homeCareBm.id);
    expect(made.ownerStakeholderId).not.toBe(headOfBrand.id);

    /* The list row names the owner. */
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes(made.id)) as HTMLElement;
    expect(row).toHaveTextContent(homeCareBm.name);
    cleanup();

    /* The draft names the owner, and the owner may edit it. */
    mountAs(homeCareBm, comPage, `/communications/${made.id}`);
    expect(screen.getByText(homeCareBm.name)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit draft' })).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* 3. Hiring role moves tell the people they move                      */
/* ------------------------------------------------------------------ */

describe('Gap 3 (U-73): moving a hiring role tells the hiring manager, their line manager and HR', () => {
  const seed = getPeopleSeed(PACK);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;

  it('"Who gets told" on Administration lists the row, and the bell opens the hiring plan', () => {
    const line = whoGetsTold().find((l) => l.prefixes.includes(HIRING_MOVE_PREFIX));
    expect(line).toMatchObject({ page: 'People & capability', event: 'A hiring role moves on, or changes hiring manager' });
    const item = { id: `${HIRING_MOVE_PREFIX}ROL-001-Sourcing-${ceo.id}`, subjectEntity: 'Stakeholder', subjectId: 'ROL-001' } as Notification;
    expect(noticeRoute(item, 'Executive')).toBe('/people?tab=hiring');
  });

  it('the recruiter moves a role on: the hiring manager and HR are told, the recruiter is not', () => {
    mountAs(corpComms, PeoplePage, '/people?tab=hiring');
    const moveOn = screen.getAllByRole('button', { name: /^Move on: / }).find((b) => !b.hasAttribute('disabled')) as HTMLElement;
    expect(moveOn).toBeDefined();
    fireEvent.click(moveOn);
    const moved = storedRows<OpenRole>(PEOPLE_COLLECTIONS.roles).find((r) => seed.roles.find((s) => s.id === r.id)?.status !== r.status) as OpenRole;
    expect(moved).toBeDefined();
    const was = seed.roles.find((r) => r.id === moved.id)?.status as string;

    const told = notices().filter((n) => n.id.startsWith(HIRING_MOVE_PREFIX));
    const to = told.map((n) => n.recipientStakeholderId);
    expect(to).toContain(moved.hiringManagerId);
    expect(to).toContain(ceo.id);
    expect(to).not.toContain(corpComms.id);
    const manager = seed.lineManagers[moved.hiringManagerId];
    if (manager && manager !== corpComms.id) expect(to).toContain(manager);
    expect(told[0].message).toMatch(new RegExp(`^${corpComms.name} moved the role '${moved.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}' \\(.+\\) from ${was} to ${moved.status} on `));
  });

  it('handing a role to another hiring manager tells both, each line manager and HR; never the person who acted', () => {
    const role = seed.roles[0];
    const other = people.find((p) => p.role === 'Brand Manager' && p.id !== role.hiringManagerId) as { id: string };
    const list = hiringMoveNotices({
      before: role,
      after: { ...role, hiringManagerId: other.id },
      actorId: corpComms.id,
      actorName: corpComms.name,
      brandName: 'Sparkle Dish',
      people: seed.people,
      lineManagers: seed.lineManagers,
      nameOf,
    });
    const to = list.map((n) => n.recipientStakeholderId);
    expect(to).toContain(role.hiringManagerId);
    expect(to).toContain(other.id);
    expect(to).toContain(ceo.id);
    expect(to).not.toContain(corpComms.id);
    expect(new Set(to).size).toBe(to.length);
    expect(list.every((n) => n.id.startsWith(HIRING_MOVE_PREFIX) && n.subjectId === role.id)).toBe(true);
    expect(list[0].message).toContain(`made ${nameOf(other.id)} the hiring manager of the role '${role.title}' (Sparkle Dish) in place of ${nameOf(role.hiringManagerId)}`);
    /* Nothing moved, nobody told. */
    expect(hiringMoveNotices({
      before: role, after: role, actorId: corpComms.id, actorName: corpComms.name, brandName: 'x', people: seed.people, lineManagers: seed.lineManagers, nameOf,
    })).toEqual([]);
  });
});
