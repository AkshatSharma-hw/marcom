/**
 * Browser re-test of the 7 Dec CPG testing report (9 Dec). What the re-test still found, fixed:
 *   R30    an agency fee of any size was accepted: the shared single-amount ceiling now applies
 *   V-H07  "guaranteed" + a zero-width space + "results" passed the prohibited-wording scan
 *   N2     the /programs "Approved budget" field took USD with no label on a euro pack
 *   R38    a CMO-designed test read "Waiting on CMO" though the Chief Executive signs it
 */
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

import { getEnterpriseDB, kpisForBrand } from '@/data/enterprise';
import { getAgenciesSeed, validateFeeDraft, type FeeDraft } from '@/data/enterprise/agencies';
import { APPROVAL_LABELS, approvalWaitingOn } from '@/data/enterprise/experiments';
import { scanProhibitedWording } from '@/data/enterprise/guardrails';
import { emptyProgramDraft, programFromDraft, validateProgramDraft } from '@/data/enterprise/programs';
import { AMOUNT_CEILING_USD, amountFieldLabel, shownAmountText } from '@/lib/approvalLimits';
import { activeDemoPackId } from '@/lib/demoPack';
import { HELD_CURRENCY, currencySymbol, heldToShown } from '@/lib/money';

const edb = getEnterpriseDB();

describe('re-test fixes on Meridian', () => {
  it('runs on the cpg pack, which shows euros and holds dollars', () => {
    expect(activeDemoPackId()).toBe('cpg');
    expect(currencySymbol(HELD_CURRENCY)).toBe('€');
  });

  it('R30: a fee of 999,999,999 is refused at the shared ceiling; an ordinary fee is not', () => {
    const record = getAgenciesSeed().records.find((r) => r.scope.length > 0);
    expect(record).toBeTruthy();
    if (!record) return;
    const brandId = record.scope[0].brandId;
    const kpi = kpisForBrand(brandId, edb)[0];
    const base: FeeDraft = { label: 'Q4 media outcome bonus', brandId, kpiId: '', periodId: 'any', target: '5', amount: '999999999' };
    const draft = { ...base, kpiId: kpi.id };
    expect(validateFeeDraft(draft, record, edb).amount).toMatch(/No single amount above/);
    expect(validateFeeDraft({ ...draft, amount: '40000' }, record, edb).amount).toBeUndefined();
    expect(Math.round(heldToShown(AMOUNT_CEILING_USD, HELD_CURRENCY))).toBeLessThan(999_999_999);
  });

  it('V-H07: a zero-width or full-width character does not hide a prohibited phrase', () => {
    const rules = [{ id: 'GRD-001', type: 'Prohibited claim' as const, wording: 'guaranteed results' }];
    expect(scanProhibitedWording('guaranteed results', rules)).toHaveLength(1);
    expect(scanProhibitedWording('guaranteed​ results', rules)).toHaveLength(1);
    expect(scanProhibitedWording('guaran​teed results', rules)).toHaveLength(1);
    expect(scanProhibitedWording('ｇｕａｒａｎｔｅｅｄ results', rules)).toHaveLength(1);
    expect(scanProhibitedWording('Gentle on hands', rules)).toHaveLength(0);
  });

  it('N2 on /programs: the budget is typed in euros, stored in dollars, and a typed figure reads back as typed', () => {
    expect(amountFieldLabel('Approved budget')).toBe('Approved budget (€)');
    const draft = { ...emptyProgramDraft('STK-G01', 'BRD-001'), name: 'Winter loyalty', businessUnitId: 'BU-1', budget: '85000' };
    const program = programFromDraft(draft, 'PRG-900');
    expect(Math.round(heldToShown(program.budget, HELD_CURRENCY))).toBe(85_000);
    expect(shownAmountText(program.budget)).toBe('85000');
  });

  it('N2 on /programs: a budget above the ceiling or not a plain number is refused', () => {
    const draft = { ...emptyProgramDraft('STK-G01', 'BRD-001'), name: 'Winter loyalty', businessUnitId: 'BU-1' };
    expect(validateProgramDraft({ ...draft, budget: '1000000000' }, 'Draft', edb).budget).toMatch(/No single amount above/);
    expect(validateProgramDraft({ ...draft, budget: '0x10' }, 'Draft', edb).budget).toBeTruthy();
    expect(validateProgramDraft({ ...draft, budget: '85000' }, 'Draft', edb).budget).toBeUndefined();
  });

  it('R38: a CMO-designed test waits on the Chief Executive for design and enterprise sign-off, not on the CMO', () => {
    expect(approvalWaitingOn('design', 'CMO')).toBe('Chief Executive, as the CMO designed this test');
    expect(approvalWaitingOn('enterprise', 'CMO')).toBe('Chief Executive, as the CMO designed this test');
    expect(approvalWaitingOn('reserve', 'CMO')).toBe(APPROVAL_LABELS.reserve.who);
    expect(approvalWaitingOn('design', 'Campaign Manager')).toBe(APPROVAL_LABELS.design.who);
  });
});
