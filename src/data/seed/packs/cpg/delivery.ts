/**
 * CPG pack, part 5: communications, channel executions, approvals, crises and journeys.
 *
 * CRI-002 is declared on 27 October 2026 at 15:10 UTC: the Customer Engagement tab's
 * October spike in Hearth Tea US complaints (88, 36 of them on label claim accuracy),
 * case CS-2026-0412 linked to matter LT-2026-006 and to the "Zero added sugar" claim
 * CL-2026-013. The holding statement goes out at 16:05; from 16:20 the three sends of
 * CMP-005 and the zero-sugar club email in CMP-003 are frozen.
 */

import type {
  Approval,
  ChannelExecution,
  ChannelExecutionStatus,
  Communication,
  CrisisIncident,
  Journey,
} from '../../../types';
import { GB, HT, SD, US, at } from './base';

/* ------------------------------------------------------------------ */
/* Communications                                                      */
/* ------------------------------------------------------------------ */

function comm(
  id: string,
  subject: string,
  commsType: Communication['commsType'],
  status: Communication['status'],
  classification: Communication['classification'],
  audienceId: string,
  owner: string,
  created: number,
  updated: number,
  extra: Partial<Pick<Communication, 'campaignActivityId' | 'contentId' | 'scheduledAt' | 'body' | 'crisisIncidentId'>> = {},
): Communication {
  return {
    id, subject, commsType, status, classification, ...extra, audienceId, ownerStakeholderId: owner,
    createdAt: at(created, '09:00'), updatedAt: at(updated, '10:00'),
  };
}

/** The frozen sends' status change carries the freeze time, so the trail and the rows agree. */
const FROZEN = -4;

export const communications: Communication[] = [
  comm('COM-001', 'Multi-buy season: festive social', 'external', 'Live', 'Public', 'AUD-003', 'STK-007', -95, -1, { campaignActivityId: 'ACT-003', contentId: 'CNT-001', scheduledAt: at(0, '10:00') }),
  comm('COM-002', 'Three festive recipes, fewer pans', 'external', 'Completed', 'Public', 'AUD-003', 'STK-002', -46, -40, { campaignActivityId: 'ACT-004', contentId: 'CNT-002', scheduledAt: at(-40, '07:00') }),
  comm('COM-003', 'Introducing the Glow Pure lightweight serum', 'external', 'Rework', 'Confidential', 'AUD-002', 'STK-002', -40, -6, { campaignActivityId: 'ACT-005', contentId: 'CNT-003' }),
  comm('COM-004', 'Glow Pure serum: be first to hear', 'external', 'Drafting', 'Confidential', 'AUD-002', 'STK-002', -14, -14, { campaignActivityId: 'ACT-007', contentId: 'CNT-004' }),
  comm('COM-005', 'Club value for the whole household', 'external', 'Completed', 'Public', 'AUD-003', 'STK-008', -150, -60, { campaignActivityId: 'ACT-009', contentId: 'CNT-005', scheduledAt: at(-60, '13:00') }),
  comm('COM-006', 'Autumn at the club: zero added sugar', 'external', 'Paused', 'Public', 'AUD-001', 'STK-008', -20, FROZEN, {
    campaignActivityId: 'ACT-009', contentId: 'CNT-006', scheduledAt: at(1, '13:00'),
    body: 'Autumn is tea season. Every Hearth Tea classic box says zero added sugar, and so do we. Twelve-packs at your club now.',
  }),
  comm('COM-007', 'Club pack social', 'external', 'Live', 'Public', 'AUD-003', 'STK-008', -30, -20, { campaignActivityId: 'ACT-010', contentId: 'CNT-007', scheduledAt: at(-20, '15:00') }),
  comm('COM-008', 'Colour care multi-pack', 'external', 'Completed', 'Public', 'AUD-005', 'STK-010', -70, -20, { campaignActivityId: 'ACT-012', contentId: 'CNT-008', scheduledAt: at(-40, '11:00') }),
  comm('COM-009', 'Zero added sugar product page', 'external', 'Paused', 'Public', 'AUD-001', 'STK-008', -60, FROZEN, {
    campaignActivityId: 'ACT-013', contentId: 'CNT-009', scheduledAt: at(-30, '12:00'),
    body: 'Hearth Tea Classic: zero added sugar, as the label says. Just tea, the way you like it.',
  }),
  comm('COM-010', 'Zero added sugar social burst', 'external', 'Paused', 'Public', 'AUD-001', 'STK-008', -25, FROZEN, {
    campaignActivityId: 'ACT-014', contentId: 'CNT-010', scheduledAt: at(1, '16:00'),
    body: 'Zero added sugar. Nothing else to say about it, except: it is on the label.',
  }),
  /* WF-006: owned by the Campaign Manager. The Content Lead does not hold Hearth Tea, so as
     owner it could not read its own freeze notice, or the send. */
  comm('COM-011', 'Zero added sugar email', 'external', 'Paused', 'Public', 'AUD-001', 'STK-007', -18, FROZEN, {
    campaignActivityId: 'ACT-015', contentId: 'CNT-011', scheduledAt: at(2, '13:00'),
    body: 'You read labels; so do we. Hearth Tea Classic has zero added sugar, laboratory tested and printed on every box.',
  }),
  comm('COM-012', 'Repair routine social', 'external', 'Live', 'Public', 'AUD-006', 'STK-007', -125, -14, { campaignActivityId: 'ACT-016', contentId: 'CNT-012', scheduledAt: at(-14, '10:00') }),
  comm('COM-013', 'Repair routine email series', 'external', 'Live', 'Public', 'AUD-006', 'STK-002', -40, -7, { campaignActivityId: 'ACT-017', contentId: 'CNT-013', scheduledAt: at(-7, '07:00') }),
  comm('COM-014', 'Gift with purchase social, US', 'external', 'Live', 'Public', 'AUD-006', 'STK-008', -35, -26, { campaignActivityId: 'ACT-020', contentId: 'CNT-014', scheduledAt: at(-26, '15:00') }),
  comm('COM-015', 'Salon partners social (pt-BR)', 'external', 'In Review', 'Public', 'AUD-006', 'STK-007', -20, -1, { campaignActivityId: 'ACT-022', contentId: 'CNT-015' }),
  comm('COM-016', 'Salon partner launch invitation (pt-BR)', 'external', 'Scheduled', 'Public', 'AUD-006', 'STK-007', -16, -6, { campaignActivityId: 'ACT-021', contentId: 'CNT-016', scheduledAt: at(4, '12:00') }),
  comm('COM-017', 'Refill pouch: you asked to hear first', 'external', 'Briefed', 'Internal', 'AUD-004', 'STK-002', -40, -26, { campaignActivityId: 'ACT-023', contentId: 'CNT-017' }),
  comm('COM-018', 'Glow Pure gift with purchase (pt-BR)', 'external', 'Completed', 'Public', 'AUD-002', 'STK-007', -70, -30, { campaignActivityId: 'ACT-026', contentId: 'CNT-018', scheduledAt: at(-45, '14:00') }),
  comm('COM-019', 'Refill pilot sign-up', 'external', 'Killed', 'Internal', 'AUD-004', 'STK-002', -215, -150, { campaignActivityId: 'ACT-028', contentId: 'CNT-019' }),
  comm('COM-020', 'Winter repair social', 'external', 'Archived', 'Public', 'AUD-006', 'STK-008', -360, -250, { campaignActivityId: 'ACT-029', contentId: 'CNT-020', scheduledAt: at(-340, '10:00') }),
  comm('COM-021', 'Big pack value social', 'external', 'Live', 'Public', 'AUD-005', 'STK-007', -58, -50, { campaignActivityId: 'ACT-031', contentId: 'CNT-021', scheduledAt: at(-50, '10:00') }),
  comm('COM-022', 'In-store announcement: big pack value', 'external', 'Approved', 'Internal', 'AUD-005', 'STK-007', -20, -5, { campaignActivityId: 'ACT-032', contentId: 'CNT-022', scheduledAt: at(2, '09:00') }),
  comm('COM-023', 'Festive stock-up social', 'external', 'Live', 'Public', 'AUD-003', 'STK-010', -30, -5, { campaignActivityId: 'ACT-034', contentId: 'CNT-023', scheduledAt: at(-5, '10:00') }),
  /* COMM-007: the shelf talker is public material in store, typed In-store / POS. */
  comm('COM-024', 'December price-off shelf talker', 'in-store', 'In Review', 'Public', 'AUD-003', 'STK-007', -6, -1, { campaignActivityId: 'ACT-034', contentId: 'CNT-024' }),
  /* COMM-007: Internal until launch, then Public. */
  comm('COM-025', 'Scalp-care concept test invitation', 'external', 'Drafting', 'Internal', 'AUD-006', 'STK-002', -3, -2, { campaignActivityId: 'ACT-035', contentId: 'CNT-025' }),
  comm('COM-026', 'Hearth Tea statement on label questions', 'corporate', 'Live', 'Public', 'AUD-007', 'STK-004', -4, -4, {
    contentId: 'CNT-026', scheduledAt: at(-4, '16:05'),
    body: 'Some customers have told us the label on Hearth Tea does not match what they find in the box. We have paused the advertising that leads with the label claim while we review it.',
  }),
  comm('COM-027', 'Sparkle Dish pump closure statement', 'corporate', 'Completed', 'Public', 'AUD-007', 'STK-004', -253, -239, { contentId: 'CNT-027', scheduledAt: at(-253, '12:00') }),
  comm('COM-028', 'Sparkle Dish plant-based surfactants release', 'external', 'Completed', 'Public', 'AUD-007', 'STK-004', -30, -24, { contentId: 'CNT-028', scheduledAt: at(-24, '08:00') }),
  /* INT-002, COMM-005: the employee note answers staff questions about CRI-002. */
  comm('COM-029', 'Employee note: Hearth Tea label questions', 'internal', 'Approved', 'Internal', 'AUD-008', 'STK-009', -3, -2, { contentId: 'CNT-029', scheduledAt: at(1, '08:00'), crisisIncidentId: 'CRI-002' }),
  comm('COM-030', 'Retailer media test at Bazaar Square', 'external', 'Idea', 'Internal', 'AUD-003', 'STK-007', -9, -2),
  comm('COM-031', 'Glow Pure daily cream page, Brazil', 'external', 'Live', 'Public', 'AUD-002', 'STK-007', -160, -150, { contentId: 'CNT-030', scheduledAt: at(-150, '12:00') }),
];

/* ------------------------------------------------------------------ */
/* Channel executions                                                  */
/* ------------------------------------------------------------------ */

/**
 * `[communicationId, channelId, contentVersionId, status, dayOffset, hhmm]`. Every version
 * is carried by at least one execution. CHX-020 failed: the October repair email bounced
 * at the provider because the India list it resolved had not been re-checked under the
 * DPDP consent rule (POL-006).
 */
const EXECUTION_ROWS: readonly [string, string, string, ChannelExecutionStatus, number, string][] = [
  ['COM-001', 'CHN-002', 'CV-001', 'sent', -88, '10:00'],
  ['COM-001', 'CHN-002', 'CV-002', 'sending', 0, '10:00'],
  ['COM-002', 'CHN-001', 'CV-003', 'sent', -40, '07:00'],
  ['COM-003', 'CHN-003', 'CV-004', 'draft', 72, '09:00'],
  ['COM-003', 'CHN-003', 'CV-005', 'draft', 72, '09:00'],
  ['COM-004', 'CHN-001', 'CV-006', 'draft', 79, '07:00'],
  ['COM-005', 'CHN-001', 'CV-007', 'sent', -140, '13:00'],
  ['COM-005', 'CHN-001', 'CV-008', 'sent', -60, '13:00'],
  ['COM-006', 'CHN-001', 'CV-009', 'queued', 1, '13:00'],
  ['COM-007', 'CHN-002', 'CV-010', 'sent', -20, '15:00'],
  ['COM-008', 'CHN-002', 'CV-011', 'sent', -60, '11:00'],
  ['COM-008', 'CHN-002', 'CV-012', 'sent', -40, '11:00'],
  ['COM-009', 'CHN-003', 'CV-013', 'sent', -47, '12:00'],
  ['COM-009', 'CHN-003', 'CV-014', 'sent', -30, '12:00'],
  ['COM-010', 'CHN-002', 'CV-015', 'queued', 1, '16:00'],
  ['COM-011', 'CHN-001', 'CV-016', 'queued', 2, '13:00'],
  ['COM-012', 'CHN-002', 'CV-017', 'sent', -120, '10:00'],
  ['COM-012', 'CHN-002', 'CV-018', 'sent', -14, '10:00'],
  ['COM-013', 'CHN-001', 'CV-019', 'sent', -21, '07:00'],
  ['COM-013', 'CHN-001', 'CV-019', 'failed', -7, '07:00'],
  ['COM-014', 'CHN-002', 'CV-020', 'sent', -26, '15:00'],
  ['COM-015', 'CHN-002', 'CV-021', 'draft', 9, '10:00'],
  ['COM-015', 'CHN-002', 'CV-022', 'draft', 9, '10:00'],
  ['COM-016', 'CHN-001', 'CV-023', 'queued', 4, '12:00'],
  ['COM-017', 'CHN-001', 'CV-024', 'draft', 72, '08:00'],
  ['COM-018', 'CHN-002', 'CV-025', 'sent', -60, '14:00'],
  ['COM-018', 'CHN-002', 'CV-026', 'sent', -45, '14:00'],
  ['COM-019', 'CHN-003', 'CV-027', 'draft', -208, '09:00'],
  ['COM-020', 'CHN-002', 'CV-028', 'sent', -340, '10:00'],
  ['COM-021', 'CHN-002', 'CV-029', 'sent', -50, '10:00'],
  ['COM-022', 'CHN-006', 'CV-030', 'queued', 2, '09:00'],
  ['COM-023', 'CHN-002', 'CV-031', 'sent', -26, '10:00'],
  ['COM-023', 'CHN-002', 'CV-032', 'sent', -5, '10:00'],
  ['COM-024', 'CHN-006', 'CV-033', 'draft', 20, '09:00'],
  ['COM-025', 'CHN-001', 'CV-034', 'draft', 16, '07:00'],
  ['COM-026', 'CHN-004', 'CV-035', 'sent', -4, '16:05'],
  ['COM-026', 'CHN-003', 'CV-035', 'sent', -4, '16:10'],
  ['COM-027', 'CHN-004', 'CV-036', 'sent', -253, '12:00'],
  ['COM-028', 'CHN-004', 'CV-037', 'sent', -24, '08:00'],
  ['COM-029', 'CHN-005', 'CV-038', 'queued', 1, '08:00'],
  ['COM-031', 'CHN-003', 'CV-039', 'sent', -150, '12:00'],
];

export const channelExecutions: ChannelExecution[] = EXECUTION_ROWS.map(
  ([communicationId, channelId, contentVersionId, status, offset, hhmm], i) => ({
    id: `CHX-${String(i + 1).padStart(3, '0')}`,
    communicationId,
    channelId,
    contentVersionId,
    scheduledAt: at(offset, hhmm),
    status,
    createdAt: at(offset - 2, '09:00'),
    updatedAt: at(offset, hhmm),
  }),
);

/* ------------------------------------------------------------------ */
/* Approvals                                                           */
/* ------------------------------------------------------------------ */

function approval(
  id: string,
  subjectEntity: Approval['subjectEntity'],
  subjectId: string,
  workflowStageId: string,
  approver: string,
  status: Approval['status'],
  slaDueAt: string,
  created: string,
  extra: Partial<Pick<Approval, 'subjectVersionId' | 'decidedAt' | 'comment'>> = {},
): Approval {
  return {
    id, subjectEntity, subjectId, ...(extra.subjectVersionId ? { subjectVersionId: extra.subjectVersionId } : {}),
    workflowStageId, approverStakeholderId: approver, status, slaDueAt,
    ...(extra.decidedAt ? { decidedAt: extra.decidedAt } : {}), ...(extra.comment ? { comment: extra.comment } : {}),
    createdAt: created, updatedAt: extra.decidedAt ?? created,
  };
}

/**
 * APR-009 is the non-waivable legal failure: the serum launch page says "dermatologist
 * tested" while CL-2026-012 is Pending (study report due 2026-12-31). It is why CMP-002
 * sits In Approval and ACT-005 is Blocked. APR-002 and APR-010 are open and past SLA.
 */
export const approvals: Approval[] = [
  approval('APR-001', 'Brief', 'BRF-001', 'WFS-004', 'STK-001', 'Approved', at(-100, '09:00'), at(-102, '09:00'), { decidedAt: at(-101, '11:00'), comment: 'Approved. Keep the uplift above 15% without adding depth to the deal.' }),
  approval('APR-002', 'Brief', 'BRF-002', 'WFS-004', 'STK-001', 'In Review', at(-5, '10:00'), at(-6, '10:00'), { comment: 'Held until the launch page clears Legal: signing the brief now would sign the rejected claim with it.' }),
  approval('APR-003', 'Brief', 'BRF-003', 'WFS-004', 'STK-001', 'Approved', at(-160, '09:00'), at(-162, '09:00'), { decidedAt: at(-161, '15:00'), comment: 'Approved. Trade intensity is the measure, not volume.' }),
  approval('APR-004', 'Brief', 'BRF-004', 'WFS-004', 'STK-001', 'Approved', at(-62, '09:00'), at(-64, '09:00'), { decidedAt: at(-63, '11:00'), comment: 'Approved on the condition in CL-2026-013: the claim reads exactly as approved for pack, with the state-by-state labelling review done.' }),
  approval('APR-005', 'Brief', 'BRF-005', 'WFS-004', 'STK-001', 'Approved', at(-130, '09:00'), at(-132, '09:00'), { decidedAt: at(-131, '10:00') }),
  approval('APR-006', 'Brief', 'BRF-006', 'WFS-004', 'STK-001', 'Approved', at(-40, '09:00'), at(-42, '09:00'), { decidedAt: at(-41, '12:00'), comment: 'Approved. Portuguese first, disclosure first.' }),
  approval('APR-007', 'Content', 'CNT-001', 'WFS-003', 'STK-006', 'Approved', at(-33, '09:00'), at(-34, '09:00'), { subjectVersionId: 'CV-002', decidedAt: at(-34, '16:00') }),
  approval('APR-008', 'Brief', 'BRF-008', 'WFS-004', 'STK-001', 'Requested', at(1, '10:00'), at(-1, '10:00'), { comment: 'December extension of the price-off; awaiting sign-off against the 20% trade intensity target.' }),
  approval('APR-009', 'Content', 'CNT-003', 'WFS-006', 'STK-003', 'Rejected', at(-12, '09:00'), at(-14, '09:00'), {
    subjectVersionId: 'CV-004', decidedAt: at(-9, '16:30'),
    comment: 'Rejected under POL-005 and POL-001. The page says "dermatologist tested"; CL-2026-012 is Pending, with the study report due 2026-12-31 and Legal review not started. Non-waivable: the claim cannot appear in any version until it is substantiated.',
  }),
  approval('APR-010', 'Content', 'CNT-003', 'WFS-006', 'STK-003', 'Changes Requested', at(-3, '10:00'), at(-6, '10:00'), {
    subjectVersionId: 'CV-005',
    comment: 'The POL-005 block is resolved. Remaining: the page cannot carry a price, because SKU-GP-IN-SER30 is priced as an illustrative proposal (POL-003).',
  }),
  approval('APR-011', 'Campaign', 'CMP-002', 'WFS-007', 'STK-001', 'Escalated', at(-1, '12:00'), at(-4, '12:00'), {
    comment: 'Escalated to the CMO: the launch page is rejected, the serum formulation is still in stability (ST-2026-034 ends 2026-12-18) and its sole-source antioxidant contract CT-2026-0104 has expired.',
  }),
  approval('APR-012', 'Content', 'CNT-009', 'WFS-006', 'STK-003', 'Approved', at(-31, '09:00'), at(-33, '09:00'), { subjectVersionId: 'CV-014', decidedAt: at(-31, '08:30'), comment: 'Approved under POL-002 with LGL-004 in full.' }),
  approval('APR-013', 'Content', 'CNT-026', 'WFS-016', 'STK-004', 'Approved', at(-4, '16:15'), at(-4, '15:45'), { subjectVersionId: 'CV-035', decidedAt: at(-4, '16:00'), comment: 'Cleared for publication. No cause conceded, no timeline promised.' }),
  approval('APR-014', 'Communication', 'COM-026', 'WFS-017', 'STK-003', 'Approved', at(-4, '16:15'), at(-4, '15:45'), { decidedAt: at(-4, '16:02'), comment: 'Cleared. Nothing in the statement concedes the claim in LT-2026-006.' }),
  approval('APR-015', 'Communication', 'COM-010', 'WFS-016', 'STK-004', 'Approved', at(-4, '16:40'), at(-4, '16:12'), { decidedAt: at(-4, '16:18'), comment: 'Freeze approved under CRI-002: the burst leads with the claim the complaints contradict.' }),
  approval('APR-016', 'Communication', 'COM-011', 'WFS-016', 'STK-004', 'Approved', at(-4, '16:40'), at(-4, '16:12'), { decidedAt: at(-4, '16:18'), comment: 'Freeze approved under CRI-002: same claim, to the ingredient-conscious list.' }),
  approval('APR-017', 'Communication', 'COM-006', 'WFS-016', 'STK-004', 'Approved', at(-4, '16:45'), at(-4, '16:14'), { decidedAt: at(-4, '16:22'), comment: 'Freeze approved under CRI-002: the club email repeats the zero added sugar line.' }),
  approval('APR-018', 'Campaign', 'CMP-001', 'WFS-007', 'STK-001', 'Approved', at(-92, '09:00'), at(-94, '09:00'), { decidedAt: at(-93, '10:00') }),
  approval('APR-019', 'Campaign', 'CMP-003', 'WFS-007', 'STK-001', 'Approved', at(-153, '09:00'), at(-155, '09:00'), { decidedAt: at(-154, '11:00') }),
  approval('APR-020', 'Campaign', 'CMP-005', 'WFS-007', 'STK-001', 'Approved', at(-48, '09:00'), at(-50, '09:00'), { decidedAt: at(-49, '14:00'), comment: 'Approved on condition the copy matches the label word for word (POL-002).' }),
  approval('APR-021', 'Campaign', 'CMP-006', 'WFS-007', 'STK-001', 'Approved', at(-123, '09:00'), at(-125, '09:00'), { decidedAt: at(-124, '10:00') }),
  approval('APR-022', 'Campaign', 'CMP-012', 'WFS-007', 'STK-001', 'Withdrawn', at(-205, '09:00'), at(-210, '09:00'), { decidedAt: at(-150, '12:00'), comment: 'Withdrawn by the requester: the pouch launch moved past 2026-Q2 and the pilot no longer has a product to test.' }),
  approval('APR-023', 'Content', 'CNT-017', 'WFS-001', 'STK-006', 'Expired', at(-26, '11:00'), at(-28, '11:00'), { subjectVersionId: 'CV-024', comment: 'Expired unactioned: requested before the launch date moved to 2027-Q1. Resubmit with the new date.' }),
  /* AGOV-002: open Silk Hair approvals wait on Silk Hair's own Brand Manager (STK-G08), not the Head of Brand. */
  approval('APR-024', 'Content', 'CNT-015', 'WFS-003', 'STK-G08', 'In Review', at(1, '10:00'), at(-1, '10:00'), { subjectVersionId: 'CV-022' }),
  approval('APR-025', 'Content', 'CNT-024', 'WFS-002', 'STK-002', 'In Review', at(1, '16:00'), at(-1, '16:00'), { subjectVersionId: 'CV-033' }),
  approval('APR-026', 'Content', 'CNT-016', 'WFS-006', 'STK-003', 'Approved', at(-6, '09:00'), at(-8, '09:00'), { subjectVersionId: 'CV-023', decidedAt: at(-6, '08:30'), comment: 'Approved under POL-011: Portuguese throughout.' }),
  approval('APR-027', 'Content', 'CNT-023', 'WFS-003', 'STK-006', 'Approved', at(-5, '09:00'), at(-7, '09:00'), { subjectVersionId: 'CV-032', decidedAt: at(-6, '15:00'), comment: 'Approved. No price claim after the price-off ended, which is right.' }),
  approval('APR-028', 'Asset', 'AST-010', 'WFS-003', 'STK-G08', 'Requested', at(3, '09:00'), at(-3, '09:00'), { comment: 'Renewal requested: the salon and stylist releases on the routine film end in 45 days, and five versions carry it.' }),
  approval('APR-029', 'Content', 'CNT-012', 'WFS-003', 'STK-006', 'Approved', at(-15, '09:00'), at(-17, '09:00'), { subjectVersionId: 'CV-018', decidedAt: at(-16, '10:00') }),
  approval('APR-030', 'Content', 'CNT-014', 'WFS-006', 'STK-003', 'Approved', at(-27, '09:00'), at(-29, '09:00'), { subjectVersionId: 'CV-020', decidedAt: at(-28, '11:00'), comment: 'Approved under POL-008: the gift is a relationship and the disclosure leads.' }),
  approval('APR-031', 'Campaign', 'CMP-008', 'WFS-007', 'STK-001', 'Approved', at(-7, '09:00'), at(-9, '09:00'), { decidedAt: at(-8, '10:00') }),
  approval('APR-032', 'Content', 'CNT-028', 'WFS-006', 'STK-003', 'Approved', at(-25, '09:00'), at(-27, '09:00'), { subjectVersionId: 'CV-037', decidedAt: at(-26, '10:00'), comment: 'Approved under POL-001 and POL-004: CL-2026-011 is substantiated to 2027-06-30 and LGL-009 is on the page.' }),
  approval('APR-033', 'Content', 'CNT-022', 'WFS-003', 'STK-006', 'Approved', at(-5, '09:00'), at(-7, '09:00'), { subjectVersionId: 'CV-030', decidedAt: at(-6, '11:00') }),
  approval('APR-034', 'Campaign', 'CMP-015', 'WFS-007', 'STK-001', 'Approved', at(-27, '09:00'), at(-29, '09:00'), { decidedAt: at(-28, '10:00'), comment: 'Approved as the first test of shallower price-offs under SI-2026-002.' }),
];

/* ------------------------------------------------------------------ */
/* Crisis                                                              */
/* ------------------------------------------------------------------ */

export const crisisIncidents: CrisisIncident[] = [
  {
    id: 'CRI-001',
    title: 'Leaking pump closure complaints — Sparkle Dish UK',
    severity: 'Medium',
    status: 'Resolved',
    classification: 'Public',
    summary: 'Case CS-2026-0431, received 2026-02-19, reported a leaking pump closure on Sparkle Dish in the UK, and social posts followed. The closures from the batch were checked, affected ones replaced, and the case closed.',
    holdingStatementContentId: 'CNT-027',
    warRoomStakeholderIds: ['STK-004', 'STK-001', 'STK-003'],
    affectedBrandIds: [SD],
    affectedRegionIds: [GB],
    declaredAt: at(-253, '09:30'),
    resolvedAt: at(-239, '16:00'),
    createdAt: at(-253, '09:30'),
    updatedAt: at(-239, '16:00'),
  },
  {
    id: 'CRI-002',
    title: 'Hearth Tea label claim complaints — US',
    severity: 'High',
    status: 'Active',
    classification: 'Public',
    summary: 'Hearth Tea US complaints reached 88 in October, 35% of the group total and up from 79 in August; 36 were about label claim accuracy, a rate of 48.6 per 100,000 units. A consumer complaint case (CS-2026-0412) alleges the label wording does not match the product content; it is linked to the label-claim legal matter (LT-2026-006; particularised 2026-09, EUR 950K claimed, EUR 45K provision) and to the "Zero added sugar" claim (CL-2026-013). Q3 NPS for Hearth Tea US is 17. Every send leading with the claim is held.',
    holdingStatementContentId: 'CNT-026',
    /* WF-006: the war room warRoomFor assembles for Hearth Tea in the US, with the Head of
       Brand (Hearth Tea's Brand Manager) and the brand's Campaign Manager. */
    warRoomStakeholderIds: ['STK-004', 'STK-001', 'STK-003', 'STK-006', 'STK-008', 'STK-009', 'STK-007'],
    leadStakeholderId: 'STK-004',
    /* Report R43, R60: declared by the Corporate Communications Lead, with freeze, on the
       claim under complaint (CLM-005, CL-2026-013), so only what leads with it is held. */
    declaredByStakeholderId: 'STK-004',
    freezesSends: true,
    affectedClaims: [{ id: 'CLM-005', wording: 'Zero added sugar' }],
    /* LIST-003: the Social Media Specialist (STK-O28) watches Hearth Tea mentions while it is open. */
    watcherStakeholderIds: ['STK-O28'],
    affectedBrandIds: [HT],
    affectedRegionIds: [US],
    /* ASSET-009. The zero-sugar label close-up is the claim's own artwork (CV-009, CV-013 to
       CV-016), so it is evidence in the matter and stays on legal hold until Claims Counsel lifts it. */
    legalMatterIds: ['LT-2026-006'],
    heldAssetIds: ['AST-009'],
    declaredAt: at(-4, '15:10'),
    createdAt: at(-4, '15:10'),
    updatedAt: at(0, '09:00'),
  },
];

/* ------------------------------------------------------------------ */
/* Journeys                                                            */
/* ------------------------------------------------------------------ */

export const journeys: Journey[] = [
  {
    id: 'JRN-001',
    name: 'Hearth Tea club member nurture',
    audienceId: 'AUD-003',
    nodes: [
      { id: 'N-001', type: 'trigger', label: 'Joins the club list' },
      { id: 'N-002', type: 'audience', label: 'Household purchasers', config: { audienceId: 'AUD-003' } },
      { id: 'N-003', type: 'send', label: 'Club value email', config: { communicationId: 'COM-005' } },
      { id: 'N-004', type: 'wait', label: 'Wait 21 days', config: { waitDays: 21 } },
      { id: 'N-005', type: 'condition', label: 'Ingredient-conscious?', config: { condition: 'persona = PS-002' } },
      { id: 'N-006', type: 'send', label: 'Autumn zero added sugar email (frozen)', config: { communicationId: 'COM-006' } },
      { id: 'N-007', type: 'exit', label: 'Exit' },
    ],
    edges: [
      { from: 'N-001', to: 'N-002' },
      { from: 'N-002', to: 'N-003' },
      { from: 'N-003', to: 'N-004' },
      { from: 'N-004', to: 'N-005' },
      { from: 'N-005', to: 'N-006', label: 'Yes' },
      { from: 'N-005', to: 'N-007', label: 'No' },
      { from: 'N-006', to: 'N-007' },
    ],
    version: 3,
    status: 'Paused',
    createdAt: at(-150, '09:00'),
    updatedAt: at(-4, '16:24'),
  },
  {
    id: 'JRN-002',
    name: 'Silk Hair repair routine, India',
    audienceId: 'AUD-006',
    nodes: [
      { id: 'N-101', type: 'trigger', label: 'Buys Silk Hair Repair Shampoo' },
      { id: 'N-102', type: 'audience', label: 'Salon-quality hair shoppers', config: { segmentId: 'SEG-008' } },
      { id: 'N-103', type: 'send', label: 'Repair routine email', config: { communicationId: 'COM-013' } },
      { id: 'N-104', type: 'wait', label: 'Wait 14 days', config: { waitDays: 14 } },
      { id: 'N-105', type: 'branch', label: 'Conditioner bought?', config: { splitPct: 50 } },
      { id: 'N-106', type: 'send', label: 'Repair routine social retarget', config: { communicationId: 'COM-012' } },
      { id: 'N-107', type: 'exit', label: 'Exit' },
    ],
    edges: [
      { from: 'N-101', to: 'N-102' },
      { from: 'N-102', to: 'N-103' },
      { from: 'N-103', to: 'N-104' },
      { from: 'N-104', to: 'N-105' },
      { from: 'N-105', to: 'N-106', label: 'No' },
      { from: 'N-105', to: 'N-107', label: 'Yes' },
      { from: 'N-106', to: 'N-107' },
    ],
    version: 2,
    status: 'Active',
    createdAt: at(-120, '09:00'),
    updatedAt: at(-7, '07:00'),
  },
  {
    id: 'JRN-003',
    name: 'Refill pouch pre-launch, UK',
    audienceId: 'AUD-004',
    nodes: [
      { id: 'N-201', type: 'trigger', label: 'Asks to hear about refills' },
      { id: 'N-202', type: 'audience', label: 'Refill pouch pre-pilot list', config: { audienceId: 'AUD-004' } },
      { id: 'N-203', type: 'send', label: 'You asked to hear first', config: { communicationId: 'COM-017' } },
      { id: 'N-204', type: 'wait', label: 'Wait 30 days', config: { waitDays: 30 } },
      { id: 'N-205', type: 'exit', label: 'Exit' },
    ],
    edges: [
      { from: 'N-201', to: 'N-202' },
      { from: 'N-202', to: 'N-203' },
      { from: 'N-203', to: 'N-204' },
      { from: 'N-204', to: 'N-205' },
    ],
    version: 1,
    status: 'Draft',
    createdAt: at(-40, '09:00'),
    updatedAt: at(-26, '09:00'),
  },
];
