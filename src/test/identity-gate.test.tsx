/**
 * LOGIN-003 and ACCESS-001: no page without a chosen person, and "View as" only for the
 * Platform Admin, read only, with a reason in the audit trail.
 */
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { RequireIdentity } from '@/components/marcomm/RequireIdentity';
import { ReadOnlyViewError, loginUrlFor, safeNext, viewedAsDetail } from '@/lib/viewAs';
import { ViewAsButton } from '@/components/access/ViewAs';
import { RoleProvider, hasSavedIdentity, useRole, type AppRole } from '@/lib/rbac';
import { useAuditRecords, useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

afterEach(() => localStorage.clear());

function Where() {
  const { pathname, search } = useLocation();
  return <div data-testid="where">{`${pathname}${search}`}</div>;
}

function gated(path: string) {
  return render(
    <RoleProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<Where />} />
          <Route path="*" element={<RequireIdentity><div>page</div></RequireIdentity>} />
        </Routes>
      </MemoryRouter>
    </RoleProvider>,
  );
}

describe('LOGIN-003: every page needs a chosen identity', () => {
  it('sends a link opened with no identity to the picker, keeping the page asked for', () => {
    gated('/content/CNT-024');
    expect(screen.queryByText('page')).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('/login?next=%2Fcontent%2FCNT-024');
  });

  it('lets a signed-in person through', () => {
    localStorage.setItem('marcomm-role', 'Content Manager');
    gated('/content/CNT-024');
    expect(screen.getByText('page')).toBeTruthy();
  });

  it('treats unreadable storage as no identity', () => {
    const broken = { getItem: () => { throw new Error('blocked'); } };
    expect(hasSavedIdentity(broken)).toBe(false);
    expect(hasSavedIdentity({ getItem: () => 'not a role' })).toBe(false);
    expect(hasSavedIdentity({ getItem: () => 'CMO' })).toBe(true);
  });

  it('never reports the CMO before a sign-in', () => {
    const { result } = renderHook(() => useRole(), { wrapper: ({ children }) => <RoleProvider>{children}</RoleProvider> });
    expect(result.current.signedIn).toBe(false);
    expect(result.current.role).not.toBe('CMO');
  });

  it('returns only to pages inside the app', () => {
    expect(safeNext('/content/CNT-024', '/dashboard')).toBe('/content/CNT-024');
    for (const bad of [null, '', 'https://example.com', '//evil.test', '/\\evil', '/login?next=/x', '/']) {
      expect(safeNext(bad, '/dashboard')).toBe('/dashboard');
    }
    expect(loginUrlFor('/')).toBe('/login');
    expect(loginUrlFor('/admin?tab=users')).toBe('/login?next=%2Fadmin%3Ftab%3Dusers');
  });
});

function withStore(role: AppRole) {
  localStorage.setItem('marcomm-role', role);
  return ({ children }: { children: ReactNode }) => (
    <RoleProvider>
      <DataProvider>
        <MemoryRouter>{children}</MemoryRouter>
      </DataProvider>
    </RoleProvider>
  );
}

describe('ACCESS-001: View as, read only', () => {
  it('is refused to every role but the Platform Admin, at the function as well as the button', () => {
    const wrapper = withStore('Regional Marketing Lead' as AppRole);
    const { result } = renderHook(() => useRole(), { wrapper });
    let opened = true;
    act(() => {
      opened = result.current.startViewAs({ role: 'CMO' }, 'curious');
    });
    expect(opened).toBe(false);
    expect(result.current.role).not.toBe('CMO');
    expect(result.current.viewingAs).toBeNull();

    render(<ViewAsButton person={{ id: 'STK-001', role: 'CMO', name: 'Chief Marketing Officer' }} />, { wrapper });
    expect(screen.queryByRole('button', { name: /View as/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Sign in as/ })).toBeNull();
  });

  it('needs a reason, blocks every write while open, and returns to the admin on exit', () => {
    const wrapper = withStore('Platform Admin');
    const { result } = renderHook(
      () => ({ role: useRole(), campaigns: useCollection<{ id: string; name: string }>('campaigns', [{ id: 'C1', name: 'a' }]) }),
      { wrapper },
    );
    act(() => {
      expect(result.current.role.startViewAs({ role: 'CMO' }, '   ')).toBe(false);
    });
    act(() => {
      expect(result.current.role.startViewAs({ role: 'CMO' }, 'Checking the CMO budget view')).toBe(true);
    });
    expect(result.current.role.role).toBe('CMO');
    expect(result.current.role.viewingAs?.reason).toBe('Checking the CMO budget view');
    expect(() => result.current.campaigns.updateIn('C1', { name: 'b' })).toThrow(ReadOnlyViewError);
    expect(() => result.current.campaigns.createIn({ name: 'x' })).toThrow(ReadOnlyViewError);
    expect(() => result.current.campaigns.removeFrom('C1')).toThrow(ReadOnlyViewError);
    expect(result.current.campaigns.records[0].name).toBe('a');

    act(() => result.current.role.exitViewAs());
    expect(result.current.role.role).toBe('Platform Admin');
    expect(result.current.role.viewingAs).toBeNull();
    act(() => result.current.campaigns.updateIn('C1', { name: 'b' }));
    expect(result.current.campaigns.records[0].name).toBe('b');
  });

  it('writes the audit entry under the admin, from the dialog', () => {
    const wrapper = withStore('Platform Admin');
    function Probe() {
      const audit = useAuditRecords();
      const { role, viewingAs } = useRole();
      return (
        <>
          <ViewAsButton person={{ id: 'STK-LEGAL', role: 'Legal/Compliance Reviewer', name: 'Claims Counsel' }} />
          <output data-testid="role">{role}</output>
          <output data-testid="bar">{viewingAs ? viewingAs.name : ''}</output>
          <output data-testid="audit">{JSON.stringify(audit.map((a) => [a.action, a.actorStakeholderId, a.detail]))}</output>
        </>
      );
    }
    render(<Probe />, { wrapper });
    const adminId = JSON.parse(screen.getByTestId('audit').textContent ?? '[]');
    expect(adminId).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /View as Claims Counsel/ }));
    fireEvent.click(screen.getByRole('button', { name: 'View as Claims Counsel' }));
    /* No reason: refused, still the admin. */
    expect(screen.getByTestId('role').textContent).toBe('Platform Admin');
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Legal asked for a check' } });
    fireEvent.click(screen.getByRole('button', { name: 'View as Claims Counsel' }));
    expect(screen.getByTestId('role').textContent).toBe('Legal/Compliance Reviewer');
    const [entry] = JSON.parse(screen.getByTestId('audit').textContent ?? '[]') as string[][];
    expect(entry[0]).toBe('access.viewed_as');
    expect(entry[1]).not.toBe('STK-LEGAL');
    expect(entry[2]).toMatch(/^Viewed as Claims Counsel by .+ on .+: Legal asked for a check$/);
    /* Saved, not only held in memory: it survives a reload. */
    const saved = Object.keys(localStorage).filter((k) => k.startsWith('marcomm-store')).map((k) => localStorage.getItem(k) ?? '');
    expect(saved.some((v) => v.includes('access.viewed_as'))).toBe(true);
  });

  it('words the audit line as the fix list does', () => {
    expect(viewedAsDetail('Claims Counsel', 'Marketing Technology Admin, Meridian', ' why ', '2026-10-31')).toBe(
      'Viewed as Claims Counsel by Marketing Technology Admin, Meridian on Oct 31, 2026: why',
    );
  });
});
