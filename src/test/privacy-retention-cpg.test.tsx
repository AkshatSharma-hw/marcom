/**
 * PRIV-002 on Meridian. A retention run deletes consumer records for good, so only the
 * DPO (Claims Counsel, Enterprise Legal) starts it, behind a preview with the counts.
 * The Campaign Manager and the Marketing Technology Admin read the run log and the
 * owner line. After a run the Platform Admin and the Head of Brand get a bell item
 * that agrees with the run log.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DPO_ROLE, PRIVACY_COLLECTIONS, RETENTION_NOTHING_DUE, getPrivacySeed, retentionPreview, startRetentionRun,
  type RetentionRun,
} from '@/data/enterprise/privacy';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import type { AppRole } from '@/lib/rbac';
import PrivacyPage from '@/pages/PrivacyPage';
import { useCollection } from '@/store/DataStore';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getPrivacySeed(PACK);
const person = (name: string) => db.stakeholders.find((s) => s.name === name)!;
const OWNER_LINE = 'Retention runs are started by Claims Counsel, Enterprise Legal';

const view = {} as { runs: RetentionRun[]; notifications: Notification[] };
function Probe() {
  view.runs = useCollection<RetentionRun>(PRIVACY_COLLECTIONS.retentionRuns, seed.retentionRuns).records;
  view.notifications = useCollection<Notification>('notifications', db.notifications).records;
  return null;
}

const mount = (role: AppRole) => mountPage(PrivacyPage, '/privacy?tab=retention', role, <Probe />);

describe('PRIV-002: who runs retention on Meridian', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('runs on Meridian, where the DPO is Claims Counsel', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(person('Claims Counsel, Enterprise Legal').role).toBe(DPO_ROLE);
  });

  it('refuses the Campaign Manager and the Marketing Technology Admin in the rule, with the owner line', () => {
    for (const name of ['Campaign Manager, Meridian Marketing', 'Marketing Technology Admin, Meridian']) {
      const start = startRetentionRun({
        role: person(name).role as AppRole, records: seed.retentionRecords, policies: seed.policies, nowMs: DEMO_NOW_MS,
        ranAt: '2026-10-31T23:59:00Z', ranBy: name, stakeholders: db.stakeholders,
      });
      expect(start, name).toEqual({ ok: false, reason: `${OWNER_LINE}.` });
    }
  });

  it('shows the Campaign Manager and the Marketing Technology Admin the owner line and no button', () => {
    for (const role of ['Campaign Manager', 'Platform Admin'] as AppRole[]) {
      mount(role);
      expect(screen.queryByRole('button', { name: 'Run retention job' }), role).toBeNull();
      expect(screen.getByText(OWNER_LINE)).toBeInTheDocument();
      cleanup();
    }
  });

  it('lets Claims Counsel run it behind a preview; the run log and the bell items agree; a second run is held back', () => {
    const preview = retentionPreview(seed.retentionRecords, seed.policies, DEMO_NOW_MS);
    expect(preview.deleted + preview.anonymised).toBeGreaterThan(0);

    mount(DPO_ROLE);
    fireEvent.click(screen.getByRole('button', { name: 'Run retention job' }));
    const dialog = screen.getByTestId('decision-confirm');
    expect(dialog).toHaveTextContent(
      `This run deletes ${preview.deleted} and anonymises ${preview.anonymised} records past retention (${preview.scanned} scanned). This cannot be undone. Run now?`,
    );
    expect(view.runs).toHaveLength(seed.retentionRuns.length);
    fireEvent.change(within(dialog).getByLabelText(/Note/), { target: { value: 'Quarterly sweep' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run' }));

    expect(view.runs).toHaveLength(seed.retentionRuns.length + 1);
    const run = view.runs.find((r) => !seed.retentionRuns.some((s) => s.id === r.id))!;
    expect(run).toMatchObject({ ranBy: 'Claims Counsel, Enterprise Legal', note: 'Quarterly sweep', scanned: preview.scanned, deleted: preview.deleted, anonymised: preview.anonymised });
    const runRow = screen.getAllByTestId('privacy-retention-runs-row').find((r) => r.getAttribute('data-row-id') === run.id)!;
    expect(runRow).toHaveTextContent('Claims Counsel, Enterprise Legal');
    /* XC-004: the note is on the run in the log, and quoted in the notice. */
    expect(runRow).toHaveTextContent('Quarterly sweep');

    const notices = view.notifications.filter((n) => n.id.startsWith(`NTF-RRN-${run.id}-`));
    const removed = run.deleted + run.anonymised;
    const message = `Retention run ${run.id} by Claims Counsel, Enterprise Legal removed ${removed} records (${run.deleted} deleted, ${run.anonymised} anonymised) on Oct 31, 2026. Note: Quarterly sweep`;
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual(
      [person('Marketing Technology Admin, Meridian').id, person('Head of Brand, Meridian').id].sort(),
    );
    for (const n of notices) expect(n.message).toBe(message);

    fireEvent.click(screen.getByRole('button', { name: 'Run retention job' }));
    const second = screen.getByTestId('decision-confirm');
    expect(second).toHaveTextContent(RETENTION_NOTHING_DUE);
    expect(within(second).getByRole('button', { name: 'Run' })).toBeDisabled();
  });
});
