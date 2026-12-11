/**
 * P3 wave on Meridian: ENG-002 (the main bundle chunk) and ACCESS-009 (role matrix
 * counts). One describe per fix-list entry, each proving its Check.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MatrixTab } from '@/components/access/MatrixTab';
import type { AccessEnv } from '@/components/access/useAccessEnv';
import { getCompanyDataset } from '@/data/companies';
import { accessPeople } from '@/data/enterprise/access';
import { canReforecast } from '@/data/enterprise/budgetBook';
import { canDecideMoveGate } from '@/data/enterprise/finance';
import { planningRights } from '@/data/enterprise/planning';
import { getPackDB, loadedPackIds } from '@/data/seed';
/* The app's own pack source, past the test alias that loads every pack up front. */
import * as appPackSource from '../data/seed/packSource';
import type { AppRole } from '@/data/types';
import { isNewOrgRole, orgRoleHas } from '@/lib/orgRoles';
import { APP_ROLES, EXPORT_DENIED_ROLES, NAV_KEYS, canDo, canSeeNav, roleMatrixCounts } from '@/lib/rbac';
import BudgetPage from '@/pages/BudgetPage';
import PlanningPage from '@/pages/PlanningPage';
import { planChunks, type ChunkMeta } from '../../vite.chunks';
import { MODULE_RULES } from './sweep/moduleRules';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const RRM: AppRole = 'Regional Retail Manager';

const signInAs = (name: string): AppRole => {
  const person = accessPeople(PACK).find((p) => p.name === name);
  if (!person) throw new Error(`No ${name} on Meridian`);
  localStorage.setItem('marcomm-user', person.id);
  return person.role;
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */
/* ENG-002                                                              */
/* ------------------------------------------------------------------ */

/** A module graph for the chunk planner, as Rollup hands it over. */
function graphMeta(modules: Record<string, { deps?: string[]; dynamic?: string[]; size?: number }>): ChunkMeta {
  return {
    getModuleIds: () => Object.keys(modules)[Symbol.iterator](),
    getModuleInfo: (id: string) =>
      modules[id]
        ? { importedIds: modules[id].deps ?? [], dynamicallyImportedIds: modules[id].dynamic ?? [], code: 'x'.repeat(modules[id].size ?? 10) }
        : null,
  } as unknown as ChunkMeta;
}

describe('ENG-002: the main bundle is split; only the active pack loads', () => {
  it('lazy-loads every page in App.tsx', () => {
    const app = readFileSync(join(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(app).not.toMatch(/^import [^;]* from ["']@\/pages\//m);
    const lazyPages = app.match(/lazy\(\(\) => import\("@\/pages\//g) ?? [];
    expect(lazyPages.length).toBeGreaterThan(60);
  });

  it('main.tsx loads the active pack before it imports the app', () => {
    const main = readFileSync(join(process.cwd(), 'src/main.tsx'), 'utf8');
    expect(main).not.toMatch(/^import .* from ["']\.\/App/m);
    expect(main).toMatch(/loadPack\(activeDemoPackId\(\)\)\s*\.then\(\(\) => import\("\.\/App\.tsx"\)\)/);
  });

  it('fetches one pack, with its company data set, and no other', async () => {
    expect(appPackSource.loadedPack('cpg')).toBeUndefined();
    await appPackSource.loadPack('cpg');
    const cpg = appPackSource.loadedPack('cpg');
    expect(cpg?.seed).toBe(getPackDB('cpg'));
    expect(cpg?.dataset).toBe(getCompanyDataset('cpg'));
    expect(cpg?.dataset?.departments.length).toBeGreaterThan(5);
    for (const other of ['renewable', 'cloud', 'lifesciences', 'hospitality', 'itservices'] as const) {
      expect(appPackSource.loadedPack(other), other).toBeUndefined();
    }
    await appPackSource.loadPack('default');
  });

  it('asks only loaded packs which pack a db is (agency scope)', () => {
    /* In tests every pack is loaded; in the app only the active one is. */
    expect(loadedPackIds()).toEqual(['default', 'renewable', 'cloud', 'lifesciences', 'cpg', 'hospitality', 'itservices']);
  });

  it('cuts the shell into parts that import only earlier parts, keeping cycles whole', () => {
    const r = '/repo';
    const meta = graphMeta({
      [`${r}/index.html`]: { deps: [`${r}/src/main.tsx`] },
      [`${r}/src/main.tsx`]: { deps: [`${r}/src/lib/demoPack.ts`, `${r}/src/data/seed/packSource.ts`, `${r}/src/index.css`, `${r}/node_modules/react-dom/client.js`], dynamic: [`${r}/src/App.tsx`] },
      [`${r}/src/index.css`]: {},
      [`${r}/src/lib/demoPack.ts`]: {},
      [`${r}/src/data/seed/packSource.ts`]: { dynamic: [`${r}/src/data/seed/packs/cpg.ts`] },
      [`${r}/src/data/seed/packs/cpg.ts`]: { deps: [`${r}/src/lib/money.ts`, `${r}/src/data/seed/packs/cpg/only.ts`] },
      [`${r}/src/data/seed/packs/cpg/only.ts`]: { size: 300_000 },
      [`${r}/src/lib/money.ts`]: { deps: [`${r}/src/lib/demoPack.ts`] },
      [`${r}/src/App.tsx`]: { deps: [`${r}/node_modules/react/index.js`, `${r}/src/components/Layout.tsx`, `${r}/src/data/seed/index.ts`], dynamic: [`${r}/src/pages/Page.tsx`] },
      [`${r}/src/pages/Page.tsx`]: { deps: [`${r}/src/data/enterprise/big.ts`] },
      [`${r}/src/components/Layout.tsx`]: { deps: [`${r}/src/lib/notify.ts`, `${r}/node_modules/@radix-ui/x/index.js`] },
      [`${r}/src/lib/notify.ts`]: { deps: [`${r}/src/data/enterprise/big.ts`, `${r}/src/data/seed/index.ts`] },
      [`${r}/src/data/enterprise/big.ts`]: { deps: [`${r}/src/data/seed/index.ts`, `${r}/src/data/enterprise/cycleA.ts`], size: 400_000 },
      [`${r}/src/data/enterprise/cycleA.ts`]: { deps: [`${r}/src/data/enterprise/cycleB.ts`], size: 300_000 },
      [`${r}/src/data/enterprise/cycleB.ts`]: { deps: [`${r}/src/data/enterprise/cycleA.ts`, `${r}/src/lib/money.ts`], size: 300_000 },
      [`${r}/src/data/seed/index.ts`]: { deps: [`${r}/src/data/seed/packSource.ts`, `${r}/src/lib/money.ts`, `${r}/src/lib/demoPack.ts`], size: 200_000 },
      [`${r}/node_modules/react/index.js`]: {},
      [`${r}/node_modules/react-dom/client.js`]: { deps: [`${r}/node_modules/react/index.js`, `${r}/node_modules/scheduler/index.js`] },
      [`${r}/node_modules/scheduler/index.js`]: {},
      [`${r}/node_modules/@radix-ui/x/index.js`]: { deps: [`${r}/node_modules/react/index.js`, `${r}/node_modules/tslib/index.js`] },
      [`${r}/node_modules/tslib/index.js`]: {},
    });
    const plan = planChunks(meta, 550_000);
    const chunkOf = (path: string) => plan.get(`${r}/${path}`);

    /* The entry and the app module stay Rollup's; pages and pack-only modules too. */
    for (const path of ['src/main.tsx', 'src/App.tsx', 'src/pages/Page.tsx', 'src/data/seed/packs/cpg.ts', 'src/data/seed/packs/cpg/only.ts', 'src/index.css']) {
      expect(chunkOf(path), path).toBeUndefined();
    }
    expect(chunkOf('src/lib/demoPack.ts')).toBe('boot');
    expect(chunkOf('src/data/seed/packSource.ts')).toBe('boot');
    expect(chunkOf('src/lib/money.ts')).toBe('seed-shared');
    expect(chunkOf('node_modules/react/index.js')).toBe('vendor-react');
    expect(chunkOf('node_modules/react-dom/client.js')).toBe('vendor-react');
    expect(chunkOf('node_modules/tslib/index.js')).toBe('vendor-radix');
    /* An import cycle is never cut. */
    expect(chunkOf('src/data/enterprise/cycleA.ts')).toBe(chunkOf('src/data/enterprise/cycleB.ts'));
    /* The shell did split, and the seed (read first) sits in an earlier part than its readers. */
    const parts = new Set([...plan.values()].filter((name) => name.startsWith('shell-')));
    expect(parts.size).toBeGreaterThan(1);
    const partNo = (id: string) => Number(plan.get(id)?.replace('shell-', ''));
    for (const [id, name] of plan) {
      if (!name.startsWith('shell-')) continue;
      for (const dep of meta.getModuleInfo(id)?.importedIds ?? []) {
        const depChunk = plan.get(dep);
        expect(depChunk, `${id} -> ${dep}`).toBeDefined();
        if (depChunk?.startsWith('shell-')) expect(partNo(dep), `${id} -> ${dep}`).toBeLessThanOrEqual(partNo(id));
      }
    }
    /* boot and seed-shared never import a shell part. */
    for (const [id, name] of plan) {
      if (name !== 'boot' && name !== 'seed-shared') continue;
      for (const dep of meta.getModuleInfo(id)?.importedIds ?? []) expect(plan.get(dep) ?? '', `${id} -> ${dep}`).not.toMatch(/^shell-/);
    }
  });
});

/* ------------------------------------------------------------------ */
/* ACCESS-009                                                           */
/* ------------------------------------------------------------------ */

/** What the modules' own rules grant a role, counted the way the matrix tiles count. */
function countsFromRules(role: AppRole) {
  const opened = NAV_KEYS.filter((key) => canSeeNav(role, key));
  const rule = (key: (typeof NAV_KEYS)[number], action: 'create' | 'edit' | 'approve') => MODULE_RULES[key]?.[action]?.(role) ?? false;
  /* The export button's rule: the structure's X for its roles, else everyone but the denied roles. */
  const exports = (key: (typeof NAV_KEYS)[number]) => (isNewOrgRole(role) ? orgRoleHas(role, key, 'X') : !EXPORT_DENIED_ROLES.includes(role));
  return {
    createOrEdit: opened.filter((key) => rule(key, 'create') || rule(key, 'edit')).length,
    approve: opened.filter((key) => rule(key, 'approve')).length,
    export: opened.filter(exports).length,
  };
}

const matrixEnv = (role: AppRole) =>
  ({ role, overrides: [], ownsMatrix: false, setExport: () => undefined }) as unknown as AccessEnv;
const MatrixFor = (role: AppRole) => () => <MatrixTab env={matrixEnv(role)} />;
const tileValue = (label: string): string => {
  const tileLabel = screen.getByText(label, { selector: 'div' });
  return tileLabel.parentElement?.querySelector('.text-3xl')?.textContent ?? '';
};

describe('ACCESS-009: role matrix counts equal the buttons a role gets', () => {
  it('for every role, each tile equals the actions the modules’ rules grant', () => {
    for (const role of APP_ROLES) {
      const counts = roleMatrixCounts(role);
      expect({ createOrEdit: counts.createOrEdit, approve: counts.approve, export: counts.export }, role).toEqual(countsFromRules(role));
    }
  });

  it('Regional Retail Manager: export and approve counts equal the actions on Budget and Planning', async () => {
    expect(roleMatrixCounts(RRM)).toMatchObject({ createOrEdit: 1, approve: 2, export: 0 });
    /* Budget: view only. No reforecast (BUDG-002), no approval, no export. */
    expect(canReforecast(RRM)).toBe(false);
    for (const action of ['create', 'edit', 'approve', 'export'] as const) expect(canDo(RRM, 'budget', action), action).toBe(false);
    /* Planning: Save changes (edit) and Approve line (approve), and no export. */
    expect(planningRights(RRM).canEditPlan).toBe(true);
    expect(planningRights(RRM).canApproveBudget || planningRights(RRM).canApproveChange).toBe(true);
    expect(canDo(RRM, 'planning', 'edit')).toBe(true);
    expect(canDo(RRM, 'planning', 'approve')).toBe(true);
    expect(canDo(RRM, 'planning', 'export')).toBe(false);

    const role = signInAs('Regional Retail Manager, India');
    expect(role).toBe(RRM);
    mountPage(BudgetPage, '/budget', role);
    await screen.findAllByText(/Budget/);
    await waitFor(() => expect(document.body.textContent?.length ?? 0).toBeGreaterThan(500));
    expect(screen.queryByRole('button', { name: /Reforecast/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Export CSV/ })).not.toBeInTheDocument();
    cleanup();

    mountPage(PlanningPage, '/planning', role);
    /* The list toolbar, where the CMO's Export CSV sits, is on screen. */
    await screen.findAllByRole('button', { name: /Columns/ });
    expect(screen.queryByRole('button', { name: /Export CSV/ })).not.toBeInTheDocument();
    cleanup();

    mountPage(MatrixFor(RRM), '/access?tab=matrix', role);
    expect(tileValue('Can create or edit')).toBe('1');
    expect(tileValue('Can approve')).toBe('2');
    expect(tileValue('Can export')).toBe('0');
  });

  it('the CMO, who reforecasts and exports, gets those buttons (the control)', async () => {
    const role = signInAs('Chief Marketing Officer, Meridian');
    expect(canDo(role, 'budget', 'edit')).toBe(canReforecast(role));
    expect(canDo(role, 'planning', 'export')).toBe(true);
    mountPage(BudgetPage, '/budget', role);
    expect((await screen.findAllByRole('button', { name: /Reforecast/ })).length).toBeGreaterThan(0);
    cleanup();
    mountPage(PlanningPage, '/planning', role);
    expect((await screen.findAllByRole('button', { name: /Export CSV/ })).length).toBeGreaterThan(0);
  });

  it('VP of Retail: no CFO approval on Budget governance, in the matrix or the rule', () => {
    expect(canDecideMoveGate('VP of Retail', 'CFO')).toBe(false);
    expect(canDo('VP of Retail', 'finance', 'approve')).toBe(false);
  });

  it('VP of Digital Marketing: 0 to create or edit, with the head-of-function line', () => {
    expect(roleMatrixCounts('VP of Digital Marketing')).toMatchObject({ createOrEdit: 0, approvesOnly: true });
    expect(roleMatrixCounts('VP of Digital Marketing').approve).toBeGreaterThan(0);
    /* A VP who edits something, and the CMO, carry no such line. */
    expect(roleMatrixCounts('VP of Brand').approvesOnly).toBe(false);
    expect(roleMatrixCounts('CMO').approvesOnly).toBe(false);

    const role = signInAs('VP of Digital Marketing, Meridian');
    mountPage(MatrixFor('VP of Digital Marketing'), '/access?tab=matrix', role);
    expect(tileValue('Can create or edit')).toBe('0');
    expect(screen.getByTestId('matrix-approves-only')).toHaveTextContent('Head of function: approves; work starts with the team.');
  });
});
