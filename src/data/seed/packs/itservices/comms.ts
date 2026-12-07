/**
 * Halvern pack: communications, channel executions, approvals, crisis incidents and
 * journeys.
 *
 * The active crisis is grounded in the data set: DSP-03, the UK regulator's query on
 * email consent for Tidemark Home Connect under PECR (response due 2026-11-28), raised
 * after CASE-003, a marketing email sent without a recorded consent. CRI-002 freezes
 * the campaign whose send list the consent records contradict (CMP-005, the winter
 * offer whose first wave carried that email) and holds the UK retention email wave in
 * CMP-003, which stays live with no uptime claims as the data set says.
 *
 * The resolved crisis is CLM-006: the "blocks 99% of threats" claim expired on
 * 2026-09-30 while AST-005 was still running; the asset was retired and a statement
 * published.
 *
 * The rejection that cannot be waived is AST-004, the gigabit ad: refused under GRD-04
 * because CLM-005 is blocked (TST-004 measured 99.2% against 99.5%).
 *
 * The journeys are the data set's JRN-01 (paused in procurement since 2026-09-14,
 * resumes on the framework renewal event) and JRN-02 (trial to subscription: frequency
 * cap of three messages in seven days, a 5% holdout fixed at launch, consent skips
 * recorded). JRN-003 is invented.
 */

import type {
  Approval,
  ChannelExecution,
  ChannelExecutionStatus,
  Communication,
  CrisisIncident,
  Journey,
} from '../../../types';
import { BRAND, REGION, at, on } from './clock';

/* ------------------------------------------------------------------ */
/* Communications                                                      */
/* ------------------------------------------------------------------ */

const comm = (
  id: string,
  subject: string,
  commsType: Communication['commsType'],
  status: Communication['status'],
  audienceId: string,
  ownerStakeholderId: string,
  createdAt: string,
  updatedAt: string,
  extra: Partial<Pick<Communication, 'campaignActivityId' | 'contentId' | 'scheduledAt' | 'body' | 'classification'>> = {},
): Communication => ({
  id,
  subject,
  commsType,
  status,
  classification: extra.classification ?? 'Internal',
  ...extra,
  audienceId,
  ownerStakeholderId,
  createdAt,
  updatedAt,
});

export const communications: Communication[] = [
  comm('COM-001', 'Managed Core Service pilot announcement', 'external', 'Briefed', 'AUD-001', 'STK-006', at(-12, '09:00'), at(-12, '10:06'), { campaignActivityId: 'ACT-001', contentId: 'CNT-002', scheduledAt: on('2026-12-14', '08:00') }),
  comm('COM-002', 'MDR launch email, DE and NL', 'external', 'Scheduled', 'AUD-002', 'STK-007', at(-22, '09:00'), at(-3, '16:00'), { campaignActivityId: 'ACT-003', contentId: 'CNT-003', scheduledAt: on('2026-11-17', '07:00'), classification: 'Public' }),
  comm('COM-003', 'MDR detection results webinar invitation', 'external', 'Rework', 'AUD-002', 'STK-007', at(-15, '09:00'), at(-4, '10:24'), { campaignActivityId: 'ACT-005', contentId: 'CNT-004', scheduledAt: on('2026-11-24', '08:00') }),
  comm('COM-004', 'MDR account-based ads', 'external', 'Drafting', 'AUD-002', 'STK-007', at(-10, '09:00'), at(-2, '11:00'), { campaignActivityId: 'ACT-004', scheduledAt: on('2026-11-23', '08:00') }),
  comm('COM-005', 'Trial-to-subscription email, step 2', 'external', 'Completed', 'AUD-004', 'STK-007', on('2026-06-29', '09:00'), on('2026-09-30', '18:00'), { campaignActivityId: 'ACT-006', contentId: 'CNT-005', scheduledAt: on('2026-07-01', '08:00'), classification: 'Public' }),
  comm('COM-006', 'Retention email, winter wave', 'external', 'Paused', 'AUD-004', 'STK-007', at(-30, '09:00'), at(-9, '09:50'), { campaignActivityId: 'ACT-009', contentId: 'CNT-005', scheduledAt: at(-7, '08:00'), classification: 'Public' }),
  comm('COM-007', 'Retention paid social, UK', 'external', 'Live', 'AUD-004', 'STK-007', on('2026-08-03', '09:00'), at(-1, '10:00'), { campaignActivityId: 'ACT-007', contentId: 'CNT-007', scheduledAt: on('2026-08-07', '09:00'), classification: 'Public' }),
  comm('COM-008', 'Subscriptions page refresh', 'external', 'Completed', 'AUD-004', 'STK-007', on('2026-07-27', '09:00'), on('2026-09-11', '18:00'), { campaignActivityId: 'ACT-008', contentId: 'CNT-006', scheduledAt: on('2026-08-03', '09:00'), classification: 'Public' }),
  comm('COM-009', 'Home Connect Plus gigabit ad', 'external', 'Killed', 'AUD-004', 'STK-007', on('2026-10-29', '11:00'), on('2026-10-31', '17:00'), { campaignActivityId: 'ACT-007', contentId: 'CNT-008' }),
  comm('COM-010', 'Winter offer email, wave 1', 'external', 'Paused', 'AUD-004', 'STK-007', on('2026-10-06', '09:00'), at(-9, '09:45'), { campaignActivityId: 'ACT-012', contentId: 'CNT-009', scheduledAt: on('2026-10-13', '08:00'), classification: 'Public' }),
  comm('COM-011', 'Winter offer email, wave 2', 'external', 'Paused', 'AUD-004', 'STK-007', on('2026-10-20', '15:00'), at(-9, '09:46'), { campaignActivityId: 'ACT-012', contentId: 'CNT-009', scheduledAt: at(-2, '08:00'), classification: 'Public' }),
  comm('COM-012', 'Winter offer retail media with Thames Retail Group', 'external', 'Paused', 'AUD-004', 'STK-007', on('2026-10-02', '12:00'), at(-9, '09:47'), { campaignActivityId: 'ACT-013', contentId: 'CNT-010', scheduledAt: on('2026-10-06', '09:00'), classification: 'Public' }),
  comm('COM-013', 'ISO 27001 compliance hub', 'external', 'Live', 'AUD-002', 'STK-002', on('2026-05-28', '09:00'), on('2026-06-12', '09:00'), { campaignActivityId: 'ACT-015', contentId: 'CNT-011', scheduledAt: on('2026-06-01', '09:00'), classification: 'Public' }),
  comm('COM-014', 'Threat-blocking social ads, DE and NL', 'external', 'Archived', 'AUD-002', 'STK-007', on('2026-06-08', '09:00'), on('2026-10-01', '08:30'), { campaignActivityId: 'ACT-016', contentId: 'CNT-012', scheduledAt: on('2026-06-15', '09:00'), classification: 'Public' }),
  comm('COM-015', 'Regulated-sector account-based ads', 'external', 'Live', 'AUD-002', 'STK-007', on('2026-08-03', '09:00'), at(-1, '10:00'), { campaignActivityId: 'ACT-019', contentId: 'CNT-013', scheduledAt: on('2026-08-07', '09:00'), classification: 'Public' }),
  comm('COM-016', 'ISO 27001 certification press release', 'corporate', 'Completed', 'AUD-007', 'STK-008', on('2026-05-27', '09:00'), on('2026-06-02', '08:30'), { campaignActivityId: 'ACT-015', contentId: 'CNT-026', scheduledAt: on('2026-06-02', '08:00'), classification: 'Public' }),
  comm('COM-017', 'Cloud migration credit partner email', 'external', 'Completed', 'AUD-009', 'STK-007', on('2026-09-28', '09:00'), on('2026-10-31', '18:00'), { campaignActivityId: 'ACT-020', contentId: 'CNT-014', scheduledAt: on('2026-10-01', '08:00') }),
  comm('COM-018', 'Managed Services renewal email, France', 'external', 'Completed', 'AUD-001', 'STK-006', on('2026-01-26', '09:00'), on('2026-06-30', '18:00'), { campaignActivityId: 'ACT-022', contentId: 'CNT-015', scheduledAt: on('2026-02-03', '08:00'), classification: 'Public' }),
  comm('COM-019', 'Rivage volume rebate partner note (TP-05)', 'external', 'Live', 'AUD-009', 'STK-006', on('2026-10-05', '09:00'), at(-5, '09:00'), { campaignActivityId: 'ACT-026', contentId: 'CNT-016', scheduledAt: on('2026-10-06', '08:00') }),
  comm('COM-020', 'Cloud platform white paper download', 'external', 'Live', 'AUD-003', 'STK-007', on('2026-03-16', '09:00'), on('2026-07-01', '09:00'), { campaignActivityId: 'ACT-027', contentId: 'CNT-017', scheduledAt: on('2026-03-23', '09:00'), classification: 'Public' }),
  comm('COM-021', 'Cloud Migration Assessment offer email, FR and NL', 'external', 'Completed', 'AUD-003', 'STK-007', on('2026-03-30', '09:00'), on('2026-09-30', '18:00'), { campaignActivityId: 'ACT-028', contentId: 'CNT-018', scheduledAt: on('2026-04-07', '08:00'), classification: 'Public' }),
  comm('COM-022', 'Cloud Migration Assessment account-based ads', 'external', 'Live', 'AUD-003', 'STK-007', on('2026-10-01', '09:00'), at(-1, '10:00'), { campaignActivityId: 'ACT-030', scheduledAt: on('2026-10-06', '09:00') }),
  comm('COM-023', 'Preference centre relaunch email', 'external', 'In Review', 'AUD-004', 'STK-007', at(-10, '09:00'), at(-3, '10:05'), { campaignActivityId: 'ACT-031', contentId: 'CNT-019', scheduledAt: on('2026-11-24', '08:00') }),
  comm('COM-024', 'Holding statement: UK email consent query', 'corporate', 'Live', 'AUD-007', 'STK-004', at(-9, '09:05'), at(-9, '11:45'), {
    contentId: 'CNT-023',
    scheduledAt: at(-9, '11:45'),
    classification: 'Public',
    body: 'We have received a query from the UK data protection regulator about a marketing email sent to a Tidemark Home Connect customer without a recorded consent. We have paused Tidemark marketing email in the UK while every consent record on our lists is verified, and we will respond to the regulator by 28 November. Service to customers is not affected.',
  }),
  comm('COM-025', 'Statement: expired threat-blocking claim withdrawn', 'corporate', 'Completed', 'AUD-007', 'STK-004', on('2026-10-01', '09:10'), on('2026-10-01', '12:00'), {
    contentId: 'CNT-024',
    scheduledAt: on('2026-10-01', '12:00'),
    classification: 'Public',
    body: 'The claim that Halvern Secure "blocks 99% of threats" expired on 30 September 2026 and has been withdrawn from all our materials. Our current detection result is from test TST-002: 92% of the tested scenarios against a 90% target.',
  }),
  comm('COM-026', 'October engagement survey results', 'internal', 'Approved', 'AUD-006', 'STK-009', at(-6, '10:00'), at(-2, '15:00'), { contentId: 'CNT-025', scheduledAt: on('2026-11-12', '08:00') }),
  comm('COM-027', 'Zeeland Health case study launch', 'external', 'Killed', 'AUD-001', 'STK-006', on('2026-09-21', '10:00'), at(-25, '16:00'), { campaignActivityId: 'ACT-034', contentId: 'CNT-021', classification: 'Confidential' }),
  comm('COM-028', 'Small Business Connect early interest email', 'external', 'Idea', 'AUD-005', 'STK-007', at(-21, '10:00'), at(-18, '15:00'), { contentId: 'CNT-020' }),
  comm('COM-029', 'Cloud Platform Operations launch email, France', 'external', 'Drafting', 'AUD-003', 'STK-007', at(-14, '10:00'), at(-14, '10:05'), { campaignActivityId: 'ACT-010', contentId: 'CNT-027', classification: 'Confidential' }),
  comm('COM-030', 'Spring switch offer email', 'external', 'Archived', 'AUD-004', 'STK-007', on('2026-02-23', '10:00'), on('2026-06-01', '09:00'), { campaignActivityId: 'ACT-035', contentId: 'CNT-022', scheduledAt: on('2026-03-03', '08:00'), classification: 'Public' }),
  comm('COM-031', 'Spring switch retail media', 'external', 'Completed', 'AUD-004', 'STK-007', on('2026-03-02', '10:00'), on('2026-05-22', '18:00'), { campaignActivityId: 'ACT-036', scheduledAt: on('2026-03-09', '09:00') }),
  comm('COM-032', 'Managed Core Service one-pager for pilot accounts', 'external', 'In Review', 'AUD-001', 'STK-006', at(-34, '10:00'), at(-8, '14:00'), { campaignActivityId: 'ACT-002', contentId: 'CNT-001', scheduledAt: on('2027-01-18', '09:00') }),
];

/* ------------------------------------------------------------------ */
/* Channel executions                                                  */
/* ------------------------------------------------------------------ */

/**
 * `[communicationId, channelId, contentVersionId, status, scheduledAt]`. Every content
 * version is carried by at least one execution. CHX for CV-030 failed: the nl-NL
 * assessment email bounced at the provider and was not retried. CV-014 is the wave-1
 * email of 13 October, the send CASE-003 traces back to.
 */
const EXECUTION_ROWS: readonly [string, string, string, ChannelExecutionStatus, string][] = [
  ['COM-032', 'CHN-003', 'CV-001', 'draft', on('2027-01-18', '09:00')],
  ['COM-032', 'CHN-003', 'CV-002', 'draft', on('2027-01-18', '09:00')],
  ['COM-001', 'CHN-001', 'CV-003', 'draft', on('2026-12-14', '08:00')],
  ['COM-002', 'CHN-001', 'CV-004', 'queued', on('2026-11-17', '07:00')],
  ['COM-002', 'CHN-001', 'CV-005', 'queued', on('2026-11-17', '07:00')],
  ['COM-002', 'CHN-001', 'CV-006', 'queued', on('2026-11-17', '07:05')],
  ['COM-003', 'CHN-006', 'CV-007', 'draft', on('2026-11-24', '08:00')],
  ['COM-003', 'CHN-006', 'CV-008', 'draft', on('2026-11-24', '08:00')],
  ['COM-005', 'CHN-001', 'CV-009', 'sent', on('2026-07-01', '08:00')],
  ['COM-006', 'CHN-001', 'CV-010', 'queued', at(-7, '08:00')],
  ['COM-008', 'CHN-003', 'CV-011', 'sent', on('2026-08-03', '09:00')],
  ['COM-007', 'CHN-002', 'CV-012', 'sending', at(-1, '10:00')],
  ['COM-009', 'CHN-002', 'CV-013', 'draft', on('2026-11-02', '09:00')],
  ['COM-010', 'CHN-001', 'CV-014', 'sent', on('2026-10-13', '08:00')],
  ['COM-011', 'CHN-001', 'CV-015', 'queued', at(-2, '08:00')],
  ['COM-012', 'CHN-003', 'CV-016', 'queued', on('2026-10-06', '09:00')],
  ['COM-013', 'CHN-003', 'CV-017', 'sent', on('2026-06-01', '09:00')],
  ['COM-013', 'CHN-003', 'CV-018', 'sent', on('2026-06-08', '11:00')],
  ['COM-013', 'CHN-003', 'CV-019', 'sent', on('2026-06-12', '10:00')],
  ['COM-014', 'CHN-002', 'CV-020', 'sent', on('2026-06-15', '09:00')],
  ['COM-014', 'CHN-002', 'CV-021', 'sent', on('2026-06-15', '09:00')],
  ['COM-015', 'CHN-002', 'CV-022', 'sending', at(-1, '10:00')],
  ['COM-017', 'CHN-001', 'CV-023', 'sent', on('2026-10-01', '08:00')],
  ['COM-018', 'CHN-001', 'CV-024', 'sent', on('2026-02-03', '08:00')],
  ['COM-018', 'CHN-001', 'CV-025', 'sent', on('2026-04-07', '08:00')],
  ['COM-019', 'CHN-001', 'CV-026', 'sent', on('2026-10-06', '08:00')],
  ['COM-020', 'CHN-003', 'CV-027', 'sent', on('2026-03-23', '09:00')],
  ['COM-020', 'CHN-003', 'CV-028', 'sent', on('2026-07-01', '09:30')],
  ['COM-021', 'CHN-001', 'CV-029', 'sent', on('2026-04-07', '08:00')],
  ['COM-021', 'CHN-001', 'CV-030', 'failed', on('2026-04-07', '08:05')],
  ['COM-023', 'CHN-001', 'CV-031', 'draft', on('2026-11-24', '08:00')],
  ['COM-023', 'CHN-001', 'CV-032', 'draft', on('2026-11-24', '08:00')],
  ['COM-028', 'CHN-001', 'CV-033', 'draft', on('2026-12-01', '08:00')],
  ['COM-028', 'CHN-001', 'CV-034', 'draft', on('2026-12-01', '08:00')],
  ['COM-027', 'CHN-003', 'CV-035', 'draft', on('2026-11-25', '09:00')],
  ['COM-030', 'CHN-001', 'CV-036', 'sent', on('2026-03-03', '08:00')],
  ['COM-030', 'CHN-001', 'CV-037', 'sent', on('2026-05-12', '08:00')],
  ['COM-024', 'CHN-004', 'CV-038', 'sent', at(-9, '11:45')],
  ['COM-024', 'CHN-003', 'CV-038', 'sent', at(-9, '11:50')],
  ['COM-025', 'CHN-004', 'CV-039', 'sent', on('2026-10-01', '12:00')],
  ['COM-026', 'CHN-005', 'CV-040', 'queued', on('2026-11-12', '08:00')],
  ['COM-026', 'CHN-005', 'CV-041', 'queued', on('2026-11-12', '08:00')],
  ['COM-016', 'CHN-004', 'CV-042', 'sent', on('2026-06-02', '08:00')],
  ['COM-016', 'CHN-004', 'CV-043', 'sent', on('2026-06-02', '08:05')],
  ['COM-029', 'CHN-001', 'CV-044', 'draft', on('2027-04-12', '08:00')],
];

const DAY_MS = 86_400_000;
const CLOCK_END = at(-1, '18:00');

export const channelExecutions: ChannelExecution[] = EXECUTION_ROWS.map(
  ([communicationId, channelId, contentVersionId, status, scheduledAt], i) => {
    const proposed = new Date(Date.parse(scheduledAt) - 2 * DAY_MS).toISOString().replace('.000', '');
    const createdAt = proposed < CLOCK_END ? proposed : CLOCK_END;
    const updatedAt = scheduledAt < CLOCK_END ? (scheduledAt > createdAt ? scheduledAt : createdAt) : createdAt;
    return {
      id: `CHX-${String(i + 1).padStart(3, '0')}`,
      communicationId,
      channelId,
      contentVersionId,
      scheduledAt,
      status,
      createdAt,
      updatedAt,
    };
  },
);

/* ------------------------------------------------------------------ */
/* Approvals                                                           */
/* ------------------------------------------------------------------ */

const approval = (
  id: string,
  subjectEntity: Approval['subjectEntity'],
  subjectId: string,
  workflowStageId: string,
  approverStakeholderId: string,
  status: Approval['status'],
  createdAt: string,
  slaDueAt: string,
  extra: Partial<Pick<Approval, 'subjectVersionId' | 'decidedAt' | 'comment'>> & { updatedAt?: string } = {},
): Approval => {
  const { updatedAt, ...rest } = extra;
  return {
    id,
    subjectEntity,
    subjectId,
    ...rest,
    workflowStageId,
    approverStakeholderId,
    status,
    slaDueAt,
    createdAt,
    updatedAt: updatedAt ?? rest.decidedAt ?? createdAt,
  };
};

export const approvals: Approval[] = [
  // Brief sign-off (CMO).
  approval('APR-001', 'Brief', 'BRF-001', 'WFS-004', 'STK-001', 'Approved', at(-36, '09:00'), at(-35, '09:00'), { decidedAt: at(-35, '08:30'), comment: 'Approved. The pilot waits for the G5 decision; no launch activity before it.' }),
  approval('APR-002', 'Brief', 'BRF-002', 'WFS-004', 'STK-001', 'Approved', at(-27, '09:00'), at(-26, '09:00'), { decidedAt: at(-26, '08:15'), comment: 'Approved. MDR is live at G5 and launch eligible; detection results cite TST-002 only.' }),
  approval('APR-003', 'Brief', 'BRF-003', 'WFS-004', 'STK-001', 'Approved', at(-137, '09:00'), at(-136, '09:00'), { decidedAt: at(-136, '08:40'), comment: 'Approved. No uptime claims while CLM-005 is blocked.' }),
  approval('APR-004', 'Brief', 'BRF-004', 'WFS-004', 'STK-001', 'Approved', at(-60, '09:00'), at(-59, '09:00'), { decidedAt: at(-59, '10:00') }),
  approval('APR-005', 'Brief', 'BRF-005', 'WFS-004', 'STK-001', 'Approved', at(-170, '09:00'), at(-169, '09:00'), { decidedAt: at(-169, '08:50') }),
  approval('APR-006', 'Brief', 'BRF-007', 'WFS-004', 'STK-001', 'In Review', at(-3, '09:00'), at(1, '09:00'), { comment: 'Reading against the DSP-03 response before signing.' }),

  // Content.
  approval('APR-007', 'Content', 'CNT-001', 'WFS-006', 'STK-003', 'In Review', at(-30, '10:00'), on('2026-11-20', '17:00'), { subjectVersionId: 'CV-001', comment: 'Held for full review LR-001: CLM-003 (average response under 15 minutes for critical incidents; Q3 2026 data shows 13 minutes) is in legal review, due 2026-11-20. Not selectable until approved (POL-004).', updatedAt: at(-8, '14:00') }),
  approval('APR-008', 'Content', 'CNT-003', 'WFS-003', 'STK-001', 'Approved', at(-22, '10:00'), at(-21, '10:00'), { subjectVersionId: 'CV-004', decidedAt: at(-20, '16:00'), comment: 'Approved: TST-002 cited with the tested scenarios; CLM-001 used with its scope.' }),
  approval('APR-009', 'Content', 'CNT-004', 'WFS-001', 'STK-002', 'Changes Requested', at(-14, '10:00'), at(-14, '12:00'), { subjectVersionId: 'CV-007', decidedAt: at(-13, '09:30'), comment: 'POL-008 (GRD-07): "blocks 99% of threats" is the expired CLM-006 (2026-09-30). Restate as the TST-002 result for the tested scenarios (POL-007).' }),
  approval('APR-010', 'Content', 'CNT-005', 'WFS-003', 'STK-001', 'Approved', at(-31, '10:00'), at(-30, '10:00'), { subjectVersionId: 'CV-010', decidedAt: at(-30, '09:00') }),
  approval('APR-011', 'Content', 'CNT-008', 'WFS-006', 'STK-003', 'Rejected', on('2026-10-30', '09:00'), on('2026-11-01', '09:00'), { subjectVersionId: 'CV-013', decidedAt: on('2026-10-31', '16:30'), comment: 'Rejected under POL-005 (GRD-04): "gigabit with 99.9% uptime" relies on CLM-005, which is blocked (LR-002) because TST-004 measured 99.2% against a 99.5% target. Non-waivable; the fast-track request is refused. Nothing changes until the retest on 2026-12-15.' }),
  approval('APR-012', 'Content', 'CNT-009', 'WFS-003', 'STK-001', 'Approved', on('2026-10-07', '10:00'), on('2026-10-08', '10:00'), { subjectVersionId: 'CV-014', decidedAt: on('2026-10-08', '09:15') }),
  approval('APR-013', 'Content', 'CNT-011', 'WFS-006', 'STK-003', 'Approved', on('2026-05-28', '10:00'), on('2026-05-30', '10:00'), { subjectVersionId: 'CV-017', decidedAt: on('2026-05-29', '15:00'), comment: 'Approved: certificate number, dates and scope match LGL-003.' }),
  approval('APR-014', 'Content', 'CNT-012', 'WFS-003', 'STK-001', 'Expired', on('2026-06-09', '10:00'), on('2026-06-10', '10:00'), { subjectVersionId: 'CV-020', comment: 'Lapsed with CLM-006 on 2026-09-30. The ad and AST-005 were retired; linked campaign CMP-006 carries the warning (POL-008).', updatedAt: on('2026-10-01', '08:30') }),
  approval('APR-015', 'Content', 'CNT-017', 'WFS-006', 'STK-003', 'Approved', on('2026-03-18', '10:00'), on('2026-03-20', '10:00'), { subjectVersionId: 'CV-027', decidedAt: on('2026-03-19', '16:00'), comment: 'Approved with a warning: CLM-002 renewal is due 2026-12-31, the day AST-002 expires. Renew the claim first (POL-003).', updatedAt: on('2026-07-01', '09:00') }),
  approval('APR-016', 'Content', 'CNT-018', 'WFS-003', 'STK-001', 'Approved', on('2026-03-31', '10:00'), on('2026-04-01', '10:00'), { subjectVersionId: 'CV-029', decidedAt: on('2026-04-01', '09:00') }),
  approval('APR-017', 'Content', 'CNT-019', 'WFS-003', 'STK-001', 'In Review', at(-9, '10:00'), at(-2, '17:00'), { subjectVersionId: 'CV-031', comment: 'Waiting on legal to confirm the per-brand consent wording.', updatedAt: at(-3, '10:05') }),
  approval('APR-018', 'Content', 'CNT-020', 'WFS-001', 'STK-001', 'Approved', at(-20, '10:00'), at(-20, '12:00'), { subjectVersionId: 'CV-033', decidedAt: at(-20, '11:10'), comment: 'Fast track: no claim, low risk. Sample check passed (FR-X3.02).' }),
  approval('APR-019', 'Content', 'CNT-021', 'WFS-003', 'STK-006', 'Withdrawn', on('2026-09-22', '10:00'), on('2026-09-23', '10:00'), { subjectVersionId: 'CV-035', comment: 'Withdrawn when CMP-011 was cancelled: Zeeland Health has an open service credit claim (DSP-01, hearing 2026-11-20).', updatedAt: at(-25, '16:00') }),
  approval('APR-020', 'Content', 'CNT-023', 'WFS-016', 'STK-004', 'Approved', at(-9, '11:00'), at(-9, '11:30'), { subjectVersionId: 'CV-038', decidedAt: at(-9, '11:25') }),
  approval('APR-021', 'Content', 'CNT-023', 'WFS-017', 'STK-003', 'Approved', at(-9, '11:00'), at(-9, '11:30'), { subjectVersionId: 'CV-038', decidedAt: at(-9, '11:28'), comment: 'Cleared: states the facts of DSP-03 and the response date, admits nothing beyond them.' }),
  approval('APR-022', 'Content', 'CNT-026', 'WFS-002', 'STK-002', 'Approved', on('2026-05-27', '11:00'), on('2026-05-28', '11:00'), { subjectVersionId: 'CV-042', decidedAt: on('2026-05-28', '09:00') }),
  approval('APR-023', 'Content', 'CNT-024', 'WFS-016', 'STK-004', 'Approved', on('2026-10-01', '11:00'), on('2026-10-01', '11:30'), { subjectVersionId: 'CV-039', decidedAt: on('2026-10-01', '11:40') }),
  approval('APR-028', 'Content', 'CNT-025', 'WFS-002', 'STK-004', 'Approved', at(-5, '10:00'), at(-4, '10:00'), { subjectVersionId: 'CV-040', decidedAt: at(-4, '09:00') }),

  // Campaigns.
  approval('APR-024', 'Campaign', 'CMP-002', 'WFS-007', 'STK-001', 'Approved', at(-5, '10:00'), at(-4, '10:00'), { decidedAt: at(-3, '16:00'), comment: 'Go-live signed: PD-HS-01 is live at G5 with its next review on 2027-02-28.' }),
  approval('APR-025', 'Campaign', 'CMP-010', 'WFS-006', 'STK-003', 'Escalated', at(-6, '10:00'), at(-1, '12:00'), { comment: 'Escalated to the CMO: the relaunch must show consent per brand and channel and log every skip (POL-010, POL-011) before go-live, and the DSP-03 response is due 2026-11-28.', updatedAt: at(-1, '14:00') }),
  approval('APR-026', 'Campaign', 'CMP-001', 'WFS-007', 'STK-001', 'Requested', at(-2, '10:00'), at(5, '10:00'), { comment: 'Requested for planning only: the campaign cannot activate while PD-HM-01 is at G4 (next gate 2026-12-10).' }),

  // Communications.
  approval('APR-027', 'Communication', 'COM-024', 'WFS-010', 'STK-005', 'Approved', at(-9, '11:30'), at(-9, '12:00'), { decidedAt: at(-9, '11:35') }),
  approval('APR-029', 'Communication', 'COM-023', 'WFS-010', 'STK-005', 'Requested', at(-1, '09:00'), at(1, '09:00')),

  // Crisis.
  approval('APR-030', 'CrisisIncident', 'CRI-002', 'WFS-016', 'STK-004', 'Approved', at(-9, '08:45'), at(-9, '09:15'), { decidedAt: at(-9, '09:00'), comment: 'Freeze of UK Tidemark marketing email cleared for the duration of the consent verification.' }),
];

/* ------------------------------------------------------------------ */
/* Crisis incidents                                                    */
/* ------------------------------------------------------------------ */

export const crisisIncidents: CrisisIncident[] = [
  {
    id: 'CRI-001',
    title: 'Expired threat-blocking claim in a live social ad',
    severity: 'Medium',
    status: 'Resolved',
    classification: 'Public',
    summary:
      'CLM-006 ("blocks 99% of threats") expired on 2026-09-30 while AST-005 was still running in Germany and the Netherlands. The ad was retired the next morning, removed from channel pickers, and a statement published giving the current TST-002 result (92% for the tested scenarios against a 90% target).',
    holdingStatementContentId: 'CNT-024',
    warRoomStakeholderIds: ['STK-004', 'STK-003', 'STK-002', 'STK-001'],
    affectedBrandIds: [BRAND.secure],
    affectedRegionIds: [REGION.de, REGION.nl],
    declaredAt: on('2026-10-01', '08:10'),
    resolvedAt: on('2026-10-02', '12:00'),
    createdAt: on('2026-10-01', '08:10'),
    updatedAt: on('2026-10-02', '12:00'),
  },
  {
    id: 'CRI-002',
    title: 'UK regulator query on Tidemark email consent (PECR)',
    severity: 'High',
    status: 'Active',
    classification: 'Public',
    summary:
      'The UK data protection regulator has asked about a Tidemark Home Connect marketing email sent without a recorded consent (CASE-003, legal matter DSP-03, provision EUR 25k, response due 2026-11-28). The winter offer\'s first wave on 13 October carried it. UK Tidemark marketing email is frozen while every consent record is verified; service messages continue.',
    holdingStatementContentId: 'CNT-023',
    warRoomStakeholderIds: ['STK-004', 'STK-003', 'STK-001', 'STK-011', 'STK-007'],
    affectedBrandIds: [BRAND.tidemark],
    affectedRegionIds: [REGION.uk],
    declaredAt: at(-9, '08:40'),
    createdAt: at(-9, '08:40'),
    updatedAt: at(-1, '09:00'),
  },
];

/* ------------------------------------------------------------------ */
/* Journeys                                                            */
/* ------------------------------------------------------------------ */

export const journeys: Journey[] = [
  {
    id: 'JRN-001',
    name: 'Account expansion: Cloud Platform Operations at Seine Logistique (RT-02)',
    audienceId: 'AUD-003',
    nodes: [
      { id: 'N-001', type: 'trigger', label: 'Expansion opportunity opened on RT-02' },
      { id: 'N-002', type: 'audience', label: 'Seine Logistique buying committee', config: { segmentId: 'SEG-002' } },
      { id: 'N-003', type: 'send', label: 'Cloud platform white paper', config: { communicationId: 'COM-020' } },
      { id: 'N-004', type: 'wait', label: 'Wait 30 days', config: { waitDays: 30 } },
      { id: 'N-005', type: 'condition', label: 'Framework renewal recorded?', config: { condition: 'account.RT-02.event = framework_renewal' } },
      { id: 'N-006', type: 'send', label: 'Assessment offer', config: { communicationId: 'COM-021' } },
      { id: 'N-007', type: 'exit', label: 'Hand to the account team' },
    ],
    edges: [
      { from: 'N-001', to: 'N-002' },
      { from: 'N-002', to: 'N-003' },
      { from: 'N-003', to: 'N-004' },
      { from: 'N-004', to: 'N-005' },
      { from: 'N-005', to: 'N-006', label: 'Yes' },
      { from: 'N-005', to: 'N-004', label: 'No, still in procurement' },
      { from: 'N-006', to: 'N-007' },
    ],
    version: 2,
    status: 'Paused',
    createdAt: on('2026-06-01', '09:00'),
    updatedAt: on('2026-09-14', '10:00'),
  },
  {
    id: 'JRN-002',
    name: 'Trial to subscription, UK households',
    audienceId: 'AUD-004',
    nodes: [
      { id: 'N-101', type: 'trigger', label: 'Trial start (2,140 households in October)' },
      { id: 'N-102', type: 'audience', label: 'Trial households', config: { segmentId: 'SEG-006' } },
      { id: 'N-103', type: 'condition', label: 'Recorded Tidemark email consent?', config: { condition: 'consent.brand = Tidemark Home Connect AND consent.channel = email AND consent.source IS NOT NULL' } },
      { id: 'N-104', type: 'exit', label: 'Skipped and recorded (310 in October)' },
      { id: 'N-105', type: 'branch', label: 'Holdout 5%, fixed at launch (107 households)', config: { splitPct: 5 } },
      { id: 'N-106', type: 'send', label: 'Trial halfway email', config: { communicationId: 'COM-005' } },
      { id: 'N-107', type: 'wait', label: 'Frequency cap: at most 3 messages in 7 days', config: { waitDays: 7 } },
      { id: 'N-108', type: 'send', label: 'Stay connected email', config: { communicationId: 'COM-006' } },
      { id: 'N-109', type: 'exit', label: 'Subscribed or trial ended' },
    ],
    edges: [
      { from: 'N-101', to: 'N-102' },
      { from: 'N-102', to: 'N-103' },
      { from: 'N-103', to: 'N-104', label: 'No' },
      { from: 'N-103', to: 'N-105', label: 'Yes' },
      { from: 'N-105', to: 'N-109', label: 'Holdout' },
      { from: 'N-105', to: 'N-106', label: 'Treatment' },
      { from: 'N-106', to: 'N-107' },
      { from: 'N-107', to: 'N-108' },
      { from: 'N-108', to: 'N-109' },
    ],
    version: 4,
    status: 'Active',
    createdAt: on('2026-06-22', '09:00'),
    updatedAt: at(-9, '09:50'),
  },
  {
    id: 'JRN-003',
    name: 'MDR evaluation to proposal, DE and NL',
    audienceId: 'AUD-002',
    nodes: [
      { id: 'N-201', type: 'trigger', label: 'MDR launch email opened' },
      { id: 'N-202', type: 'audience', label: 'Regulated-sector security buyers', config: { audienceId: 'AUD-002' } },
      { id: 'N-203', type: 'send', label: 'Launch email', config: { communicationId: 'COM-002' } },
      { id: 'N-204', type: 'wait', label: 'Wait 14 days', config: { waitDays: 14 } },
      { id: 'N-205', type: 'send', label: 'Detection results webinar invitation', config: { communicationId: 'COM-003' } },
      { id: 'N-206', type: 'exit', label: 'Hand to Halvern Secure sales' },
    ],
    edges: [
      { from: 'N-201', to: 'N-202' },
      { from: 'N-202', to: 'N-203' },
      { from: 'N-203', to: 'N-204' },
      { from: 'N-204', to: 'N-205' },
      { from: 'N-205', to: 'N-206' },
    ],
    version: 1,
    status: 'Draft',
    createdAt: at(-20, '09:00'),
    updatedAt: at(-4, '11:00'),
  },
];
