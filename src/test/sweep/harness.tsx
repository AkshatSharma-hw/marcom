/**
 * The route sweep (SC-04). Mounts the real app, shell and all, at one route as one
 * person and reads what reached the page, tab by tab.
 *
 * The pack is chosen at build time, so each sweep file stubs the env var and imports
 * the app fresh. Everything from `@/` is therefore imported dynamically here.
 */

import type { ComponentType } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { vi } from 'vitest';

import type { DemoPackId } from '@/lib/demoPack';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

export function installDomStubs(): void {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    }),
  });
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  window.print = () => {};
  /* Charts draw nothing in jsdom, and their tick text is not the leak being looked for. */
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
}

export async function loadApp(pack: DemoPackId) {
  vi.stubEnv('VITE_DEMO_PACK', pack);
  vi.resetModules();
  const [{ default: App }, rbac, seed, access, users, enterprise] = await Promise.all([
    import('@/App'),
    import('@/lib/rbac'),
    import('@/data/seed'),
    import('@/data/enterprise/access'),
    import('@/data/enterprise/accessUsers'),
    import('@/data/enterprise'),
  ]);
  return { App: App as ComponentType, rbac, seed, access, users, enterprise };
}

const settle = async (ms = 0): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};

const bodyText = (): string => document.body.textContent ?? '';

const stillLoading = (): boolean => document.querySelector('[data-testid="page-skeleton"], [aria-busy="true"]') !== null;

/**
 * Waits out lazy routes and the page's first effects, then says whether it got there.
 *
 * A first visit to a lazy route takes seconds in jsdom. Reading the page before then
 * finds only the shell, so a leak check would pass without having seen the page.
 */
async function waitForPage(): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    await settle(20);
    if (!stillLoading() && document.querySelector('main') !== null) break;
  }
  if (stillLoading()) throw new Error(`Still loading after 30s: ${window.location.pathname}`);
  await settle(0);
  await settle(0);
}

export interface Mounted {
  /** Page text with each tab opened, keyed by the tab's label. */
  texts: { tab: string; text: string }[];
  crashed: boolean;
  /** Every button that exports, on any tab. FR-X4.01 says a denied role has none. */
  exportButtons: string[];
}

const crashedNow = (): boolean => bodyText().includes('Something went wrong');

const exportButtonsNow = (): string[] =>
  [...document.querySelectorAll('button')].map((b) => b.textContent ?? '').filter((label) => /^\s*export/i.test(label));

const mainTabs = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>('main [role="tab"]')].filter((tab) => tab.getAttribute('aria-disabled') !== 'true');

/** Mount `path`, then open every tab it has, one level deep plus any tabs a tab reveals. */
export async function mountRoute(App: ComponentType, path: string, openTabs = true): Promise<Mounted> {
  window.history.pushState({}, '', `/marcomm${path}`);
  render(<App />);
  await waitForPage();
  const texts = [{ tab: '(first)', text: bodyText() }];
  let crashed = crashedNow();
  const exportButtons = exportButtonsNow();
  if (openTabs) {
    const seen = new Set<string>();
    for (let pass = 0; pass < 40; pass += 1) {
      const next = mainTabs().find((tab) => !seen.has(tab.textContent ?? '') && tab.getAttribute('aria-selected') !== 'true');
      if (!next) break;
      const label = next.textContent ?? '';
      seen.add(label);
      fireEvent.mouseDown(next, { button: 0 });
      fireEvent.click(next);
      await settle(0);
      await settle(0);
      texts.push({ tab: label, text: bodyText() });
      crashed = crashed || crashedNow();
      exportButtons.push(...exportButtonsNow());
    }
  }
  cleanup();
  return { texts, crashed, exportButtons };
}

export interface Offence {
  route: string;
  tab: string;
  name: string;
  context: string;
}

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whole-word and case-sensitive, so "Volt" does not fire on "voltage". The person's own
 * names and the organisation's are blanked first: the org name is on every screen, and
 * in two packs it contains the master brand's name.
 */
export function findLeaks(text: string, forbidden: readonly string[], allowed: readonly string[]): { name: string; context: string }[] {
  /* Longest first, so an allowed "Kestrel Compute" cannot hide a forbidden "Kestrel". */
  let rest = text;
  for (const name of [...allowed].sort((a, b) => b.length - a.length)) {
    rest = rest.split(name).join(' ');
  }
  const leaks: { name: string; context: string }[] = [];
  for (const name of forbidden) {
    const match = new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, 'u').exec(rest);
    if (match) leaks.push({ name, context: rest.slice(Math.max(0, match.index - 60), match.index + name.length + 40) });
  }
  return leaks;
}
