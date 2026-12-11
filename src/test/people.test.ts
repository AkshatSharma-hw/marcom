/**
 * X6 People and Capability: each FR's acceptance check on every pack, then again
 * through the mounted page where the check is a block.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { canSeePii, maskEmail } from '@/data/enterprise/customerData';
import {
  DISCIPLINES,
  FUNCTIONAL_HEAD_ROLES,
  HR_PARTNER_ROLE,
  LADDERS,
  PEOPLE_COLLECTIONS,
  RECRUITER_ROLE,
  SHARE_REFUSED,
  SKILLS,
  STAGES,
  TALENT_LEAD_ROLE,
  advanceBlocker,
  advancePatch,
  canApprovePlan,
  canEditLevels,
  canEditPlan,
  canManageHiring,
  canRaiseRole,
  canSetNeeds,
  canViewPlan,
  capabilityInScope,
  capabilityView,
  cellKey,
  draftFromPlan,
  emptyRoleDraft,
  gapReport,
  gapTotal,
  getPeopleSeed,
  hasHiringCover,
  heldLevel,
  hiringManagers,
  isOpenRole,
  laddersForBrands,
  liveGap,
  needsJustification,
  nextLevelView,
  nextRoleStatus,
  peopleBrandIds,
  peopleTiles,
  personInScope,
  planPatch,
  readPlan,
  readablePlans,
  reviewState,
  roleFromDraft,
  roleInScope,
  shareBlocker,
  skillGap,
  skillsForModel,
  startDateError,
  targetPatch,
  validatePlanDraft,
  validateRoleDraft,
  validateTargetDraft,
  type CapabilityRow,
  type CapabilityView,
  type DevelopmentPlan,
  type OpenRole,
  type PeopleActor,
  type Person,
  type PersonSkill,
  type RoleDraft,
} from '@/data/enterprise/people';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { diffFields } from '@/lib/auditTrail';
import type { DemoPackId } from '@/lib/demoPack';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import PeoplePage from '@/pages/PeoplePage';
import { useAuditTrail, useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS: DemoPackId[] = ['default', 'renewable', 'cloud', 'lifesciences'];

const viewsOf = (pack: DemoPackId): CapabilityView[] => {
  const seed = getPeopleSeed(pack);
  return seed.capability.flatMap((row) => capabilityView(row, seed.personSkills) ?? []);
};

const actor = (patch: Partial<PeopleActor>): PeopleActor => ({ role: 'CMO', personId: 'P-1', brandIds: ['B-1'], ...patch });

const row = (patch: Partial<CapabilityRow>): CapabilityRow => ({
  id: 'CAP-1', brandId: 'B-1', skillId: 'SKL-GOAL', targetLevel: 4, stageNeed: 'n', targetSetById: 'P-1', targetSetOn: TODAY, ...patch,
});

const held = (personId: string, level: number, patch: Partial<PersonSkill> = {}): PersonSkill => ({
  id: `S-${personId}`, personId, brandId: 'B-1', skillId: 'SKL-GOAL', level, ...patch,
});

const view = (patch: Partial<CapabilityRow>, skills: PersonSkill[] = [held('P-1', 2)]): CapabilityView =>
  capabilityView(row(patch), skills) as CapabilityView;

const openRole = (patch: Partial<OpenRole>): OpenRole => ({
  id: 'R-1', title: 'T', brandId: 'B-1', disciplineId: 'strategy', businessUnitId: 'U', regionId: 'G', gapId: null,
  hiringManagerId: 'M-1', status: 'Requisition', requisitionDate: '2026-08-01', startDate: null, justification: '', justifiedById: null, ...patch,
});

describe.each(PACKS)('X6 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getPeopleSeed(pack);
  const views = viewsOf(pack);
  const report = gapReport(views, seed.roles);
  const staff = db.stakeholders.filter((s) => s.role !== 'Agency User');
  const team = seed.people.filter((p) => p.appRole === null);

  it('is memoised and rebuilds identically from scratch', async () => {
    expect(getPeopleSeed(pack)).toBe(seed);
    vi.resetModules();
    const fresh = await import('@/data/enterprise/people');
    expect(fresh.getPeopleSeed(pack)).not.toBe(seed);
    expect(JSON.stringify(fresh.getPeopleSeed(pack))).toBe(JSON.stringify(seed));
  });

  it("takes people from the pack's stakeholders, leaves agency staff out, and adds a team per brand", () => {
    for (const person of staff) expect(seed.people.some((p) => p.id === person.id), person.id).toBe(true);
    expect(seed.people.some((p) => p.appRole === 'Agency User')).toBe(false);
    for (const brand of db.brands) expect(team.filter((p) => p.brandIds.includes(brand.id))).toHaveLength(3);
    expect(new Set(seed.people.map((p) => p.id)).size).toBe(seed.people.length);
  });

  it('keeps team names fictional, per pack and off every stakeholder', () => {
    const names = team.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    const everyStakeholder = PACKS.flatMap((p) => getPackDB(p).stakeholders.map((s) => s.name));
    for (const other of PACKS.filter((p) => p !== pack)) {
      const theirs = getPeopleSeed(other).people.filter((p) => p.appRole === null).map((p) => p.name);
      expect(names.filter((n) => theirs.includes(n))).toEqual([]);
    }
    expect(names.filter((n) => everyStakeholder.includes(n))).toEqual([]);
    const domain = staff[0].email.split('@')[1];
    for (const person of team) expect(person.email.endsWith(`@${domain}`), person.name).toBe(true);
  });

  it('seeds a line manager for everyone but the top, with no loop and no self', () => {
    const top = seed.people.filter((p) => !seed.lineManagers[p.id]);
    expect(top.map((p) => p.appRole)).toEqual([HR_PARTNER_ROLE]);
    for (const person of seed.people) {
      const seen = new Set<string>();
      for (let id: string | undefined = person.id; id; id = seed.lineManagers[id]) {
        expect(seen.has(id), `loop at ${id}`).toBe(false);
        seen.add(id);
      }
      const manager = seed.lineManagers[person.id];
      if (manager) expect(seed.people.some((p) => p.id === manager), person.id).toBe(true);
    }
  });

  it('SC scenario: maps skills per brand by business model', () => {
    for (const brand of db.brands) {
      const model = businessModelOf(brand.id, edb);
      const onBrand = seed.capability.filter((r) => r.brandId === brand.id).map((r) => r.skillId);
      expect(onBrand.sort()).toEqual(skillsForModel(model).map((s) => s.id).sort());
      expect(onBrand.includes('SKL-ACC'), brand.id).toBe(model !== 'B2C');
      expect(onBrand.includes('SKL-SOL'), brand.id).toBe(model !== 'B2C');
      expect(onBrand.includes('SKL-CON'), brand.id).toBe(model !== 'B2B');
      expect(onBrand.includes('SKL-RET'), brand.id).toBe(model !== 'B2B');
    }
  });

  it('FR-X6.01: seeds exactly one skill with no target, and it holds real people', () => {
    const open = views.filter((v) => v.targetLevel === null);
    expect(open).toHaveLength(1);
    expect(open[0].holders).toBeGreaterThan(0);
    expect(open[0].counted).toBe(false);
    expect(open[0].gap).toBe(0);
    expect(report.notCounted).toBe(1);
    /* With a target it would count, so leaving it out is a real rule. */
    const withTarget = capabilityView({ ...open[0], targetLevel: 5 }, seed.personSkills) as CapabilityView;
    expect(withTarget.gap).toBeGreaterThan(0);
    expect(gapReport(views.map((v) => (v.id === withTarget.id ? withTarget : v)), seed.roles).total).toBe(report.total + withTarget.gap);
  });

  it('FR-X6.02: the gap total equals the sum of the discipline gaps, the stages and the cells', () => {
    expect(report.total).toBeGreaterThan(0);
    expect(report.total).toBe(gapTotal(report.byDiscipline));
    expect(report.total).toBe(report.byDiscipline.reduce((sum, d) => sum + d.gap, 0));
    expect(report.total).toBe(report.byStage.reduce((sum, s) => sum + s.gap, 0));
    expect(report.total).toBe(Object.values(report.cells).reduce((sum, n) => sum + n, 0));
    expect(report.total).toBe(views.reduce((sum, v) => sum + skillGap(v.targetLevel, v.currentLevel), 0));
    expect(peopleTiles({ report, roles: seed.roles, allViews: views })[0].valueText).toBe(String(report.total));
  });

  it('FR-X6.03: seeds linked roles along the pipeline, one justified without a gap and one that is not', () => {
    const linked = seed.roles.filter((r) => liveGap(r, views));
    expect(linked.map((r) => r.status)).toEqual(['Requisition', 'Sourcing', 'Interviewing', 'Offer', 'Start date set']);
    expect(linked.find((r) => r.status === 'Start date set')?.startDate).toBeTruthy();
    const unlinked = seed.roles.filter((r) => !r.gapId);
    expect(unlinked).toHaveLength(2);
    expect(unlinked.filter((r) => needsJustification(r, views))).toHaveLength(1);
    expect(unlinked.filter((r) => !needsJustification(r, views))[0].justifiedById).toBe(unlinked[0].hiringManagerId);
    for (const role of seed.roles) {
      expect(isOpenRole(role), role.id).toBe(true);
      expect(hiringManagers(seed.people, role.brandId).map((p) => p.id), role.id).toContain(role.hiringManagerId);
      expect(hasHiringCover(seed.people, role.brandId), role.id).toBe(true);
      expect(role.title, role.id).toContain(db.brands.find((b) => b.id === role.brandId)?.name);
    }
    expect(report.linkedRoles + report.unlinkedRoles).toBe(seed.roles.length);
    expect(report.byDiscipline.reduce((sum, d) => sum + d.openRoles, 0)).toBe(report.linkedRoles);
  });

  it('FR-X6.04: gives everyone a complete plan, in the pack language', () => {
    expect(seed.plans.map((p) => p.personId).sort()).toEqual(seed.people.map((p) => p.id).sort());
    for (const plan of seed.plans) {
      expect(Object.values(validatePlanDraft(draftFromPlan(plan), '2020-01-01')).filter(Boolean), plan.id).toEqual([]);
      for (const id of plan.content.skillsToBuild) expect(SKILLS.some((s) => s.id === id), id).toBe(true);
    }
    expect(seed.plans.some((p) => reviewState(p.content.reviewDate) === 'Overdue')).toBe(true);
    expect(new Set(seed.plans.map((p) => p.status)).size).toBe(3);
    const named = seed.plans.filter((p) => db.campaigns.some((c) => p.content.goals[0].includes(c.name)));
    expect(named.length).toBeGreaterThan(seed.plans.length / 2);
  });

  it('FR-X6.04: the access rule holds for every plan and every person', () => {
    const hr = seed.people.find((p) => p.appRole === HR_PARTNER_ROLE) as Person;
    for (const plan of seed.plans) {
      const manager = seed.lineManagers[plan.personId];
      for (const person of seed.people) {
        const role = person.appRole ?? 'Content Manager';
        const expected = role === HR_PARTNER_ROLE || person.id === manager;
        expect(canViewPlan({ role, personId: person.id }, plan, seed.lineManagers), `${person.id} on ${plan.id}`).toBe(expected);
      }
      expect(shareBlocker(plan, hr, seed.lineManagers)).toBeNull();
    }
  });

  it('FR-X6.05: every person reaches their next level from their own record, or is told it is the top', () => {
    for (const person of seed.people) {
      const next = nextLevelView(person, seed.personSkills);
      expect(next.current?.level, person.id).toBe(person.level);
      if (person.level === 5) {
        expect(next.next).toBeNull();
        expect(next.requirements).toEqual([]);
      } else {
        expect(next.next?.level).toBe(person.level + 1);
        expect(next.requirements.length).toBeGreaterThan(0);
      }
    }
    expect(seed.people.some((p) => nextLevelView(p, seed.personSkills).next === null)).toBe(true);
  });

  it('gives every person a skill record they can be measured on', () => {
    for (const person of seed.people) {
      expect(seed.personSkills.some((s) => s.personId === person.id), person.id).toBe(true);
    }
    for (const skill of seed.personSkills) {
      expect(seed.capability.some((r) => r.brandId === skill.brandId && r.skillId === skill.skillId), skill.id).toBe(true);
    }
  });

  it('adds a line for each discipline in use, and hides what no brand needs', () => {
    expect(report.byDiscipline.length).toBeGreaterThanOrEqual(5);
    const brandIds = db.brands.map((b) => b.id);
    const ladders = laddersForBrands(brandIds, (id) => businessModelOf(id, edb));
    expect(ladders.map((l) => l.disciplineId).sort()).toEqual(report.byDiscipline.map((d) => d.id).sort());
  });
});

describe('X6 rules', () => {
  describe('FR-X6.01 capability map', () => {
    it('a skill with no target has no gap, however low the level', () => {
      expect(skillGap(null, 0)).toBe(0);
      expect(skillGap(null, 5)).toBe(0);
    });

    it('a surplus is no gap and never negative', () => {
      expect(skillGap(3, 5)).toBe(0);
      expect(skillGap(4, 1)).toBe(3);
    });

    it('reads the level from holders on that brand, rounded down', () => {
      const skills = [held('A', 2), held('B', 3), held('C', 5, { brandId: 'B-2' }), held('D', 0)];
      const result = view({ targetLevel: 4 }, skills);
      expect(result).toMatchObject({ currentLevel: 2, holders: 2, gap: 2, counted: true });
      expect(result.peopleBelow.sort()).toEqual(['A', 'B']);
    });

    it('a skill nobody holds is a full gap', () => {
      expect(view({ targetLevel: 3 }, [])).toMatchObject({ currentLevel: 0, holders: 0, gap: 3 });
    });

    it('a skill with no target lists nobody as below it', () => {
      expect(view({ targetLevel: null })).toMatchObject({ gap: 0, counted: false, peopleBelow: [] });
    });

    it('keeps a brand with no holder in the region off the map, and reads levels from that region', () => {
      const rows = [row({ id: 'A', brandId: 'B-1' }), row({ id: 'B', brandId: 'B-2' })];
      const skills = [held('E', 4), held('W', 2), held('X', 2, { brandId: 'B-2' })];
      const people = [{ id: 'E', regionId: 'EMEA' }, { id: 'W', regionId: 'AMER' }, { id: 'X', regionId: 'AMER' }];
      const all = capabilityInScope({ rows, skills, people, brandIds: ['B-1', 'B-2'] });
      expect(all.map((v) => v.currentLevel)).toEqual([3, 2]);
      const emea = capabilityInScope({ rows, skills, people, brandIds: ['B-1', 'B-2'], regionId: 'EMEA' });
      expect(emea.map((v) => [v.id, v.currentLevel])).toEqual([['A', 4]]);
    });

    it('asks what the stage needs when a level is set, and clears it all with no target', () => {
      expect(validateTargetDraft({ targetLevel: '4', stageNeed: ' ' }).stageNeed).toBeDefined();
      expect(validateTargetDraft({ targetLevel: '9', stageNeed: 'x' }).targetLevel).toBeDefined();
      expect(Object.values(validateTargetDraft({ targetLevel: '', stageNeed: '' })).filter(Boolean)).toEqual([]);
      expect(targetPatch({ targetLevel: '4', stageNeed: ' need ' }, 'P-1')).toEqual({ targetLevel: 4, stageNeed: 'need', targetSetById: 'P-1', targetSetOn: TODAY });
      expect(targetPatch({ targetLevel: '', stageNeed: 'old' }, 'P-1')).toEqual({ targetLevel: null, stageNeed: '', targetSetById: null, targetSetOn: null });
    });

    it('SC-16: rights stop at the brands the person holds', () => {
      const [head] = FUNCTIONAL_HEAD_ROLES;
      expect(canSetNeeds(actor({ role: 'Brand Manager' }), 'B-1')).toBe(true);
      expect(canSetNeeds(actor({ role: 'Brand Manager' }), 'B-2')).toBe(false);
      expect(canSetNeeds(actor({ role: head }), 'B-1')).toBe(true);
      expect(canSetNeeds(actor({ role: TALENT_LEAD_ROLE }), 'B-1')).toBe(false);
      expect(canEditLevels(actor({ role: TALENT_LEAD_ROLE }), 'B-1')).toBe(true);
      expect(canEditLevels(actor({ role: TALENT_LEAD_ROLE }), 'B-2')).toBe(false);
      expect(canEditLevels(actor({ role: 'CMO' }), 'B-1')).toBe(false);
      expect(canManageHiring(actor({ role: RECRUITER_ROLE }), 'B-1')).toBe(true);
      expect(canManageHiring(actor({ role: TALENT_LEAD_ROLE }), 'B-1')).toBe(true);
      expect(canManageHiring(actor({ role: RECRUITER_ROLE }), 'B-2')).toBe(false);
      expect(canManageHiring(actor({ role: 'CMO' }), 'B-1')).toBe(false);
      expect(canRaiseRole(actor({ role: 'CMO' }), 'B-1')).toBe(true);
      expect(canRaiseRole(actor({ role: HR_PARTNER_ROLE }), 'B-1')).toBe(false);
    });
  });

  describe('FR-X6.02 gap report', () => {
    const strategy = (id: string, patch: Partial<CapabilityRow>, skills?: PersonSkill[]) => view({ id, skillId: 'SKL-GOAL', ...patch }, skills);

    it('leaves out a skill with no target, and a surplus offsets nothing', () => {
      const low = strategy('A', { targetLevel: 4 });
      const none = strategy('B', { targetLevel: null });
      const surplus = view({ id: 'C', skillId: 'SKL-MKT', targetLevel: 1 }, [held('P-1', 5, { skillId: 'SKL-MKT' })]);
      const report = gapReport([low, none, surplus], []);
      expect(report.total).toBe(2);
      expect(report.notCounted).toBe(1);
      expect(report.byDiscipline).toEqual([{ id: 'strategy', name: 'Strategy and planning', gap: 2, people: 1, openRoles: 0 }]);
    });

    it('adds disciplines to the total and counts a person once across them', () => {
      const a = view({ id: 'A', skillId: 'SKL-GOAL', targetLevel: 5 }, [held('P-1', 2)]);
      const b = view({ id: 'B', skillId: 'SKL-POS', targetLevel: 4 }, [held('P-1', 3, { skillId: 'SKL-POS' })]);
      const report = gapReport([a, b], []);
      expect(report.byDiscipline.map((d) => d.gap)).toEqual([3, 1]);
      expect(report.total).toBe(4);
      expect(gapTotal(report.byDiscipline)).toBe(4);
      expect(report.byDiscipline.map((d) => d.people)).toEqual([1, 1]);
      expect(report.people).toBe(1);
      expect(report.cells[cellKey('strategy', STAGES[0])]).toBe(3);
    });

    it('counts a role on its gap, and a role with a closed gap as unlinked', () => {
      const open = strategy('A', { targetLevel: 4 });
      const closed = view({ id: 'B', skillId: 'SKL-MKT', targetLevel: 1 }, [held('P-1', 5, { skillId: 'SKL-MKT' })]);
      const report = gapReport([open, closed], [openRole({ id: 'R1', gapId: 'A' }), openRole({ id: 'R2', gapId: 'B' }), openRole({ id: 'R3' })]);
      expect(report.byDiscipline[0].openRoles).toBe(1);
      expect(report.linkedRoles).toBe(1);
      expect(report.unlinkedRoles).toBe(2);
    });

    it('stops counting a role on the day its starter arrives', () => {
      const started = openRole({ gapId: 'A', status: 'Start date set', startDate: TODAY });
      const coming = openRole({ gapId: 'A', status: 'Start date set', startDate: '2026-12-01' });
      expect(isOpenRole(started)).toBe(false);
      expect(isOpenRole(coming)).toBe(true);
      expect(gapReport([strategy('A', { targetLevel: 4 })], [started, coming]).linkedRoles).toBe(1);
    });

    it('a region filter cannot turn a linked role into an unlinked one', () => {
      const gap = strategy('A', { targetLevel: 4 });
      const report = gapReport([], [openRole({ gapId: 'A' })], { allViews: [gap] });
      expect(report.unlinkedRoles).toBe(0);
    });
  });

  describe('FR-X6.03 hiring plan', () => {
    const gap = view({ id: 'A', targetLevel: 4 });
    const closed = view({ id: 'B', targetLevel: 2 });
    const hr = actor({ role: HR_PARTNER_ROLE });
    const recruiter = actor({ role: RECRUITER_ROLE });
    const ctx = { views: [gap, closed], managerName: 'Mo' };

    it('a role with no linked gap needs the justification, and only the manager\'s counts', () => {
      expect(needsJustification(openRole({}), ctx.views)).toBe(true);
      expect(needsJustification(openRole({ justification: 'Why', justifiedById: 'M-1' }), ctx.views)).toBe(false);
      expect(needsJustification(openRole({ justification: '  ', justifiedById: 'M-1' }), ctx.views)).toBe(true);
      expect(needsJustification(openRole({ justification: 'Why', justifiedById: 'REC-1' }), ctx.views)).toBe(true);
      expect(needsJustification(openRole({ justification: 'Why', justifiedById: null }), ctx.views)).toBe(true);
      expect(needsJustification(openRole({ gapId: 'A' }), ctx.views)).toBe(false);
    });

    it('a link to a closed gap or a missing row is no link', () => {
      expect(needsJustification(openRole({ gapId: 'B' }), ctx.views)).toBe(true);
      expect(needsJustification(openRole({ gapId: 'GONE' }), ctx.views)).toBe(true);
    });

    it('blocks every move for an unjustified role, even for HR', () => {
      for (const who of [hr, recruiter]) {
        expect(advanceBlocker(openRole({}), { ...ctx, actor: who })).toContain('Mo needs to justify');
        expect(advanceBlocker(openRole({ status: 'Sourcing' }), { ...ctx, actor: who })).toContain('Mo needs to justify');
      }
    });

    it('only the HR partner approves a requisition, and only hiring roles move it after', () => {
      const requisition = openRole({ gapId: 'A' });
      expect(advanceBlocker(requisition, { ...ctx, actor: recruiter })).toContain('HR business partner');
      expect(advanceBlocker(requisition, { ...ctx, actor: hr })).toBeNull();
      const approved = openRole({ gapId: 'A', status: 'Approved' });
      expect(advanceBlocker(approved, { ...ctx, actor: hr })).toContain('recruiter');
      expect(advanceBlocker(approved, { ...ctx, actor: recruiter })).toBeNull();
      expect(advanceBlocker(approved, { ...ctx, actor: actor({ role: RECRUITER_ROLE, brandIds: ['B-2'] }) })).toContain('recruiter');
    });

    it('walks from requisition to start date, and the last step needs a real date', () => {
      expect(nextRoleStatus('Requisition')).toBe('Approved');
      expect(nextRoleStatus('Offer')).toBe('Start date set');
      expect(nextRoleStatus('Start date set')).toBeNull();
      const offer = openRole({ gapId: 'A', status: 'Offer' });
      expect(advancePatch(offer, '2026-09-01')).toEqual({ status: 'Start date set', startDate: '2026-09-01' });
      expect(advancePatch(openRole({ status: 'Sourcing' }))).toEqual({ status: 'Interviewing' });
      expect(advanceBlocker(openRole({ gapId: 'A', status: 'Start date set' }), { ...ctx, actor: recruiter })).toContain('already');
    });

    it('refuses a missing start date and one before the requisition', () => {
      const role = openRole({ requisitionDate: '2026-08-01' });
      expect(startDateError(role, '')).toBeDefined();
      expect(startDateError(role, '2026-07-31')).toBeDefined();
      expect(startDateError(role, '2026-08-01')).toBeUndefined();
    });

    describe('the form', () => {
      const manager = { id: 'M-1', name: 'Mo' } as Person;
      const base = (patch: Partial<RoleDraft>): RoleDraft => ({ ...emptyRoleDraft('B-1', 'M-1'), title: 'T', disciplineId: 'strategy', ...patch });
      const context = (actorId: string, previous?: OpenRole) => ({ views: ctx.views, people: [manager], actorId, previous });

      it('refuses a role with no gap and no words', () => {
        expect(validateRoleDraft(base({}), context('M-1')).justification).toContain("hiring manager's justification");
      });

      it('refuses the same words from anyone but the hiring manager', () => {
        expect(validateRoleDraft(base({ justification: 'Because' }), context('REC-1')).justification).toContain('Only Mo');
      });

      it('takes the hiring manager\'s words and records who wrote them', () => {
        const draft = base({ justification: ' Because ' });
        expect(validateRoleDraft(draft, context('M-1')).justification).toBeUndefined();
        expect(roleFromDraft(draft, context('M-1'))).toMatchObject({ justification: 'Because', justifiedById: 'M-1', gapId: null, status: 'Requisition', requisitionDate: TODAY });
      });

      it('needs no words with a live gap, and takes the discipline from it', () => {
        const draft = base({ gapId: 'A', disciplineId: '' });
        expect(Object.values(validateRoleDraft(draft, context('REC-1'))).filter(Boolean)).toEqual([]);
        expect(roleFromDraft(draft, context('REC-1'))).toMatchObject({ gapId: 'A', disciplineId: 'strategy', justifiedById: null });
      });

      it('refuses a gap that has closed', () => {
        expect(validateRoleDraft(base({ gapId: 'B' }), context('M-1')).gapId).toBeDefined();
      });

      it('keeps the manager\'s earlier words when someone else edits, and voids them with a new manager', () => {
        const previous = openRole({ justification: 'Because', justifiedById: 'M-1' });
        const same = base({ justification: 'Because' });
        expect(validateRoleDraft(same, context('REC-1', previous)).justification).toBeUndefined();
        expect(roleFromDraft(same, context('REC-1', previous)).justifiedById).toBe('M-1');
        const other = { id: 'M-2', name: 'Lee' } as Person;
        const moved = { ...context('REC-1', previous), people: [manager, other] };
        expect(validateRoleDraft(base({ justification: 'Because', hiringManagerId: 'M-2' }), moved).justification).toContain('Only Lee');
      });

      it('requires the basics', () => {
        const errors = validateRoleDraft({ title: ' ', brandId: '', disciplineId: '', gapId: '', hiringManagerId: '', justification: '' }, context('M-1'));
        expect(Object.keys(errors).filter((k) => errors[k]).sort()).toEqual(['brandId', 'disciplineId', 'hiringManagerId', 'justification', 'title']);
      });
    });
  });

  describe('FR-X6.04 development plan', () => {
    const managers = { SUBJECT: 'BOSS' };
    const plan: DevelopmentPlan = {
      id: 'DVP-1', personId: 'SUBJECT', status: 'Approved', approvedById: 'HR', approvedOn: TODAY, sharedWithIds: [],
      content: { goals: ['A private goal'], skillsToBuild: ['SKL-GOAL'], reviewDate: '2026-12-01' },
    };

    it('opens to HR and the line manager and nobody else', () => {
      expect(canViewPlan({ role: HR_PARTNER_ROLE, personId: 'HR' }, plan, managers)).toBe(true);
      expect(canViewPlan({ role: 'Brand Manager', personId: 'BOSS' }, plan, managers)).toBe(true);
      expect(canViewPlan({ role: 'Brand Manager', personId: 'PEER' }, plan, managers)).toBe(false);
      expect(canViewPlan({ role: 'CMO', personId: 'CMO' }, plan, managers)).toBe(false);
      expect(canViewPlan({ role: TALENT_LEAD_ROLE, personId: 'TL' }, plan, managers)).toBe(false);
      expect(canViewPlan({ role: 'Platform Admin', personId: 'ADMIN' }, plan, managers)).toBe(false);
      expect(canViewPlan({ role: 'Brand Manager', personId: null }, plan, managers)).toBe(false);
    });

    it('a share record grants nothing, even one forged into the store', () => {
      const forged = { ...plan, sharedWithIds: ['PEER'] };
      expect(canViewPlan({ role: 'Content Manager', personId: 'PEER' }, forged, managers)).toBe(false);
      expect(readPlan(forged, { role: 'Content Manager', personId: 'PEER' }, managers)).toBeNull();
    });

    it('hands back nothing at all to someone outside, not a shell of the plan', () => {
      expect(readPlan(plan, { role: 'CMO', personId: 'CMO' }, managers)).toBeNull();
      expect(readPlan(plan, { role: HR_PARTNER_ROLE, personId: 'HR' }, managers)).toBe(plan);
      expect(readPlan(undefined, { role: HR_PARTNER_ROLE, personId: 'HR' }, managers)).toBeNull();
      expect(readablePlans([plan], { role: 'CMO', personId: 'CMO' }, managers)).toEqual([]);
    });

    it('refuses to share outside HR and the line manager', () => {
      expect(shareBlocker(plan, { id: 'HR', appRole: HR_PARTNER_ROLE }, managers)).toBeNull();
      expect(shareBlocker(plan, { id: 'BOSS', appRole: 'Brand Manager' }, managers)).toBeNull();
      expect(shareBlocker(plan, { id: 'PEER', appRole: 'Brand Manager' }, managers)).toBe(SHARE_REFUSED);
      expect(shareBlocker(plan, { id: 'CMO', appRole: 'CMO' }, managers)).toBe(SHARE_REFUSED);
      expect(shareBlocker(plan, { id: 'T', appRole: null }, managers)).toBe(SHARE_REFUSED);
      expect(shareBlocker(plan, undefined, managers)).toBe('Choose who to share it with.');
    });

    it('the line manager edits and HR approves', () => {
      expect(canEditPlan({ role: 'Brand Manager', personId: 'BOSS' }, plan, managers)).toBe(true);
      expect(canEditPlan({ role: HR_PARTNER_ROLE, personId: 'HR' }, plan, managers)).toBe(false);
      expect(canApprovePlan({ role: HR_PARTNER_ROLE, personId: 'HR' }, { status: 'In approval' })).toBe(true);
      expect(canApprovePlan({ role: HR_PARTNER_ROLE, personId: 'HR' }, { status: 'Draft' })).toBe(false);
      expect(canApprovePlan({ role: 'Brand Manager', personId: 'BOSS' }, { status: 'In approval' })).toBe(false);
    });

    it('an edit returns the plan to draft', () => {
      const patch = planPatch({ goals: ' One \n\n Two ', skillsToBuild: ['SKL-MKT'], reviewDate: '2026-12-02' });
      expect(patch).toMatchObject({ status: 'Draft', approvedById: null, approvedOn: null });
      expect(patch.content).toEqual({ goals: ['One', 'Two'], skillsToBuild: ['SKL-MKT'], reviewDate: '2026-12-02' });
    });

    it('needs goals, skills and a review date that is not past', () => {
      const errors = validatePlanDraft({ goals: ' \n ', skillsToBuild: [], reviewDate: '' });
      expect(Object.keys(errors).filter((k) => errors[k]).sort()).toEqual(['goals', 'reviewDate', 'skillsToBuild']);
      expect(validatePlanDraft({ goals: 'x', skillsToBuild: ['S'], reviewDate: '2026-08-12' }).reviewDate).toBeDefined();
      expect(validatePlanDraft({ goals: 'x', skillsToBuild: ['S'], reviewDate: TODAY }).reviewDate).toBeUndefined();
    });

    it('marks a review as overdue, due soon or scheduled', () => {
      expect(reviewState('2026-08-12')).toBe('Overdue');
      expect(reviewState(TODAY)).toBe('Due soon');
      expect(reviewState('2026-09-12')).toBe('Due soon');
      expect(reviewState('2026-09-13')).toBe('Scheduled');
    });

    it('keeps the words out of the audit trail, which only ever sees the nested object', () => {
      const edited = { ...plan, ...planPatch({ goals: 'A second private goal', skillsToBuild: ['SKL-MKT'], reviewDate: '2026-12-02' }) };
      const detail = diffFields(plan as never, edited as never);
      expect(detail).toContain('content');
      expect(detail).not.toContain('private goal');
      expect(detail).not.toContain('2026-12-02');
    });
  });

  describe('FR-X6.05 career paths', () => {
    const skills = [held('P-1', 3, { skillId: 'SKL-GOAL' }), held('P-1', 4, { skillId: 'SKL-GOAL', brandId: 'B-2' }), held('P-1', 2, { skillId: 'SKL-MKT' })];

    it('gives every discipline five rungs, each asking for more than the last', () => {
      expect(LADDERS.map((l) => l.disciplineId)).toEqual(DISCIPLINES.map((d) => d.id));
      for (const ladder of LADDERS) {
        expect(ladder.levels.map((l) => l.level)).toEqual([1, 2, 3, 4, 5]);
        ladder.levels.slice(1).forEach((level, index) => {
          expect(level.requires[0].level).toBeGreaterThan(ladder.levels[index].requires[0].level);
        });
      }
    });

    it('reads the best level across brands', () => {
      expect(heldLevel('P-1', 'SKL-GOAL', skills)).toBe(4);
      expect(heldLevel('P-1', 'SKL-POS', skills)).toBe(0);
    });

    it('shows the next rung against what the person holds', () => {
      const next = nextLevelView({ id: 'P-1', disciplineId: 'strategy', level: 2 }, skills);
      expect(next.current?.level).toBe(2);
      expect(next.next?.level).toBe(3);
      expect(next.requirements.map((r) => [r.skillId, r.required, r.held, r.met])).toEqual([
        ['SKL-GOAL', 3, 4, true],
        ['SKL-MKT', 2, 2, true],
      ]);
      expect(next.ready).toBe(true);
      const further = nextLevelView({ id: 'P-1', disciplineId: 'strategy', level: 3 }, skills);
      expect(further.ready).toBe(false);
      expect(further.requirements.find((r) => r.skillId === 'SKL-MKT')).toMatchObject({ required: 3, held: 2, met: false });
    });

    it('the top of a ladder has no next level and is not ready for one', () => {
      expect(nextLevelView({ id: 'P-1', disciplineId: 'strategy', level: 5 }, skills)).toMatchObject({ next: null, requirements: [], ready: false });
    });

    it('hides a ladder no brand in view uses', () => {
      const names = (model: 'B2B' | 'B2C' | 'mixed') => laddersForBrands(['X'], () => model).map((l) => l.disciplineId);
      expect(names('B2B')).toContain('accounts');
      expect(names('B2B')).not.toContain('consumer');
      expect(names('B2C')).toContain('consumer');
      expect(names('B2C')).not.toContain('accounts');
      expect(names('mixed')).toEqual(expect.arrayContaining(['accounts', 'consumer']));
    });
  });

  describe('scope', () => {
    const db = getPackDB('default');
    const person = { brandIds: ['BRD-001'], businessUnitId: 'BU-1', regionId: 'REG-1' };

    it('SC-04: only ever offers brands the person holds', () => {
      const ids = db.brands.map((b) => b.id);
      expect(peopleBrandIds([ids[0]], {}, db)).toEqual([ids[0]]);
      expect(peopleBrandIds([ids[0]], { brandId: ids[1] }, db)).toEqual([]);
      expect(peopleBrandIds(ids, { brandId: ids[1] }, db)).toEqual([ids[1]]);
    });

    it('filters on what a record carries', () => {
      expect(personInScope(person, ['BRD-001'], {})).toBe(true);
      expect(personInScope(person, ['BRD-002'], {})).toBe(false);
      expect(personInScope(person, ['BRD-001'], { businessUnitId: 'BU-2' })).toBe(false);
      expect(personInScope(person, ['BRD-001'], { regionId: 'REG-2' })).toBe(false);
      const role = { brandId: 'BRD-001', businessUnitId: 'BU-1', regionId: 'REG-1' };
      expect(roleInScope(role, ['BRD-001'], {})).toBe(true);
      expect(roleInScope(role, ['BRD-002'], {})).toBe(false);
      expect(roleInScope(role, ['BRD-001'], { regionId: 'REG-2' })).toBe(false);
    });
  });

  it('PII: the spec role map leaves email masked for HR and open to the talent lead', () => {
    expect(canSeePii(HR_PARTNER_ROLE)).toBe(false);
    expect(canSeePii(TALENT_LEAD_ROLE)).toBe(true);
  });
});

describe('X6 mounted page', () => {
  const seed = getPeopleSeed('default');
  const db = getPackDB('default');
  const views = viewsOf('default');
  const report = gapReport(views, seed.roles);
  const personOf = (role: AppRole) => seed.people.find((p) => p.appRole === role) as Person;
  const nameOf = (id: string) => seed.people.find((p) => p.id === id)?.name as string;

  const live = {} as {
    capability: CapabilityRow[];
    roles: OpenRole[];
    plans: DevelopmentPlan[];
    audit: unknown[];
  };

  function Probe() {
    live.capability = useCollection<CapabilityRow>(PEOPLE_COLLECTIONS.capability, seed.capability).records;
    live.roles = useCollection<OpenRole>(PEOPLE_COLLECTIONS.roles, seed.roles).records;
    live.plans = useCollection<DevelopmentPlan>(PEOPLE_COLLECTIONS.plans, seed.plans).records;
    live.audit = useAuditTrail();
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(
          RoleProvider,
          null,
          h(
            ScopeProvider,
            null,
            h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(PeoplePage) }), h(Probe))),
          ),
        ),
      ) as never,
    );
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const pageText = () => document.body.textContent ?? '';
  const rowFor = (list: string, id: string) =>
    document.querySelector(`[data-testid="${list}-row"][data-row-id="${id}"]`) as HTMLElement;
  const rowsOf = (list: string) => [...document.querySelectorAll(`[data-testid="${list}-row"]`)] as HTMLElement[];
  const tileValue = (name: string) => {
    const tile = screen.getAllByTestId('governed-tile').find((t) => t.textContent?.includes(name)) as HTMLElement;
    return tile.querySelector('.text-2xl')?.textContent;
  };

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
  });
  afterEach(cleanup);

  const noTarget = views.find((v) => v.targetLevel === null) as CapabilityView;
  const noTargetLabel = `${noTarget.skill.name}, ${db.brands.find((b) => b.id === noTarget.brandId)?.name}`;

  it('shows the active scope in the header and the role mapping on screen', () => {
    const brand = db.brands[1];
    mount('/people', 'CMO', { brandId: brand.id });
    expect(pageText()).toContain(`Scope: ${brand.name}`);
    expect(pageText()).toContain('the HR business partner is the Executive');
  });

  describe('FR-X6.01', () => {
    it('shows a skill with no target as not counted, and setting one adds it to the total', () => {
      mount('/people?tab=capability');
      const line = rowFor('people-capability', noTarget.id);
      expect(line).toHaveTextContent('No target');
      expect(line).toHaveTextContent('Not counted');
      expect(tileValue('Capability gap')).toBe(String(report.total));
      expect(tileValue('Skills with no target')).toBe('1');

      click(`Set target: ${noTargetLabel}`);
      pick('Target level', /^5 Expert$/);
      click('Save target');
      expect(screen.getByRole('alert')).toHaveTextContent('Say what the stage needs');
      expect(live.capability.find((r) => r.id === noTarget.id)?.targetLevel).toBeNull();

      type('What the stage needs', 'Weekly test readouts');
      click('Save target');
      const saved = live.capability.find((r) => r.id === noTarget.id);
      expect(saved).toMatchObject({ targetLevel: 5, stageNeed: 'Weekly test readouts', targetSetById: personOf('CMO').id });
      expect(tileValue('Capability gap')).toBe(String(report.total + 5 - noTarget.currentLevel));
      expect(tileValue('Skills with no target')).toBe('0');
    });

    it('SC-16: a brand manager sets needs on their own brand and no other', () => {
      const manager = personOf('Brand Manager');
      mount('/people?tab=capability', 'Brand Manager');
      const own = views.find((v) => v.brandId === manager.brandIds[0]) as CapabilityView;
      expect(within(rowFor('people-capability', own.id)).getByRole('button', { name: /^Set target/ })).toBeInTheDocument();
      for (const line of rowsOf('people-capability')) {
        expect(manager.brandIds).toContain(views.find((v) => v.id === line.dataset.rowId)?.brandId);
      }
    });

    it('gives the recruiter neither needs nor levels', () => {
      mount('/people?tab=capability', RECRUITER_ROLE);
      expect(screen.queryByRole('button', { name: /^Set target/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Edit levels/ })).toBeNull();
    });

    it('the talent lead edits levels, and the map and report follow', () => {
      const lead = personOf(TALENT_LEAD_ROLE);
      const target = views.find((v) => lead.brandIds.includes(v.brandId) && v.gap > 0 && v.holders === 1) as CapabilityView;
      const holderId = seed.personSkills.find((s) => s.brandId === target.brandId && s.skillId === target.skillId)?.personId as string;
      const brand = db.brands.find((b) => b.id === target.brandId)?.name;
      mount('/people?tab=capability', TALENT_LEAD_ROLE);
      const before = Number(tileValue('Capability gap'));
      click(`Edit levels: ${target.skill.name}, ${brand}`);
      pick(nameOf(holderId), /^5 Expert$/);
      click('Save levels');
      expect(Number(tileValue('Capability gap'))).toBe(before - target.gap);
      expect(rowFor('people-capability', target.id)).toHaveTextContent('5 Expert');
    });
  });

  describe('FR-X6.02', () => {
    const shownGaps = () => rowsOf('people-gaps-discipline').map((line) => Number(line.querySelectorAll('td')[1].textContent));

    it('the total on screen is the sum of the discipline lines on screen', () => {
      mount('/people?tab=gaps');
      const lines = shownGaps();
      expect(lines.length).toBeGreaterThan(1);
      expect(Number(screen.getByTestId('gap-total').textContent)).toBe(lines.reduce((sum, n) => sum + n, 0));
      expect(screen.getByTestId('gap-total').textContent).toBe(tileValue('Capability gap'));
      expect(pageText()).toContain('1 skill has no target level and does not count.');
    });

    it('still holds inside a brand scope', () => {
      const brand = db.brands[2];
      mount('/people?tab=gaps', 'CMO', { brandId: brand.id });
      const expected = views.filter((v) => v.brandId === brand.id).reduce((sum, v) => sum + v.gap, 0);
      expect(Number(screen.getByTestId('gap-total').textContent)).toBe(expected);
      expect(shownGaps().reduce((sum, n) => sum + n, 0)).toBe(expected);
    });

    it('shows the matrix and the stage lines from the same report', () => {
      mount('/people?tab=gaps');
      expect(rowsOf('people-gaps-stage')).toHaveLength(report.byStage.length);
      expect(rowsOf('people-gaps-matrix')).toHaveLength(report.byDiscipline.length);
      const exportButtons = screen.getAllByRole('button', { name: 'Export CSV' });
      fireEvent.click(exportButtons[2]);
      const exported = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
      const sum = exported.flatMap((line) => Object.entries(line).filter(([k]) => k !== 'Discipline').map(([, v]) => Number(v)));
      expect(sum.reduce((a, b) => a + b, 0)).toBe(report.total);
    });
  });

  describe('FR-X6.03', () => {
    const unjustified = seed.roles.find((r) => needsJustification(r, views)) as OpenRole;
    const managerRole = seed.people.find((p) => p.id === unjustified.hiringManagerId)?.appRole as AppRole;

    it('blocks the seeded role with no gap, for everyone, until its manager justifies it', () => {
      mount('/people?tab=hiring', HR_PARTNER_ROLE);
      const line = rowFor('people-roles', unjustified.id);
      expect(line).toHaveTextContent('Needs justification');
      expect(line).toHaveTextContent(`Waiting on ${nameOf(unjustified.hiringManagerId)}`);
      expect(within(line).getByRole('button', { name: /^Approve/ })).toBeDisabled();
      expect(tileValue('Roles needing justification')).toBe('1');
    });

    it('lets the hiring manager justify it, and then HR can approve', () => {
      mount('/people?tab=hiring', managerRole);
      click(`Justify: ${unjustified.title}`);
      click('Save role');
      expect(screen.getByRole('alert')).toHaveTextContent("hiring manager's justification");
      type("Hiring manager's justification", 'Covers a leaver in the channel team');
      click('Save role');
      expect(live.roles.find((r) => r.id === unjustified.id)).toMatchObject({
        justification: 'Covers a leaver in the channel team',
        justifiedById: unjustified.hiringManagerId,
      });
      expect(rowFor('people-roles', unjustified.id)).not.toHaveTextContent('Needs justification');
      cleanup();

      mount('/people?tab=hiring', HR_PARTNER_ROLE);
      /* The store persists, so HR reads the same record. */
      fireEvent.click(within(rowFor('people-roles', unjustified.id)).getByRole('button', { name: /^Approve/ }));
      expect(live.roles.find((r) => r.id === unjustified.id)?.status).toBe('Approved');
    });

    it('refuses a new role with no gap and keeps what was typed', () => {
      mount('/people?tab=hiring');
      click('Raise a role');
      type('Role title', 'Events lead');
      pick('Discipline', 'Brand and creative');
      click('Save role');
      expect(screen.getByRole('alert')).toHaveTextContent("hiring manager's justification");
      expect(screen.getByLabelText('Role title')).toHaveValue('Events lead');
      expect(live.roles).toHaveLength(seed.roles.length);
    });

    it('does not let a recruiter write the hiring manager\'s justification', () => {
      mount('/people?tab=hiring', RECRUITER_ROLE);
      click('Raise a role');
      expect(screen.getByLabelText("Hiring manager's justification")).toBeDisabled();
      expect(pageText()).toContain('can write this');
    });

    it('saves a role linked to a gap with no justification at all', () => {
      const brand = db.brands[0];
      const gap = views.find((v) => v.brandId === brand.id && v.gap > 0) as CapabilityView;
      mount('/people?tab=hiring', RECRUITER_ROLE);
      click('Raise a role');
      type('Role title', 'Linked role');
      pick('Brand', brand.name);
      pick('Linked gap', new RegExp(gap.skill.name));
      click('Save role');
      expect(live.roles).toHaveLength(seed.roles.length + 1);
      expect(live.roles[0]).toMatchObject({ title: 'Linked role', gapId: gap.id, status: 'Requisition', justifiedById: null });
    });

    it('keeps a filled role on the plan but out of the open count', () => {
      const offer = seed.roles.find((r) => r.status === 'Offer') as OpenRole;
      const hirer = [TALENT_LEAD_ROLE, RECRUITER_ROLE].find((r) => personOf(r).brandIds.includes(offer.brandId)) as AppRole;
      mount('/people?tab=hiring', hirer);
      const before = Number(tileValue('Open roles'));
      fireEvent.click(within(rowFor('people-roles', offer.id)).getByRole('button', { name: /^Move on/ }));
      type('Start date', TODAY);
      click('Save start date');
      expect(Number(tileValue('Open roles'))).toBe(before - 1);
      expect(rowFor('people-roles', offer.id)).toHaveTextContent('Start date set');
    });

    it('asks for a date at the last step and writes it', () => {
      const offer = seed.roles.find((r) => r.status === 'Offer') as OpenRole;
      const hirer = [TALENT_LEAD_ROLE, RECRUITER_ROLE].find((r) => personOf(r).brandIds.includes(offer.brandId)) as AppRole;
      mount('/people?tab=hiring', hirer);
      fireEvent.click(within(rowFor('people-roles', offer.id)).getByRole('button', { name: /^Move on/ }));
      click('Save start date');
      expect(pageText()).toContain('Enter the start date.');
      expect(live.roles.find((r) => r.id === offer.id)?.status).toBe('Offer');
      type('Start date', '2026-10-01');
      click('Save start date');
      expect(live.roles.find((r) => r.id === offer.id)).toMatchObject({ status: 'Start date set', startDate: '2026-10-01' });
    });
  });

  describe('FR-X6.04', () => {
    const goalsOf = (plans: DevelopmentPlan[]) => plans.flatMap((p) => p.content.goals);

    it.each<AppRole>(['Platform Admin', TALENT_LEAD_ROLE, RECRUITER_ROLE])(
      'hides the content, not just the button, from %s',
      (role) => {
        const viewer = personOf(role);
        const open = readablePlans(seed.plans, { role, personId: viewer.id }, seed.lineManagers);
        const closed = seed.plans.filter((p) => !open.includes(p));
        const subject = closed.find((p) => seed.people.find((x) => x.id === p.personId)?.brandIds.some((id) => viewer.brandIds.includes(id))) as DevelopmentPlan;
        mount(`/people?tab=development&person=${subject.personId}`, role);
        expect(screen.getByTestId('plan-locked')).toBeInTheDocument();
        expect(screen.queryByTestId('plan-content')).toBeNull();
        const secret = goalsOf(closed).filter((goal) => !goalsOf(open).includes(goal));
        expect(secret.length).toBeGreaterThan(0);
        for (const goal of secret) expect(pageText()).not.toContain(goal);
      },
    );

    it('a line manager opens their own reports and nobody else\'s', () => {
      const viewer = personOf('Brand Manager');
      const mine = seed.plans.filter((p) => seed.lineManagers[p.personId] === viewer.id);
      expect(mine.length).toBeGreaterThan(0);
      mount('/people?tab=development', 'Brand Manager');
      expect(rowsOf('people-plans').map((r) => r.dataset.rowId).sort()).toEqual(mine.map((p) => p.id).sort());
      const secret = goalsOf(seed.plans.filter((p) => !mine.includes(p))).filter((goal) => !goalsOf(mine).includes(goal));
      for (const goal of secret) expect(pageText()).not.toContain(goal);
    });

    it('the export holds only what the viewer can open', () => {
      const viewer = personOf('CMO');
      const mine = seed.plans.filter((p) => seed.lineManagers[p.personId] === viewer.id);
      mount('/people?tab=development', 'CMO');
      click('Export CSV');
      const exported = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
      expect(exported.map((r) => r.Person).sort()).toEqual(mine.map((p) => nameOf(p.personId)).sort());
    });

    it('HR opens every plan in scope and approves one in approval', () => {
      const waiting = seed.plans.find((p) => p.status === 'In approval') as DevelopmentPlan;
      mount('/people?tab=development', HR_PARTNER_ROLE);
      expect(rowsOf('people-plans')).toHaveLength(seed.plans.length);
      fireEvent.click(within(rowFor('people-plans', waiting.id)).getByRole('button', { name: /^Approve/ }));
      expect(live.plans.find((p) => p.id === waiting.id)).toMatchObject({ status: 'Approved', approvedById: personOf(HR_PARTNER_ROLE).id });
    });

    it('refuses a share outside HR and the line manager, writes nothing, then allows HR', () => {
      const viewer = personOf('Brand Manager');
      const plan = seed.plans.find((p) => seed.lineManagers[p.personId] === viewer.id) as DevelopmentPlan;
      const outsider = seed.people.find((p) => p.appRole === 'Content Manager' && p.brandIds.some((id) => viewer.brandIds.includes(id))) as Person;
      const hr = personOf(HR_PARTNER_ROLE);
      mount('/people?tab=development', 'Brand Manager');
      fireEvent.click(within(rowFor('people-plans', plan.id)).getByRole('button', { name: /^Share/ }));
      expect(pageText()).toContain('Simulated');
      pick('Share with', new RegExp(outsider.name));
      click('Share plan');
      expect(pageText()).toContain(SHARE_REFUSED);
      expect(live.plans.find((p) => p.id === plan.id)?.sharedWithIds).toEqual([]);
      expect(live.audit).toHaveLength(0);

      pick('Share with', new RegExp(hr.name));
      click('Share plan');
      expect(live.plans.find((p) => p.id === plan.id)?.sharedWithIds).toEqual([hr.id]);
    });

    it('a saved edit returns to draft and leaves the words out of the audit trail', () => {
      const viewer = personOf('Brand Manager');
      const plan = seed.plans.find((p) => seed.lineManagers[p.personId] === viewer.id && p.status === 'Approved') as DevelopmentPlan;
      mount('/people?tab=development', 'Brand Manager');
      fireEvent.click(within(rowFor('people-plans', plan.id)).getByRole('button', { name: /^Edit/ }));
      type('Goals', '');
      click('Save plan');
      expect(screen.getByRole('alert')).toHaveTextContent('Add at least one goal.');
      type('Goals', 'Confidential promotion case');
      click('Save plan');
      // PEOPLE-002: an approved plan goes back to draft only after a reason.
      const confirm = screen.getByTestId('decision-confirm');
      expect(confirm).toHaveTextContent(`Return ${nameOf(plan.personId)}'s plan to draft?`);
      expect(live.plans.find((p) => p.id === plan.id)?.status).toBe('Approved');
      fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Rewritten after the mid-year review' } });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Return' }));
      expect(live.plans.find((p) => p.id === plan.id)).toMatchObject({ status: 'Draft', approvedById: null });
      expect(live.plans.find((p) => p.id === plan.id)?.content.goals).toEqual(['Confidential promotion case']);
      expect(live.audit.length).toBeGreaterThan(0);
      expect(JSON.stringify(live.audit)).not.toContain('Confidential');
      expect(JSON.stringify(live.audit)).not.toContain('mid-year');
    });

    it('explains an empty list with one action', () => {
      mount('/people?tab=development', 'Platform Admin');
      expect(pageText()).toContain("Development plans show here for HR and each person's line manager");
      click('Open my profile');
      expect(within(screen.getByTestId('person-profile')).getByText(personOf('Platform Admin').name)).toBeInTheDocument();
    });
  });

  describe('FR-X6.05', () => {
    it('a person reads the next level from their own profile', () => {
      const me = personOf('Brand Manager');
      const next = nextLevelView(me, seed.personSkills);
      mount('/people', 'Brand Manager');
      click('My profile');
      const profile = within(screen.getByTestId('person-profile'));
      expect(profile.getByText(me.name)).toBeInTheDocument();
      const section = screen.getByTestId('next-level');
      expect(section).toHaveTextContent(next.next?.title as string);
      for (const need of next.requirements) {
        expect(section).toHaveTextContent(`${need.name}: needs level ${need.required}, holds ${need.held}`);
      }
    });

    it('the top of a ladder says so', () => {
      mount(`/people?person=${personOf('CMO').id}`);
      expect(screen.queryByTestId('next-level')).toBeNull();
      expect(pageText()).toContain('Already at the top');
    });

    it('opens a profile from the people list', () => {
      const person = seed.people.find((p) => p.appRole === null) as Person;
      mount('/people?tab=people');
      fireEvent.click(within(rowFor('people-directory', person.id)).getByRole('button', { name: person.name }));
      expect(within(screen.getByTestId('person-profile')).getByText(person.name)).toBeInTheDocument();
    });

    it('lists every rung and its skills', () => {
      mount('/people?tab=career');
      expect(rowsOf('people-ladders')).toHaveLength(report.byDiscipline.length * 5);
      expect(pageText()).toContain('Principal strategist');
      expect(pageText()).toContain('Goal setting and planning: level 5 Expert');
    });
  });

  describe('personal data and isolation', () => {
    const person = seed.people.find((p) => p.appRole === null) as Person;

    it('masks email with a lock unless the role may see it', () => {
      expect(canSeePii('CMO')).toBe(false);
      mount('/people?tab=people', 'CMO');
      const line = rowFor('people-directory', person.id);
      expect(line).toHaveTextContent(maskEmail(person.email));
      expect(within(line).getByTestId('masked-email').querySelector('svg')).not.toBeNull();
      expect(pageText()).not.toContain(person.email);
    });

    it('shows it to a role that may', () => {
      const lead = personOf(TALENT_LEAD_ROLE);
      const colleague = seed.people.find((p) => p.appRole === null && p.brandIds.some((id) => lead.brandIds.includes(id))) as Person;
      mount('/people?tab=people', TALENT_LEAD_ROLE);
      expect(rowFor('people-directory', colleague.id)).toHaveTextContent(colleague.email);
    });

    it('keeps the mask in the export, the profile and the search', () => {
      mount(`/people?tab=people&person=${person.id}`, 'CMO');
      expect(within(screen.getByTestId('person-profile')).getByTestId('masked-email')).toHaveTextContent(maskEmail(person.email));
      cleanup();

      mount('/people?tab=people', 'CMO');
      click('Export CSV');
      const exported = exportCsv.mock.calls[0][1] as Record<string, string>[];
      expect(exported.find((r) => r.Name === person.name)?.Email).toBe(maskEmail(person.email));
      expect(JSON.stringify(exported)).not.toContain(person.email);

      type('Search people-directory', person.email);
      expect(rowsOf('people-directory')).toHaveLength(0);
    });

    it('SC-04: a brand manager sees their brands\' people and no other team', () => {
      const manager = personOf('Brand Manager');
      const outsider = seed.people.find((p) => p.appRole === null && !p.brandIds.some((id) => manager.brandIds.includes(id))) as Person;
      mount('/people?tab=people', 'Brand Manager');
      expect(pageText()).not.toContain(outsider.name);
      for (const line of rowsOf('people-directory')) {
        const shown = seed.people.find((p) => p.id === line.dataset.rowId) as Person;
        expect(shown.brandIds.some((id) => manager.brandIds.includes(id)), shown.id).toBe(true);
      }
    });

    it('SC-04: a profile link to someone on another brand opens nothing', () => {
      const manager = personOf('Brand Manager');
      const outsider = seed.people.find((p) => p.appRole === null && !p.brandIds.some((id) => manager.brandIds.includes(id))) as Person;
      mount(`/people?tab=people&person=${outsider.id}`, 'Brand Manager');
      expect(within(screen.getByTestId('person-profile')).getByText('Profile not available')).toBeInTheDocument();
      expect(pageText()).not.toContain(outsider.name);
    });

    it('names only the brands the viewer holds, even on someone who spans them all', () => {
      const manager = personOf('Brand Manager');
      const cmo = personOf('CMO');
      const hidden = db.brands.filter((b) => !manager.brandIds.includes(b.id));
      mount('/people?tab=people', 'Brand Manager');
      for (const brand of hidden) expect(rowFor('people-directory', cmo.id)).not.toHaveTextContent(brand.name);
    });

    it.each(db.regions.map((r) => r.id))('a region filter leaves a linked role linked in %s', (regionId) => {
      mount('/people?tab=hiring', 'CMO', { regionId });
      expect(Number(tileValue('Roles needing justification'))).toBeLessThanOrEqual(1);
      for (const line of rowsOf('people-roles')) {
        const role = seed.roles.find((r) => r.id === line.dataset.rowId) as OpenRole;
        expect(role.regionId).toBe(regionId);
        if (role.gapId) expect(line).not.toHaveTextContent('Needs justification');
      }
    });

    it('the scope switcher narrows people and roles and the empty list explains itself', () => {
      const brand = db.brands[0];
      mount('/people?tab=hiring', 'CMO', { brandId: brand.id });
      const expected = seed.roles.filter((r) => r.brandId === brand.id);
      expect(rowsOf('people-roles').map((r) => r.dataset.rowId).sort()).toEqual(expected.map((r) => r.id).sort());
      cleanup();

      mount('/people?tab=hiring', 'CMO', { brandId: 'BRD-NOPE' });
      expect(pageText()).toContain('The hiring plan lists open roles');
      expect(screen.getAllByRole('button', { name: 'Clear scope' })).toHaveLength(1);
    });
  });
});
