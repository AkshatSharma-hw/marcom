/**
 * One page, mounted as one person of the organizational structure, with rows already in
 * the store. The pack is the default one: the rules themselves are proved on all four.
 */

import type { ComponentType, ReactElement } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import type { AppRole } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { DataProvider } from '@/store/DataProvider';

export function installPageStubs(): void {
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
}

/** Replaces one collection in the store, before a page reads it. */
export function storeRows(collectionId: string, rows: readonly object[]): void {
  const key = `marcomm-store:${activeDemoPackId()}`;
  const stored = JSON.parse(localStorage.getItem(key) ?? 'null') ?? { __v: 'v1', data: {}, audit: [] };
  stored.data[collectionId] = rows;
  localStorage.setItem(key, JSON.stringify(stored));
}

export function storedRows<T>(collectionId: string): T[] {
  const stored = JSON.parse(localStorage.getItem(`marcomm-store:${activeDemoPackId()}`) ?? 'null');
  return (stored?.data?.[collectionId] ?? []) as T[];
}

export function mountPage(Page: ComponentType, path: string, role: AppRole, extra?: ReactElement) {
  localStorage.setItem('marcomm-role', role);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>
              <Page />
              {extra}
            </TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>,
  );
}
