/**
 * EXEC-001, AGOV-002, CRE-001: a brand's approval and a brief review reach the brand's own
 * Brand Manager, not the head who holds every brand; only the routed person decides.
 */
import { describe, expect, it } from 'vitest';
import { routablePeople } from '@/data/enterprise/access';
import { approverFor, decisionBlockReason, getExecutionSeed } from '@/data/enterprise/execution';
import { leadFor, narrowestHolder } from '@/data/enterprise/orgApproval';
import { reviewerFor } from '@/data/enterprise/approvalGov';

const people = routablePeople('cpg');
const named = (name: string) => people.find((p) => p.name === name)!;
const SPARKLE = 'BRD-001';
const SILK = 'BRD-005';

describe('the brand’s own Brand Manager before the all-brands head', () => {
  it('picks the holder with the fewest brands, keeping order on a tie', () => {
    const wide = { id: 'W', brandIds: ['A', 'B', 'C'] };
    const narrow = { id: 'N', brandIds: ['A'] };
    expect(narrowestHolder([wide, narrow])?.id).toBe('N');
    expect(narrowestHolder([narrow, { id: 'N2', brandIds: ['B'] }])?.id).toBe('N');
    expect(narrowestHolder([])).toBeUndefined();
  });

  it('routes Sparkle Dish to Brand Manager, Home Care and Silk Hair to Brand Manager, Beauty & Personal Care', () => {
    expect(approverFor('medium', SPARKLE, [], people)?.stakeholderId).toBe(named('Brand Manager, Home Care').id);
    expect(approverFor('medium', SILK, [], people)?.stakeholderId).toBe(named('Brand Manager, Beauty & Personal Care').id);
    expect(reviewerFor('Brand Manager', SILK, [], people)?.id).toBe(named('Brand Manager, Beauty & Personal Care').id);
  });

  it('keeps the Head of Brand where no one-brand Brand Manager holds the brand', () => {
    const head = named('Head of Brand, Meridian');
    const noBm = people.filter((p) => !p.name.startsWith('Brand Manager,'));
    expect(approverFor('medium', SPARKLE, [], noBm)?.stakeholderId).toBe(head.id);
  });

  it('sends a Product Marketing Associate’s Silk Hair brief to its Brand Manager (CRE-001)', () => {
    const pma = named('Product Marketing Associate, Beauty & Personal Care');
    expect(leadFor(pma, SILK, people)?.name).toBe('Brand Manager, Beauty & Personal Care');
  });

  it('seeds Meridian’s Sparkle Dish approvals on Brand Manager, Home Care', () => {
    const exa = getExecutionSeed('cpg').approvals.filter((a) => a.brandId === SPARKLE);
    expect(exa.length).toBeGreaterThan(0);
    for (const a of exa) expect(a.approverStakeholderId).toBe(named('Brand Manager, Home Care').id);
  });

  it('lets only the routed person decide; the head reads "Read only: routed to …"', () => {
    const a = getExecutionSeed('cpg').approvals.find((x) => x.brandId === SPARKLE && x.status === 'Pending')!;
    const task = { ownerStakeholderId: 'nobody' };
    const head = named('Head of Brand, Meridian');
    const bm = named('Brand Manager, Home Care');
    const actor = (p: typeof head) => ({ role: p.role, stakeholderId: p.id, brandIds: p.brandIds, agency: null }) as never;
    expect(decisionBlockReason(a, task, actor(head), 'Brand Manager, Home Care, Brand Manager')).toBe(
      'Read only: routed to Brand Manager, Home Care, Brand Manager.',
    );
    expect(decisionBlockReason(a, task, actor(bm))).toBeNull();
  });
});
