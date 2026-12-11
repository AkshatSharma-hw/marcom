/**
 * The company switch: which pack a page load runs, the menu that changes it, and the
 * env files that choose the first company outside the test suite.
 */

import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COMPANY_BOUND_KEYS, appUrl, companyChoices, identityKeyOf, pageNavigation, switchCompany } from '@/lib/companySwitch';
import { COMPANY_PACKS, COMPANY_STORAGE_KEY, DEMO_PACKS, activeDemoPackId, resolveActivePack } from '@/lib/demoPack';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('the env files', () => {
  it('are not read by vitest, so the suite runs the default pack', () => {
    /* Both files exist and choose the first company... */
    for (const file of ['.env.development', '.env.production']) {
      expect(readFileSync(file, 'utf8'), file).toMatch(/^VITE_DEMO_PACK=cpg$/m);
    }
    /* ...and the suite runs in test mode, where Vite reads neither. */
    expect(import.meta.env.MODE).toBe('test');
    expect(import.meta.env.VITE_DEMO_PACK).toBeUndefined();
    expect(activeDemoPackId()).toBe('default');
  });
});

describe('which pack a page load runs', () => {
  it('takes a valid stored company first, then the env var, then the default', () => {
    expect(resolveActivePack('hospitality', 'cpg')).toBe('hospitality');
    expect(resolveActivePack(' itservices ', 'cpg')).toBe('itservices');
    expect(resolveActivePack(null, 'cpg')).toBe('cpg');
    expect(resolveActivePack('', 'cloud')).toBe('cloud');
    expect(resolveActivePack(undefined, undefined)).toBe('default');
  });

  it('ignores a stored value that names no pack', () => {
    expect(resolveActivePack('acme', 'cpg')).toBe('cpg');
    expect(resolveActivePack('__proto__', undefined)).toBe('default');
  });

  it('reads the stored company when the module loads', async () => {
    vi.stubEnv('VITE_DEMO_PACK', 'cpg');
    localStorage.setItem(COMPANY_STORAGE_KEY, 'itservices');
    vi.resetModules();
    expect((await import('@/lib/demoPack')).activeDemoPackId()).toBe('itservices');

    localStorage.setItem(COMPANY_STORAGE_KEY, 'not-a-pack');
    vi.resetModules();
    expect((await import('@/lib/demoPack')).activeDemoPackId()).toBe('cpg');

    localStorage.removeItem(COMPANY_STORAGE_KEY);
    vi.stubEnv('VITE_DEMO_PACK', '');
    vi.resetModules();
    expect((await import('@/lib/demoPack')).activeDemoPackId()).toBe('default');
  });

  it('keeps one pack for the page load, whatever is stored after it', async () => {
    vi.stubEnv('VITE_DEMO_PACK', 'cpg');
    vi.resetModules();
    const fresh = await import('@/lib/demoPack');
    localStorage.setItem(COMPANY_STORAGE_KEY, 'hospitality');
    expect(fresh.activeDemoPackId()).toBe('cpg');
  });

  it('keeps each company\'s saved edits under its own store key', async () => {
    /* An edit saved while hospitality ran. */
    const saved = { __v: 'v1', data: { probe: [{ id: 'R-1', note: 'hospitality edit' }] }, audit: [] };
    localStorage.setItem('marcomm-store:hospitality', JSON.stringify(saved));
    const seen: Record<string, number> = {};
    for (const pack of COMPANY_PACKS) {
      localStorage.setItem(COMPANY_STORAGE_KEY, pack);
      vi.resetModules();
      const [{ DataProvider }, { useCollection }, { RoleProvider }] = await Promise.all([
        import('@/store/DataProvider'),
        import('@/store/DataStore'),
        import('@/lib/rbac'),
      ]);
      const Probe = () => <span data-testid="probe">{useCollection<{ id: string }>('probe', []).records.length}</span>;
      const { unmount } = render(<RoleProvider><DataProvider><Probe /></DataProvider></RoleProvider>);
      seen[pack] = Number(screen.getByTestId('probe').textContent);
      unmount();
    }
    expect(seen).toEqual({ cpg: 0, hospitality: 1, itservices: 0 });
  }, 60_000);
});

describe('the switch', () => {
  it('offers the three companies by label, in order, with the running one marked', () => {
    const choices = companyChoices('hospitality');
    expect(choices.map((c) => c.id)).toEqual(['cpg', 'hospitality', 'itservices']);
    expect(choices.map((c) => c.label)).toEqual(COMPANY_PACKS.map((id) => DEMO_PACKS[id].label));
    expect(choices.filter((c) => c.current).map((c) => c.id)).toEqual(['hospitality']);
    expect(companyChoices('default').some((c) => c.current)).toBe(false);
  });

  it('builds the reload URL under the app base', () => {
    expect(appUrl('/dashboard', '/marcomm/')).toBe('/marcomm/dashboard');
    expect(appUrl('/login', '/marcomm')).toBe('/marcomm/login');
    expect(appUrl('/scorecard', '/')).toBe('/scorecard');
  });

  it('sets the company, keeps the person signed in here, and opens the picker where nobody is', () => {
    const assign = vi.spyOn(pageNavigation, 'assign').mockImplementation(() => undefined);
    localStorage.setItem('marcomm-role', 'VP of Retail');
    localStorage.setItem('marcomm-scope', '{"brandId":"BRD-001"}');
    localStorage.setItem('marcomm-user', 'USR-OVL-001');
    expect(switchCompany('itservices', 'cpg', '/channels')).toBe(true);
    expect(localStorage.getItem(COMPANY_STORAGE_KEY)).toBe('itservices');
    for (const key of COMPANY_BOUND_KEYS) expect(localStorage.getItem(key), key).toBeNull();
    /* SHELL-007: no person is guessed from the role on a company never signed in to. */
    expect(localStorage.getItem('marcomm-role')).toBeNull();
    expect(JSON.parse(localStorage.getItem(identityKeyOf('cpg')) ?? 'null')).toEqual({ role: 'VP of Retail', userId: 'USR-OVL-001' });
    expect(assign).toHaveBeenCalledWith(appUrl('/login'));
  });

  it('brings back the same person after a round trip (SHELL-007)', () => {
    const assign = vi.spyOn(pageNavigation, 'assign').mockImplementation(() => undefined);
    localStorage.setItem('marcomm-role', 'Brand Manager');
    localStorage.setItem('marcomm-user', 'USR-OVL-001');
    switchCompany('hospitality', 'cpg', '/campaigns');
    localStorage.setItem('marcomm-role', 'Brand Manager');
    switchCompany('cpg', 'hospitality', '/campaigns');
    expect(localStorage.getItem('marcomm-role')).toBe('Brand Manager');
    expect(localStorage.getItem('marcomm-user')).toBe('USR-OVL-001');
    expect(assign).toHaveBeenLastCalledWith(appUrl('/campaigns'));
  });

  it('keeps the Platform Admin, not the person viewed, for the company being left', () => {
    vi.spyOn(pageNavigation, 'assign').mockImplementation(() => undefined);
    localStorage.setItem('marcomm-role', 'CMO');
    localStorage.setItem('marcomm-view-as', JSON.stringify({ adminRole: 'Platform Admin', adminName: 'A', name: 'B', reason: 'r' }));
    switchCompany('hospitality', 'cpg', '/dashboard');
    expect(JSON.parse(localStorage.getItem(identityKeyOf('cpg')) ?? 'null')).toEqual({ role: 'Platform Admin' });
    expect(localStorage.getItem('marcomm-view-as')).toBeNull();
  });

  it('does nothing for the company already running', () => {
    const assign = vi.spyOn(pageNavigation, 'assign').mockImplementation(() => undefined);
    localStorage.setItem('marcomm-scope', 'kept');
    expect(switchCompany('cpg', 'cpg', '/dashboard')).toBe(false);
    expect(localStorage.getItem('marcomm-scope')).toBe('kept');
    expect(assign).not.toHaveBeenCalled();
  });
});

/** The app as one company, loaded fresh, with the role signed in. */
async function loadAs(pack: string, role: string) {
  vi.stubEnv('VITE_DEMO_PACK', pack);
  localStorage.setItem('marcomm-role', role);
  vi.resetModules();
  const [{ CompanyMenu }, rbac, { default: LoginPicker }, switcher, { TooltipProvider }] = await Promise.all([
    import('@/components/layout/CompanyMenu'),
    import('@/lib/rbac'),
    import('@/pages/LoginPicker'),
    import('@/lib/companySwitch'),
    import('@/components/ui/tooltip'),
  ]);
  return { CompanyMenu, rbac, LoginPicker, switcher, TooltipProvider };
}

describe('the company menu', () => {
  it('lists the companies, marks the current one, and switches to the role\'s home page', async () => {
    const { CompanyMenu, rbac, switcher } = await loadAs('hospitality', 'VP of Retail');
    const assign = vi.spyOn(switcher.pageNavigation, 'assign').mockImplementation(() => undefined);
    localStorage.setItem('marcomm-scope', '{"brandId":"BRD-002"}');
    localStorage.setItem('marcomm-user', 'someone');
    /* Signed in on the target company before, so the switch lands on the role's home there. */
    localStorage.setItem(switcher.identityKeyOf('itservices'), JSON.stringify({ role: 'VP of Retail' }));
    render(
      <MemoryRouter>
        <rbac.RoleProvider>
          <CompanyMenu />
        </rbac.RoleProvider>
      </MemoryRouter>,
    );
    const trigger = screen.getByRole('button', { name: /Company: Harbourline Hospitality Group/ });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const items = await screen.findAllByRole('menuitemradio');
    expect(items.map((i) => within(i).getAllByText(/./)[0].textContent)).toEqual(COMPANY_PACKS.map((id) => DEMO_PACKS[id].label));
    expect(items.map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);

    fireEvent.click(items[2]);
    expect(localStorage.getItem(COMPANY_STORAGE_KEY)).toBe('itservices');
    expect(localStorage.getItem('marcomm-scope')).toBeNull();
    expect(localStorage.getItem('marcomm-user')).toBeNull();
    expect(localStorage.getItem('marcomm-role')).toBe('VP of Retail');
    expect(assign).toHaveBeenCalledWith(switcher.appUrl(rbac.homeRouteOf('VP of Retail')));
  }, 60_000);

  it('is on the sign-in page too, and reloads there', async () => {
    const { LoginPicker, rbac, switcher, TooltipProvider } = await loadAs('cpg', 'CMO');
    const assign = vi.spyOn(switcher.pageNavigation, 'assign').mockImplementation(() => undefined);
    render(
      <MemoryRouter>
        <rbac.RoleProvider>
          <TooltipProvider>
            <LoginPicker />
          </TooltipProvider>
        </rbac.RoleProvider>
      </MemoryRouter>,
    );
    const trigger = screen.getByRole('button', { name: /Company: Meridian Consumer Group/ });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const items = await screen.findAllByRole('menuitemradio');
    fireEvent.click(items[1]);
    expect(localStorage.getItem(COMPANY_STORAGE_KEY)).toBe('hospitality');
    /* Nobody has signed in on Harbourline, so its picker opens. */
    expect(localStorage.getItem('marcomm-role')).toBeNull();
    expect(assign).toHaveBeenCalledWith(switcher.appUrl('/login'));
  }, 60_000);
});
