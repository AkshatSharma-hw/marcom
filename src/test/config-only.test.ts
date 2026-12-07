/**
 * XC-020. The Platform Admin configures the platform and reads everything else. Every
 * business write gate refuses it, the role matrix agrees, and the configuration it keeps
 * still works: lifecycle automation held for a VP, whose approval the owner hears of.
 */

import { describe, expect, it } from 'vitest';

import * as ai from '@/data/enterprise/aiContext';
import * as automation from '@/data/enterprise/automation';
import * as commerce from '@/data/enterprise/commerce';
import * as customers from '@/data/enterprise/customers';
import * as integrations from '@/data/enterprise/integrations';
import * as personalization from '@/data/enterprise/personalization';
import * as personas from '@/data/enterprise/personas';
import * as scorecard from '@/data/enterprise/scorecard';
import { configApprovedNotices, configRecordOwner, holdsForVp, needsVpApproval } from '@/data/enterprise/orgApproval';
import type { AppRole } from '@/data/types';
import { PLATFORM_CONFIG_MODULES, PLATFORM_CONFIG_ON_PAGES, isConfigOnly } from '@/lib/configOnly';
import { MODULE_RIGHTS } from '@/lib/roleMatrix';
import { NAV_KEYS, canDo } from '@/lib/rbac';
import { MODULE_RULES } from './sweep/moduleRules';

const ADMIN: AppRole = 'Platform Admin';
const BUSINESS = ['create', 'edit', 'approve', 'submit', 'publish'] as const;

describe('XC-020: one rule for the Platform Admin', () => {
  it('is the only config-only role', () => {
    expect(isConfigOnly(ADMIN)).toBe(true);
    for (const role of ['CMO', 'Campaign Manager', 'MarTech / Marketing Automation Specialist', 'AI Ops Lead']) {
      expect(isConfigOnly(role)).toBe(false);
    }
  });

  it('every business write gate returns false, on every module it does not configure', () => {
    const granted: string[] = [];
    for (const key of NAV_KEYS.filter((k) => !PLATFORM_CONFIG_MODULES.includes(k))) {
      for (const action of BUSINESS) {
        if (MODULE_RULES[key]?.[action]?.(ADMIN)) granted.push(`${key} ${action} (module rule)`);
        if (canDo(ADMIN, key, action)) granted.push(`${key} ${action} (matrix)`);
      }
      for (const action of ['create', 'edit', 'approve'] as const) {
        if (MODULE_RIGHTS[key]?.[action].includes(ADMIN)) granted.push(`${key} ${action} (matrix list)`);
      }
    }
    expect(granted).toEqual([]);
  });

  it('the shared gate holds even if a module list names it again', () => {
    /* canDo asks the config-only rule before any list, so the matrix cannot be widened by a list. */
    for (const key of NAV_KEYS.filter((k) => !PLATFORM_CONFIG_MODULES.includes(k))) {
      for (const action of BUSINESS) expect(canDo(ADMIN, key, action), `${key} ${action}`).toBe(false);
    }
  });

  it('on the modules it configures, refuses the business gates that sit there', () => {
    expect(customers.canManageAudiences(ADMIN)).toBe(false);
    expect(customers.canEditCustomerRecord(ADMIN)).toBe(false);
    expect(automation.canChangeStage(ADMIN)).toBe(false);
    expect(automation.canLogResponse(ADMIN)).toBe(false);
    expect(ai.BUDGET_REVIEWER_ROLES).not.toContain(ADMIN);
    expect(ai.canReviewOutputs(ADMIN)).toBe(false);
    expect(personas.canEditProfile({ ownerStakeholderId: 'STK-OWNER' } as never, 'STK-ADMIN', ADMIN)).toBe(false);
    expect(personalization.canTuneBandit(ADMIN)).toBe(false);
    expect(personalization.canOperateVariants(ADMIN, 'B', ['B'])).toBe(false);
    expect(scorecard.canAuthorTiles(ADMIN)).toBe(false);
    expect(scorecard.canEditDictionary(ADMIN)).toBe(false);
    expect(commerce.canConfigureCatalogue(ADMIN)).toBe(false);
  });

  it('keeps its configuration: Administration, Integrations, Roles & access, AI sources, identity, automation', () => {
    for (const key of ['admin', 'integrations', 'access', 'aicontext', 'customers', 'automation'] as const) {
      expect(canDo(ADMIN, key, 'edit'), key).toBe(true);
      expect(canDo(ADMIN, key, 'configure'), key).toBe(true);
    }
    expect(ai.canEditSources(ADMIN)).toBe(true);
    expect(customers.canManageIdentity(ADMIN)).toBe(true);
    expect(integrations.canConfigure(ADMIN)).toBe(true);
    expect(automation.canEditTriggers(ADMIN)).toBe(true);
    expect(automation.canConfigureRouting(ADMIN)).toBe(true);
    expect(automation.canSetSla(ADMIN)).toBe(true);
  });

  it('shows the configuration on business pages as M, never as an edit', () => {
    for (const key of PLATFORM_CONFIG_ON_PAGES) {
      expect(canDo(ADMIN, key as never, 'configure'), key).toBe(true);
      expect(canDo(ADMIN, key as never, 'edit'), key).toBe(false);
    }
    expect(commerce.canMaintainFeeds(ADMIN)).toBe(true);
    expect(personalization.canIntegrate(ADMIN)).toBe(true);
    expect(scorecard.canRetryRefresh(ADMIN)).toBe(true);
  });

  it('holds its lifecycle automation changes for a VP, and only those', () => {
    expect(holdsForVp(ADMIN, 'Automation')).toBe(true);
    expect(holdsForVp(ADMIN, 'Integrations')).toBe(false);
    expect(holdsForVp(ADMIN, 'Customer data')).toBe(false);
    expect(needsVpApproval(ADMIN)).toBe(false);
    expect(holdsForVp('MarTech / Marketing Automation Specialist', 'Integrations')).toBe(true);
    expect(holdsForVp('Campaign Manager', 'Automation')).toBe(false);
  });

  it('tells the rule owner and the raiser when a VP approves, in one sentence', () => {
    const change = { id: 'CFG-001', area: 'Automation', recordId: 'RTE-001', patch: { targetHours: 12 }, raisedBy: 'STK-ADMIN' };
    const notices = configApprovedNotices({
      change,
      record: { name: 'Sparkle Dish United Kingdom', ownerStakeholderId: 'STK-OWNER' },
      ownerId: 'STK-OWNER',
      approver: { id: 'STK-VP', name: 'VP of Digital Marketing, Meridian' },
      at: '2026-10-31T09:00:00.000Z',
    });
    expect(notices.map((n) => n.recipientStakeholderId)).toEqual(['STK-OWNER', 'STK-ADMIN']);
    expect(notices[0].message).toBe('A change on Sparkle Dish United Kingdom was approved by VP of Digital Marketing, Meridian on Oct 31, 2026');
    expect(notices[0].id).toBe('NTF-CFG-automation-CFG-001-STK-OWNER');
    const removal = configApprovedNotices({ change: { ...change, patch: { removed: true } }, record: { name: 'R' }, ownerId: 'STK-VP', approver: { id: 'STK-VP', name: 'V' }, at: '2026-10-31T09:00:00.000Z' });
    expect(removal.map((n) => n.recipientStakeholderId)).toEqual(['STK-ADMIN']);
    expect(removal[0].message).toMatch(/^Removal on R was approved by V/);
  });

  it('finds who answers for a held record: the one it names, else the lifecycle marketer on its brand', () => {
    const people = [
      { id: 'CM-ALL', role: 'Campaign Manager', brandIds: ['B1', 'B2'] },
      { id: 'CM-B1', role: 'Campaign Manager', brandIds: ['B1'] },
    ];
    expect(configRecordOwner('Automation', { ownerStakeholderId: 'X', brandId: 'B1' }, people)).toBe('X');
    expect(configRecordOwner('Automation', { brandId: 'B1' }, people)).toBe('CM-B1');
    expect(configRecordOwner('Automation', { brandId: 'B3' }, people)).toBe('');
    expect(configRecordOwner('Integrations', { brandId: 'B1' }, people)).toBe('');
  });
});
