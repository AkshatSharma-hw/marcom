/**
 * Labels for data that comes in from outside tools: the registry holds together,
 * every feed is labelled on a page and every fed module carries the strip, the label
 * and strip show the tool, what comes in and where, and Integrations lists them all.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ExternalDataLabel, ExternalSourcesStrip } from '@/components/marcomm/ExternalData';
import {
  EXTERNAL_TOOLS, INBOUND_FEEDS, MODULE_IDS, MODULES,
  feedProblems, feedsByTool, feedsOfModule, modulesWithoutFeeds, packFeeds,
} from '@/data/enterprise/externalSources';
import { NAV_KEYS } from '@/lib/rbac';
import IntegrationsPage from '@/pages/IntegrationsPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

const SRC = join(process.cwd(), 'src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sourceFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

const SOURCE = sourceFiles(SRC).map((path) => ({ path, text: readFileSync(path, 'utf8') }));
const PAGES = SOURCE.filter((f) => f.path.includes(`${join('src', 'pages')}`));

beforeAll(() => installPageStubs());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('registry', () => {
  it('holds together', () => {
    expect(feedProblems()).toEqual([]);
  });

  it('names a known module and nav key for every module', () => {
    for (const id of MODULE_IDS) {
      expect(MODULES[id].id).toBe(id);
      expect(NAV_KEYS as readonly string[]).toContain(MODULES[id].navKey);
    }
  });

  it('lists only tools some feed uses', () => {
    const used = new Set<string>(INBOUND_FEEDS.map((f) => f.tool));
    expect(Object.keys(EXTERNAL_TOOLS).filter((t) => !used.has(t))).toEqual([]);
  });

  it('links a seeded connector only where the X7 registry has one', () => {
    const linked = Object.values(EXTERNAL_TOOLS).filter((t) => t.connectorId).map((t) => t.connectorId);
    expect(new Set(linked).size).toBe(linked.length);
  });
});

describe.each(MODULE_IDS.filter((m) => feedsOfModule(m).length > 0))('%s on its page', (module) => {
  it('carries the strip under its page header', () => {
    const marker = `<ExternalSourcesStrip module="${module}"`;
    expect(PAGES.filter((f) => f.text.includes(marker)).map((f) => f.path)).not.toEqual([]);
  });

  it.each(feedsOfModule(module).map((f) => f.id))('labels %s where it shows', (feedId) => {
    /* As a prop, or as a value in a file that renders labels from a map. */
    const placed = SOURCE.filter(
      (f) =>
        !f.path.endsWith('IncomingTab.tsx') &&
        (f.text.includes(`feed="${feedId}"`) ||
          (f.text.includes('<ExternalDataLabel') && (f.text.includes(`"${feedId}"`) || f.text.includes(`'${feedId}'`)))),
    );
    expect(placed.map((f) => f.path)).not.toEqual([]);
  });
});

describe('modules with no outside data', () => {
  it('carry no strip, so the strip never says a page is fed when it is not', () => {
    for (const module of modulesWithoutFeeds()) {
      const marker = `<ExternalSourcesStrip module="${module}"`;
      expect(PAGES.some((f) => f.text.includes(marker))).toBe(false);
    }
  });
});

describe('ExternalDataLabel', () => {
  it('names the tool and what comes in, and opens the details', () => {
    render(<ExternalDataLabel feed="x8-sap-spend" />);
    const chip = screen.getByTestId('external-data-label');
    expect(chip).toHaveTextContent('From SAP');
    expect(chip).toHaveTextContent('Purchase orders (committed spend), Actual spend by budget line');
    fireEvent.click(chip);
    const details = screen.getByRole('dialog');
    expect(details).toHaveTextContent('Comes in from SAP');
    expect(details).toHaveTextContent('Shown in: Spend tracking, Forecast');
    expect(details).toHaveTextContent('Connector CON-009, Finance actuals: healthy');
    expect(details).not.toHaveTextContent('Last successful sync');
    expect(details).toHaveTextContent('Requirement FR-X8.05');
    expect(details).toHaveTextContent('Nothing is fetched from SAP');
  });

  it('shows a failing connector with its last successful sync and error', () => {
    render(<ExternalDataLabel feed="x7-storefront" compact />);
    fireEvent.click(screen.getByTestId('external-data-label'));
    const details = screen.getByRole('dialog');
    expect(details).toHaveTextContent('Connector CON-003, Commerce orders: failed');
    expect(details).toHaveTextContent(/Last successful sync .+ UTC\./);
    expect(details).toHaveTextContent('Authentication expired on the storefront API.');
  });

  it('keeps the data in the details when compact', () => {
    render(<ExternalDataLabel feed="x8-planning-revenue" compact />);
    const chip = screen.getByTestId('external-data-label');
    expect(chip).toHaveTextContent('From Planning tool');
    expect(chip).not.toHaveTextContent('Revenue plan');
    fireEvent.click(chip);
    expect(screen.getByRole('dialog')).toHaveTextContent('Revenue plan the total budget is set against');
    expect(screen.getByRole('dialog')).toHaveTextContent('No connector for this tool is set up in Integrations yet.');
  });
});

describe('ExternalSourcesStrip', () => {
  it('lists one row per tool with what comes in and where, and hides on request', () => {
    render(<ExternalSourcesStrip module="X8" />);
    const strip = screen.getByTestId('external-sources-strip');
    const groups = feedsByTool('X8');
    expect(within(strip).getAllByTestId('external-sources-tool')).toHaveLength(groups.length);
    expect(strip).toHaveTextContent('Purchase orders (committed spend)');
    expect(strip).toHaveTextContent('shown in Spend tracking, Forecast');
    fireEvent.click(within(strip).getByRole('button', { name: /Hide/ }));
    expect(strip).not.toHaveTextContent('shown in Spend tracking');
    expect(within(strip).getAllByTestId('external-sources-tool')).toHaveLength(groups.length);
    expect(localStorage.getItem('marcomm-external-strip')).toBe('closed');
  });

  it('renders nothing for a module no outside tool feeds', () => {
    const [none] = modulesWithoutFeeds();
    if (!none) return;
    const { container } = render(<ExternalSourcesStrip module={none} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('Integrations, Incoming data', () => {
  it('lists every feed with its module, tool, data and where it shows', () => {
    mountPage(IntegrationsPage, '/integrations?tab=incoming', 'Platform Admin');
    const tab = screen.getByRole('tabpanel');
    /* ACC-001: a feed reaches only the companies it names, so the count is the running company's. */
    expect(tab).toHaveTextContent(`${packFeeds().length} feeds from`);
    expect(packFeeds().length).toBeLessThan(INBOUND_FEEDS.length);
    expect(within(tab).getAllByTestId('external-data-label').length).toBeGreaterThan(0);
    expect(tab).toHaveTextContent('X8 Budget Governance');
  });
});
