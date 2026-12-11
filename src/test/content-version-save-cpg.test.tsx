/**
 * CONT-001, at Meridian (the cpg pack). Only a role with the content edit right saves a
 * version, and no one saves one while the item is In Review. The rule refuses on its own,
 * the page hides the variant controls from read-only roles, says why the others are
 * disabled, and tells the owner when someone else saves on their item.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

import { TooltipProvider } from '@/components/ui/tooltip';
import { routablePeople } from '@/data/enterprise/access';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, Content, ContentVersion, Notification } from '@/data/types';
import {
  CONTENT_EDIT_REFUSAL,
  IN_REVIEW_LOCK,
  canEditContent,
  versionSaveBlock,
  versionSavedNotice,
} from '@/lib/contentVersionSave';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ContentDetail from '@/pages/ContentDetail';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';
import { installPageStubs, storeRows, storedRows } from './sweep/orgMount';

const db = getPackDB('cpg');
const content = (id: string) => db.contents.find((c) => c.id === id) as Content;
/** CNT-025 is a Draft email owned by the Content Lead (STK-002). */
const DRAFT = 'CNT-025';
/** CNT-024 is In Review, waiting on the Content Lead's decision. */
const IN_REVIEW = 'CNT-024';

function mountContent(id: string, role: AppRole) {
  localStorage.setItem('marcomm-role', role);
  return render(
    <MemoryRouter initialEntries={[`/content/${id}`]}>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>
              <Routes>
                <Route path="/content/:id" element={<ContentDetail />} />
              </Routes>
            </TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>,
  );
}

/** Opens the variants dialog, ticks the first channel, and generates. */
function generateOneVariant() {
  fireEvent.click(screen.getByRole('button', { name: /Generate variants/ }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getAllByRole('checkbox')[0]);
  act(() => {
    fireEvent.click(within(dialog).getByRole('button', { name: /^Generate/ }));
  });
}

const versionsOf = (id: string) =>
  (storedRows<ContentVersion>('contentVersions').length
    ? storedRows<ContentVersion>('contentVersions')
    : db.contentVersions
  ).filter((v) => v.contentId === id);

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CONT-001: the rule', () => {
  it('refuses every Meridian person without the content edit right, whatever the status', () => {
    const readers = routablePeople('cpg').filter((p) => !canEditContent(p.role));
    expect(readers.map((p) => p.role)).toEqual(
      expect.arrayContaining(['Field and Store Team', 'Customer Success Manager']),
    );
    for (const p of readers) {
      expect(versionSaveBlock(p.role, content(DRAFT))).toBe(CONTENT_EDIT_REFUSAL);
      expect(versionSaveBlock(p.role, content(IN_REVIEW))).toBe(CONTENT_EDIT_REFUSAL);
    }
  });

  it('locks an In Review item for the editors, the Content Lead included', () => {
    const editors = routablePeople('cpg').filter((p) => canEditContent(p.role));
    expect(editors.map((p) => p.role)).toContain('Content Manager');
    for (const p of editors) {
      expect(versionSaveBlock(p.role, content(IN_REVIEW))).toBe(IN_REVIEW_LOCK);
      expect(versionSaveBlock(p.role, content(DRAFT))).toBeNull();
    }
  });

  it('tells the owner, by name and title, when someone else saves', () => {
    const notice = versionSavedNotice(content(DRAFT), 'V1.1', {
      id: 'STK-007',
      name: 'Campaign Manager, Meridian Marketing',
    }) as Notification;
    expect(notice.recipientStakeholderId).toBe('STK-002');
    expect(notice.message).toBe(
      'Campaign Manager, Meridian Marketing saved V1.1 on Scalp-care concept test invitation',
    );
    expect(notice.subjectId).toBe(DRAFT);
    expect(notice.at).toBe(DEMO_NOW_ISO);
    expect(versionSavedNotice(content(DRAFT), 'V1.1', { id: 'STK-002', name: 'Content Lead' })).toBeNull();
  });
});

describe('CONT-001: the page', () => {
  it('as Field and Store Team: no "Pick personas and channels", and disabled edits say why', () => {
    holdEveryBrand('Field and Store Team');
    mountContent(DRAFT, 'Field and Store Team');
    expect(screen.getByText('No variants generated')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pick personas and channels' })).toBeNull();
    const generate = screen.getByRole('button', { name: /Generate variants/ }) as HTMLButtonElement;
    expect(generate.disabled).toBe(true);
    expect(generate.closest('[title]')?.getAttribute('title')).toBe(CONTENT_EDIT_REFUSAL);
    const draft = screen.getByRole('button', { name: /Generate draft with AI/ });
    expect(draft.closest('[title]')?.getAttribute('title')).toBe(CONTENT_EDIT_REFUSAL);
  });

  it('as Content Lead on an In Review item: Save as version is disabled with "Locked while in review"', () => {
    mountContent(IN_REVIEW, 'Content Manager');
    const before = versionsOf(IN_REVIEW).length;
    generateOneVariant();
    const save = screen.getByRole('button', { name: 'Save as version' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(save.closest('[title]')?.getAttribute('title')).toBe(IN_REVIEW_LOCK);
    fireEvent.click(save);
    expect(versionsOf(IN_REVIEW)).toHaveLength(before);
  });

  it('as Content Lead on its own Draft: saves, and raises no bell item for itself', () => {
    mountContent(DRAFT, 'Content Manager');
    generateOneVariant();
    const save = screen.getByRole('button', { name: 'Save as version' }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    act(() => {
      fireEvent.click(save);
    });
    expect(versionsOf(DRAFT).map((v) => v.versionNumber)).toContain('V1.1');
    expect(
      storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-version-saved-')),
    ).toEqual([]);
  });

  it('as another editor on the Draft: the owner is told who saved which version', () => {
    holdEveryBrand('Campaign Manager');
    storeRows('notifications', db.notifications);
    mountContent(DRAFT, 'Campaign Manager');
    generateOneVariant();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Save as version' }));
    });
    const told = storedRows<Notification>('notifications').filter((n) =>
      n.id.startsWith('NTF-version-saved-'),
    );
    expect(told).toHaveLength(1);
    expect(told[0].recipientStakeholderId).toBe('STK-002');
    expect(told[0].message).toBe(
      'Campaign Manager, Meridian Marketing saved V1.1 on Scalp-care concept test invitation',
    );
  });
});
