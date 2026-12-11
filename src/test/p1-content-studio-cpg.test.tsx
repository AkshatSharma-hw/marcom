/**
 * P1/P2 wave, Content studio on Meridian (cpg): CONT-003 brand policy set, CONT-004 agency
 * submit, CONT-005 approval route and rework text, CONT-006 PR roles read press statements,
 * CONT-007 localization targets and source, CONT-008 type and classification, CONT-009
 * quality review shows its checks.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

import { GuardedPage } from '@/components/layout/AppLayout';
import { contentTypeShort } from '@/components/content/contentFormats';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getPackDB } from '@/data/seed';
import { blockerFor, blockerSummary } from '@/data/selectors/blockerSelectors';
import type { AIReview, AppRole, Approval, Content, ContentVersion, Notification, SeedDB } from '@/data/types';
import { localizationTargets, MACHINE_TRANSCREATION_LABEL, targetLocaleName } from '@/lib/contentLocalization';
import { contentRoute, nextContentStage, stageApprover, stageWithHolder } from '@/lib/contentRoute';
import { agencySubmitState } from '@/lib/contentSubmit';
import { activeDemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { reviewPoliciesFor } from '@/lib/policySet';
import { canOpenContentItem, pressStatementReaders } from '@/lib/pressAccess';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { routablePeople } from '@/data/enterprise/access';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import ContentDetail from '@/pages/ContentDetail';
import ContentList from '@/pages/ContentList';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

const PACK = 'cpg';
const db = getPackDB(PACK);
const content = (id: string) => db.contents.find((c) => c.id === id) as Content;
const brand = (id: string) => db.brands.find((b) => b.id === id) as SeedDB['brands'][number];
const rows = <T,>(collection: string, seed: readonly T[]): T[] =>
  storedRows<T>(collection).length ? storedRows<T>(collection) : [...seed];
const contentNow = (id: string) => rows<Content>('contents', db.contents).find((c) => c.id === id) as Content;
const SPARKLE = 'BRD-001';
const GLOW = 'BRD-002';
const SILK = 'BRD-005';

function mountContent(id: string, role: AppRole, userId?: string, guarded = false) {
  localStorage.setItem('marcomm-role', role);
  if (userId) localStorage.setItem('marcomm-user', userId);
  return render(
    <MemoryRouter initialEntries={[`/content/${id}`]}>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>
              <Routes>
                {guarded ? (
                  <Route element={<GuardedPage />}>
                    <Route path="/content/:id" element={<ContentDetail />} />
                  </Route>
                ) : (
                  <Route path="/content/:id" element={<ContentDetail />} />
                )}
              </Routes>
            </TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CONT-003: the brand check applies the brand policy set', () => {
  it('scopes "Cosmetic claims: skin and hair" to Glow Pure and Silk Hair', () => {
    expect(activeDemoPackId()).toBe(PACK);
    const cosmetic = db.policies.find((p) => p.name === 'Cosmetic claims: skin and hair');
    expect(cosmetic?.brandIds).toEqual([GLOW, SILK]);
    const ids = (brandId: string) => reviewPoliciesFor(brand(brandId), db.policies).map((p) => p.id);
    expect(ids(SPARKLE)).not.toContain('POL-005');
    expect(ids(SPARKLE)).toEqual(expect.arrayContaining(['POL-001', 'POL-003', 'POL-004']));
    expect(ids(GLOW)).toContain('POL-005');
    expect(ids(SILK)).toContain('POL-005');
  });

  it('running the check on CNT-024 records no cosmetic-claims finding', () => {
    mountContent('CNT-024', 'Content Manager');
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /Run brand & compliance check/ }));
    });
    const review = storedRows<AIReview>('aiReviews').find((r) => r.subjectId === 'CNT-024' && r.subjectVersionId === 'CV-033');
    expect(review).toBeDefined();
    expect(review?.findings.some((f) => f.policyId === 'POL-005')).toBe(false);
    /* Not sent to rework for a cosmetics rule. */
    expect(contentNow('CNT-024').status === 'Rework' && review?.findings.some((f) => f.policyId === 'POL-005')).toBe(false);
  });
});

describe('CONT-004: the agency submits an assigned draft', () => {
  it('shows Submit only to the Agency User on an assigned draft', () => {
    expect(agencySubmitState('Agency User', { status: 'Draft' }, true)).toEqual({ show: true, block: null });
    expect(agencySubmitState('Agency User', { status: 'Published' }, true).block).toMatch(/Only a draft or an item in rework/);
    expect(agencySubmitState('Agency User', { status: 'Draft' }, false).show).toBe(false);
    expect(agencySubmitState('Content Manager', { status: 'Draft' }, true).show).toBe(false);
  });

  it('as Account Director, Submit on CNT-004 moves it to In Review and the Content Lead is told', () => {
    mountContent('CNT-004', 'Agency User', 'STK-010');
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    expect(contentNow('CNT-004').status).toBe('In Review');
    const bell = storedRows<Notification>('notifications').filter((n) => n.subjectId === 'CNT-004' && n.id.startsWith('NTF-agency-submit-'));
    const lead = bell.find((n) => n.recipientStakeholderId === 'STK-002');
    expect(lead?.message).toBe("Saltmarsh Creative submitted V1 of 'Glow Pure serum launch email' for review");
    /* The campaign owner (Campaign Manager) is told too. */
    expect(bell.map((n) => n.recipientStakeholderId).sort()).toEqual(['STK-002', 'STK-007']);
  });
});

describe('CONT-005: the approval route and the status text', () => {
  const route = (id: string) =>
    contentRoute(content(id), db.contentVersions.find((v) => v.id === content(id).currentVersionId)?.body ?? '', db.workflows, db.workflowStages);

  it('a price promotion passes Claims review before the brand approval; other copy does not', () => {
    expect(route('CNT-024').map((s) => s.name)).toEqual(['Brand AI gate', 'Peer/editor review', 'Claims review', 'Brand approval']);
    expect(route('CNT-017').map((s) => s.name)).toEqual(['Brand AI gate', 'Peer/editor review', 'Brand approval']);
    const next = nextContentStage(route('CNT-024'), 'WFS-002');
    const counsel = next && stageApprover(next, SPARKLE, routablePeople(PACK), 'STK-007');
    expect(next && stageWithHolder(next, counsel?.name)).toBe('Claims review (Claims Counsel)');
  });

  it('approving CNT-024 at peer review opens Claims review with Claims Counsel and keeps it In Review', () => {
    mountPage(ApprovalsInbox, '/approvals', 'Content Manager');
    fireEvent.click(screen.getAllByRole('button', { name: /^Approve: December price-off shelf talker/ })[0]);
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Approve' }));
    const approvals = storedRows<Approval>('approvals');
    expect(approvals.find((a) => a.id === 'APR-025')?.status).toBe('Approved');
    const claims = approvals.find((a) => a.subjectId === 'CNT-024' && a.workflowStageId === 'WFS-030');
    expect(claims).toMatchObject({ approverStakeholderId: 'STK-003', status: 'Requested' });
    expect(contentNow('CNT-024').status).toBe('In Review');
  });

  it('a reworked item reads "returned for rework · <date>", not the reviewer who asked for changes', () => {
    const live: SeedDB = {
      ...db,
      contents: db.contents.map((c) => (c.id === 'CNT-024' ? { ...c, status: 'Rework' } : c)),
      approvals: db.approvals.map((a) => (a.id === 'APR-025' ? { ...a, status: 'Changes Requested' } : a)),
    };
    const blocker = blockerFor(live, 'Content', 'CNT-024', 'Rework');
    expect(blocker?.approvalId).toBeUndefined();
    expect(blockerSummary(blocker!)).toBe(`returned for rework · ${fmtDate(content('CNT-024').updatedAt)}`);
  });
});

describe('CONT-006: PR roles open press statements', () => {
  it('the press rule: PR roles read, the commercial roles do not', () => {
    const PR = 'PR Lead / Corporate Communications Manager' as AppRole;
    expect(canOpenContentItem(PR, 'PR')).toBe(true);
    expect(canOpenContentItem(PR, 'email')).toBe(false);
    for (const role of ['Sales Executive', 'Account Executive', 'Customer Success Manager', 'Field and Store Team', 'Finance Analyst'] as AppRole[]) {
      expect(canOpenContentItem(role, 'PR')).toBe(false);
    }
    expect(pressStatementReaders()).toContain(PR);
  });

  it('as PR Lead, Brazil, /content/CNT-026 opens read only', () => {
    const prLead = routablePeople(PACK).find((p) => p.name === 'PR Lead, Brazil');
    mountContent('CNT-026', 'PR Lead / Corporate Communications Manager' as AppRole, prLead?.id, true);
    expect(screen.queryByText('This area is restricted')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Hearth Tea statement on label questions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Generate draft with AI/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Run brand & compliance check/ })).toBeDisabled();
  });

  it('as Sales Executive, a press statement is restricted and the screen does not list the role', () => {
    mountContent('CNT-026', 'Sales Executive', undefined, true);
    expect(screen.getByText('This area is restricted')).toBeInTheDocument();
    /* XC-017: the screen names the people who hold the page; CONT-006 makes them the PR people. */
    const holders = screen.getByText(/People with access:/).textContent?.split('People with access:')[1] ?? '';
    expect(holders).toMatch(/PR Lead/);
    expect(holders).not.toContain('Sales Executive');
  });
});

describe('CONT-007: localization uses market languages and the approved copy', () => {
  it('offers the market languages, without the item\'s own', () => {
    expect(localizationTargets(db.regions, 'en-GB')).toEqual(['en-IN', 'hi-IN', 'en-US', 'pt-BR']);
    expect(localizationTargets(db.regions)).toEqual(['en-IN', 'hi-IN', 'en-GB', 'en-US', 'pt-BR']);
    expect(targetLocaleName('pt-BR')).toBe('Portuguese (Brazil)');
  });

  it('the dialog lists pt-BR; a hi-IN request carries V1 with no bracket prefix and the provenance label', () => {
    mountContent('CNT-024', 'Campaign Manager');
    fireEvent.click(screen.getByRole('button', { name: /Request localization/ }));
    const dialog = within(screen.getByRole('dialog'));
    const open = (label: string) => fireEvent.keyDown(dialog.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    open('Target locale');
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options.some((o) => o?.includes('pt-BR'))).toBe(true);
    expect(options.some((o) => o?.includes('en-GB'))).toBe(false);
    fireEvent.click(screen.getByRole('option', { name: /hi-IN/ }));
    open('Target region');
    fireEvent.click(screen.getByRole('option', { name: /India/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create localization draft' }));
    const created = storedRows<ContentVersion>('contentVersions').find((v) => v.contentId === 'CNT-024' && v.locale === 'hi-IN');
    const v1 = db.contentVersions.find((v) => v.id === 'CV-033') as ContentVersion;
    expect(created?.body).toBe(v1.body);
    expect(created?.body.startsWith('[')).toBe(false);
    expect(created?.provenance?.derivedFromVersionId).toBe('CV-033');
    expect(created?.provenance?.basis?.startsWith(MACHINE_TRANSCREATION_LABEL)).toBe(true);
    expect(screen.getAllByText(MACHINE_TRANSCREATION_LABEL).length).toBeGreaterThan(0);
  });
});

describe('CONT-008: type and classification match the item', () => {
  it('CNT-024 is a shelf talker drawn as print; CNT-017 is Public', () => {
    expect(content('CNT-024').contentType).toBe('shelf-talker');
    expect(contentTypeShort('shelf-talker')).toBe('Shelf talker');
    expect(contentTypeShort('email')).toBe('email');
    expect(content('CNT-017').classification).toBe('Public');
  });

  it('the list shows "Shelf talker" on CNT-024', () => {
    holdEveryBrand('Content Manager');
    mountPage(ContentList, '/content', 'Content Manager');
    const row = screen.getByText('December price-off shelf talker').closest('tr') as HTMLElement;
    expect(within(row).getByText('Shelf talker')).toBeInTheDocument();
  });
});

describe('CONT-009: quality review shows the checks', () => {
  it('on V1: names the version, lists each check with its result, and keeps ids out of the sentence', async () => {
    storeRows('aiReviews', []);
    mountContent('CNT-024', 'Content Manager');
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /Run quality review/ })[0]);
    });
    const title = await screen.findByTestId('quality-review-title');
    expect(title.textContent).toBe('Quality review of V1');
    const review = storedRows<AIReview>('aiReviews').find((r) => r.subjectVersionId === 'CV-033') as AIReview;
    const checks = within(screen.getByTestId('quality-review-checks')).getAllByRole('listitem');
    expect(checks).toHaveLength(review.findings.length);
    expect(checks[0].textContent).toMatch(/^[A-Z][a-z].* · (Passed|Warning|Blocks) · /);
    const card = title.closest('div.rounded-md') as HTMLElement;
    expect(card.textContent).not.toMatch(/out of 100/);
    expect(card.textContent).not.toMatch(/Recorded as/);
  });
});
