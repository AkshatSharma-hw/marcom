/**
 * The embedded build: MarCom framed by a host platform (VITE_IS_MENU_VISIBLE=false).
 *
 * The host supplies navigation, search, the assistant and notifications, so MarCom
 * draws no sidebar and no top bar. The scope filters went with the top bar, and the
 * host has nothing to replace them, which left an embedded user able to change scope
 * only by editing the URL (UI design guidelines, code mismatch 1). A slim bar of the
 * four filters now stays. These tests hold both halves: the chrome is gone, and the
 * filters are not.
 *
 * The switch is read once when its module loads, so each mode imports the app fresh
 * with the env var stubbed, as the route sweeps do for the demo pack.
 */

import type { ComponentType } from 'react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { installDomStubs } from './sweep/harness';

async function loadAppWithMenu(visible: boolean): Promise<ComponentType> {
  vi.stubEnv('VITE_DEMO_PACK', 'default');
  vi.stubEnv('VITE_IS_MENU_VISIBLE', visible ? 'true' : 'false');
  vi.resetModules();
  const { default: App } = await import('@/App');
  return App as ComponentType;
}

async function mount(App: ComponentType, path: string): Promise<void> {
  localStorage.clear();
  localStorage.setItem('marcomm-role', 'CMO');
  window.history.pushState({}, '', `/marcomm${path}`);
  render(<App />);
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const loading = document.querySelector('[data-testid="page-skeleton"], [aria-busy="true"]') !== null;
    if (!loading && document.querySelector('main h1') !== null) break;
  }
}

const SCOPE_FILTERS = ['Brand scope', 'Business unit scope', 'Region scope', 'Language scope'];

describe('embedded in a host platform', () => {
  let App: ComponentType;

  beforeAll(async () => {
    installDomStubs();
    App = await loadAppWithMenu(false);
  }, 60_000);

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('draws no sidebar, no top bar and no help rail', async () => {
    await mount(App, '/campaigns');
    expect(screen.getByRole('heading', { level: 1, name: 'Campaigns' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.querySelector('header')).toBeNull();
    expect(screen.queryByRole('button', { name: /Signed in as/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open navigation menu' })).toBeNull();
  }, 60_000);

  it('still offers the four scope filters, in a bar of their own', async () => {
    await mount(App, '/campaigns');
    const bar = screen.getByRole('group', { name: 'Scope filters' });
    for (const name of SCOPE_FILTERS) {
      expect(within(bar).getByRole('combobox', { name })).toBeInTheDocument();
    }
    // The filters and nothing else: search, the assistant and the bell are the host's.
    expect(within(bar).getAllByRole('combobox')).toHaveLength(SCOPE_FILTERS.length);
    expect(within(bar).queryByRole('button', { name: /Notifications/ })).toBeNull();
  }, 60_000);

  it('keeps the bar on every page, since every page reads the scope', async () => {
    for (const path of ['/dashboard', '/content', '/budget']) {
      await mount(App, path);
      expect(screen.getByTestId('embedded-scope-bar'), path).toBeInTheDocument();
      cleanup();
    }
  }, 120_000);
});

describe('standalone, with its own chrome', () => {
  let App: ComponentType;

  beforeAll(async () => {
    installDomStubs();
    App = await loadAppWithMenu(true);
  }, 60_000);

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('draws the top bar and does not add a second set of scope filters', async () => {
    await mount(App, '/campaigns');
    expect(document.querySelector('header')).not.toBeNull();
    expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('embedded-scope-bar')).toBeNull();
  }, 60_000);
});
