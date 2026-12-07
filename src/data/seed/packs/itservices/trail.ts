/**
 * Halvern pack: notifications, the audit trail and the agent execution ledger.
 *
 * The CRI-002 trail runs in the order it could have happened: declared at 08:40, the
 * agent's conflict scan at 08:52, the campaign and its sends frozen from 09:40, the
 * holding statement cleared and published by 11:45. The freeze names the incident and
 * the contradiction, not "paused by request".
 *
 * A4's twelve versions are the agent-produced content in the pack; five are still
 * waiting for a person (CV-002, CV-003, CV-008, CV-032, CV-044), which is the
 * "proposed, not authored" queue. Acceptance is derived from what people did with the
 * versions, never stored.
 */

import type { AgentRun, AuditRecord, Notification } from '../../../types';
import { at, on } from './clock';

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

const note = (
  id: string,
  recipientStakeholderId: string,
  notifKind: Notification['notifKind'],
  subjectEntity: Notification['subjectEntity'],
  subjectId: string,
  message: string,
  read: boolean,
  stamp: string,
): Notification => ({
  id,
  recipientStakeholderId,
  notifKind,
  subjectEntity,
  subjectId,
  message,
  read,
  at: stamp,
  createdAt: stamp,
  updatedAt: stamp,
});

export const notifications: Notification[] = [
  note('NTF-001', 'STK-004', 'crisis', 'CrisisIncident', 'CRI-002', 'CRI-002 declared: UK regulator query on Tidemark email consent (DSP-03). Response due 2026-11-28.', true, at(-9, '08:41')),
  note('NTF-002', 'STK-007', 'crisis', 'Campaign', 'CMP-005', 'CMP-005 paused under CRI-002: its send list contradicts the consent records under review. Wave 2 and the retail media flight are held.', true, at(-9, '09:41')),
  note('NTF-003', 'STK-001', 'crisis', 'CrisisIncident', 'CRI-002', 'Consent conflict: four UK Tidemark sends in CMP-003 and CMP-005 fell inside the freeze and are held. CMP-003 stays live.', false, at(-9, '09:51')),
  note('NTF-004', 'STK-003', 'crisis', 'Content', 'CNT-023', 'Holding statement for CRI-002 needs legal clearance within 30 minutes.', true, at(-9, '11:00')),
  note('NTF-005', 'STK-008', 'crisis', 'CoverageItem', 'COV-003', 'Northern Consumer Post has run the consent story. The holding statement is live; route questions to the crisis lead.', true, at(-8, '08:00')),
  note('NTF-006', 'STK-001', 'sla-breach', 'Approval', 'APR-017', 'Brand approval for the preference centre page (CNT-019) passed its SLA on 3 November.', false, at(-2, '17:05')),
  note('NTF-007', 'STK-001', 'approval-due', 'Approval', 'APR-025', 'Escalated to you: CMP-010 cannot go live until consent choices per brand and channel are shown (POL-010, POL-011).', false, at(-1, '14:00')),
  note('NTF-008', 'STK-003', 'approval-due', 'Approval', 'APR-007', 'LR-001 review of CLM-003 is due 2026-11-20. AST-001 stays held until it closes.', true, at(-8, '14:05')),
  note('NTF-009', 'STK-005', 'approval-due', 'Approval', 'APR-029', 'Executive sign-off requested for the preference centre email (COM-023).', false, at(-1, '09:00')),
  note('NTF-010', 'STK-002', 'asset-expiry', 'Asset', 'AST-002', 'AST-002 cloud platform white paper expires 2026-12-31, the day the CLM-002 SOC 2 renewal report is due. Renew the claim first.', false, at(-3, '07:00')),
  note('NTF-011', 'STK-007', 'asset-expiry', 'Asset', 'AST-010', 'Winter offer key visual rights end 2026-12-15, with the TP-04 window.', false, at(-1, '07:00')),
  note('NTF-012', 'STK-002', 'asset-expiry', 'Asset', 'AST-005', 'AST-005 retired: CLM-006 expired on 2026-09-30. CMP-006 shows a warning.', true, on('2026-10-01', '08:35')),
  note('NTF-013', 'STK-002', 'assignment', 'Content', 'CNT-004', 'Rework: remove the expired "99% of threats" claim from the MDR webinar invitation (APR-009).', true, at(-13, '09:35')),
  note('NTF-014', 'STK-006', 'assignment', 'Campaign', 'CMP-001', 'CMP-001 stays blocked until PD-HM-01 reaches G5 (next gate 2026-12-10).', false, at(-2, '10:05')),
  note('NTF-015', 'STK-002', 'approval-due', 'ContentVersion', 'CV-008', 'The agent\'s refinement of the webinar invitation is waiting for your review.', false, at(-4, '10:30')),
  note('NTF-016', 'STK-011', 'sla-breach', 'ChannelExecution', 'CHX-030', 'The nl-NL assessment email bounced at the provider and was not retried.', true, on('2026-04-07', '08:10')),
];

/* ------------------------------------------------------------------ */
/* Audit trail                                                         */
/* ------------------------------------------------------------------ */

const audit = (
  id: string,
  actorStakeholderId: string,
  action: string,
  entityType: AuditRecord['entityType'],
  entityId: string,
  stamp: string,
  detail: string,
): AuditRecord => ({
  id,
  actorStakeholderId,
  action,
  entityType,
  entityId,
  at: stamp,
  detail,
  createdAt: stamp,
  updatedAt: stamp,
});

export const auditRecords: AuditRecord[] = [
  audit('ADT-001', 'STK-004', 'crisis.declared', 'CrisisIncident', 'CRI-002', at(-9, '08:40'), 'Declared after the UK regulator\'s query on email consent for Tidemark Home Connect (DSP-03), raised by CASE-003: a marketing email sent without a recorded consent.'),
  audit('ADT-002', 'STK-004', 'campaign.paused', 'Campaign', 'CMP-005', at(-9, '09:40'), 'Paused under CRI-002: the winter offer send list contradicts the consent records under review, and wave 1 on 13 October carried the email in CASE-003.'),
  audit('ADT-003', 'STK-004', 'communication.paused', 'Communication', 'COM-010', at(-9, '09:45'), 'Held under CRI-002: remaining wave 1 batches stop until consent is verified.'),
  audit('ADT-004', 'STK-004', 'communication.paused', 'Communication', 'COM-011', at(-9, '09:46'), 'Held under CRI-002: wave 2 was due on 3 November.'),
  audit('ADT-005', 'STK-004', 'communication.paused', 'Communication', 'COM-012', at(-9, '09:47'), 'Held under CRI-002: the retail media flight directs to the same email capture.'),
  audit('ADT-006', 'STK-004', 'communication.paused', 'Communication', 'COM-006', at(-9, '09:50'), 'Held under CRI-002: UK Tidemark marketing email. CMP-003 stays live on social and web.'),
  audit('ADT-007', 'STK-004', 'communication.published', 'Communication', 'COM-024', at(-9, '11:45'), 'Holding statement for CRI-002 published after crisis lead and legal clearance (APR-020, APR-021).'),
  audit('ADT-008', 'STK-003', 'approval.approved', 'Approval', 'APR-021', at(-9, '11:28'), 'Legal cleared the CRI-002 holding statement.'),
  audit('ADT-009', 'STK-003', 'approval.rejected', 'Approval', 'APR-011', on('2026-10-31', '16:30'), 'Rejected under POL-005 (GRD-04): CLM-005 is blocked; TST-004 measured 99.2% against 99.5%. Fast track refused.'),
  audit('ADT-010', 'STK-002', 'asset.expired', 'Asset', 'AST-005', on('2026-10-01', '08:30'), 'CLM-006 expired on 2026-09-30. Asset retired and removed from channel pickers; CMP-006 shows a warning.'),
  audit('ADT-011', 'STK-004', 'crisis.declared', 'CrisisIncident', 'CRI-001', on('2026-10-01', '08:10'), 'Expired threat-blocking claim found in a live social ad (AST-005).'),
  audit('ADT-012', 'STK-004', 'crisis.resolved', 'CrisisIncident', 'CRI-001', on('2026-10-02', '12:00'), 'Ad retired, statement published, coverage neutral.'),
  audit('ADT-013', 'STK-001', 'campaign.cancelled', 'Campaign', 'CMP-011', at(-25, '16:00'), 'Cancelled: Zeeland Health\'s service credit claim (DSP-01, EUR 420k, provision EUR 180k) is open; hearing on 2026-11-20.'),
  audit('ADT-014', 'STK-001', 'approval.approved', 'Approval', 'APR-024', at(-3, '16:00'), 'CMP-002 go-live signed: PD-HS-01 is live at G5.'),
  audit('ADT-015', 'STK-007', 'campaign.completed', 'Campaign', 'CMP-007', at(-4, '17:00'), 'TP-02 window closed on 2026-10-31: planned 300, actual 240 (EUR thousands). Final uplift to be confirmed with Finance.'),
  audit('ADT-016', 'STK-002', 'content.rework', 'Content', 'CNT-004', at(-13, '09:30'), 'Changes requested under POL-008: expired CLM-006 claim in the webinar invitation.'),
  audit('ADT-017', 'STK-011', 'execution.failed', 'ChannelExecution', 'CHX-030', on('2026-04-07', '08:06'), 'Provider rejected the nl-NL batch; not retried.'),
  audit('ADT-018', 'STK-001', 'budget.reallocation.requested', 'Budget', 'BUD-002', at(-6, '10:00'), 'REA-01: move 300 (EUR thousands) from Halvern Cloud to Tidemark Home Connect. Between brands this needs enterprise approval (SC-14); pending.'),
  audit('ADT-019', 'STK-003', 'approval.escalated', 'Approval', 'APR-025', at(-1, '14:00'), 'Escalated to the CMO: consent choices per brand and channel missing from the relaunch.'),
  audit('ADT-020', 'STK-007', 'campaign.submitted', 'Campaign', 'CMP-010', at(-6, '10:00'), 'Submitted for brand and legal review.'),
  audit('ADT-021', 'STK-007', 'content.discarded', 'Content', 'CNT-008', on('2026-10-31', '17:00'), 'Gigabit ad discarded after the POL-005 rejection. CMP-003 continues with no uptime claims.'),
  audit('ADT-022', 'STK-003', 'suppression.added', 'SuppressionEntry', 'SUP-002', at(-9, '09:10'), 'CASE-003 household suppressed as a legal complaint.'),
  audit('ADT-023', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-002', at(-3, '16:05'), 'Ready to launch on 2026-11-16 in Germany and the Netherlands.'),
  audit('ADT-024', 'STK-006', 'activity.blocked', 'CampaignActivity', 'ACT-001', at(-30, '10:00'), 'Blocked: PD-HM-01 is at G4, not live at G5 (SC-03).'),
];

/* ------------------------------------------------------------------ */
/* Agent execution ledger                                              */
/* ------------------------------------------------------------------ */

/** `[runId, contentId, producedVersionId, startedAt, finishedAt, confidence, requester, outcome]` */
const A4_PRODUCTIONS: readonly [string, string, string, string, string, number, string, string][] = [
  ['ARN-001', 'CNT-001', 'CV-002', at(-8, '13:56'), at(-8, '14:00'), 0.81, 'STK-002', 'Localised the Managed Core Service one-pager into de-DE, keeping the Q3 2026 measured figure and the contract-schedule sentence.'],
  ['ARN-002', 'CNT-002', 'CV-003', at(-12, '10:02'), at(-12, '10:06'), 0.72, 'STK-006', 'Drafted the pilot invitation for the IT champion persona with no response-time figure.'],
  ['ARN-003', 'CNT-003', 'CV-005', at(-20, '10:00'), at(-20, '10:04'), 0.86, 'STK-002', 'Localised the MDR launch email into de-DE with the TST-002 reference kept verbatim.'],
  ['ARN-004', 'CNT-003', 'CV-006', at(-20, '10:10'), at(-20, '10:14'), 0.84, 'STK-002', 'Localised the MDR launch email into nl-NL with the TST-002 reference kept verbatim.'],
  ['ARN-005', 'CNT-004', 'CV-008', at(-4, '10:20'), at(-4, '10:24'), 0.69, 'STK-002', 'Removed the expired CLM-006 claim and restated detection as the TST-002 result for the tested scenarios.'],
  ['ARN-006', 'CNT-009', 'CV-015', on('2026-10-20', '14:56'), on('2026-10-20', '15:00'), 0.78, 'STK-007', 'Produced a second-wave variant of the winter offer email for the subscriber persona.'],
  ['ARN-007', 'CNT-011', 'CV-018', on('2026-06-08', '10:01'), on('2026-06-08', '10:05'), 0.88, 'STK-002', 'Localised the ISO 27001 sheet into de-DE using LGL-004.'],
  ['ARN-008', 'CNT-011', 'CV-019', on('2026-06-12', '08:56'), on('2026-06-12', '09:00'), 0.87, 'STK-002', 'Localised the ISO 27001 sheet into nl-NL with the certificate number and dates kept verbatim.'],
  ['ARN-009', 'CNT-017', 'CV-028', on('2026-07-01', '08:55'), on('2026-07-01', '09:00'), 0.83, 'STK-002', 'Localised the white paper summary into fr-FR with the SOC 2 report period and NDA condition.'],
  ['ARN-010', 'CNT-019', 'CV-032', at(-3, '10:01'), at(-3, '10:05'), 0.74, 'STK-007', 'Produced a plain-English variant of the preference centre page for the household member persona.'],
  ['ARN-011', 'CNT-026', 'CV-043', on('2026-06-02', '07:55'), on('2026-06-02', '08:00'), 0.85, 'STK-008', 'Localised the certification release into fr-FR using LGL-005.'],
  ['ARN-012', 'CNT-027', 'CV-044', at(-14, '10:01'), at(-14, '10:05'), 0.62, 'STK-002', 'Drafted the French launch email for Cloud Platform Operations, marked not to send before G5.'],
];

const a4Productions: AgentRun[] = A4_PRODUCTIONS.map(
  ([id, subjectId, producedId, startedAt, finishedAt, confidence, triggeredBy, outcome]) => ({
    id,
    agentId: 'AGT-A4',
    subjectEntity: 'Content' as const,
    subjectId,
    status: 'succeeded' as const,
    startedAt,
    finishedAt,
    outcomeSummary: outcome,
    confidence,
    ruleSetVersion: 'content-studio-2026.10',
    producedEntity: 'ContentVersion' as const,
    producedId,
    triggeredByStakeholderId: triggeredBy,
    createdAt: startedAt,
    updatedAt: finishedAt,
  }),
);

export const agentRuns: AgentRun[] = [
  ...a4Productions,
  {
    id: 'ARN-013',
    agentId: 'AGT-A1',
    subjectEntity: 'ContentVersion',
    subjectId: 'CV-007',
    status: 'succeeded',
    startedAt: at(-14, '09:58'),
    finishedAt: at(-14, '09:59'),
    outcomeSummary: 'Flagged one blocking finding: "blocks 99% of threats" is CLM-006, expired on 2026-09-30 (POL-008). Suggested citing TST-002 under POL-007.',
    confidence: 0.96,
    ruleSetVersion: 'brand-guardrails-2026.10',
    triggeredByStakeholderId: 'STK-002',
    createdAt: at(-14, '09:58'),
    updatedAt: at(-14, '09:59'),
  },
  {
    id: 'ARN-014',
    agentId: 'AGT-A1',
    subjectEntity: 'ContentVersion',
    subjectId: 'CV-013',
    status: 'succeeded',
    startedAt: on('2026-10-30', '08:50'),
    finishedAt: on('2026-10-30', '08:51'),
    outcomeSummary: 'Flagged one blocking finding under POL-005: "gigabit with 99.9% uptime" relies on CLM-005, which is blocked; TST-004 measured 99.2%.',
    confidence: 0.98,
    ruleSetVersion: 'brand-guardrails-2026.10',
    triggeredByStakeholderId: 'STK-007',
    createdAt: on('2026-10-30', '08:50'),
    updatedAt: on('2026-10-30', '08:51'),
  },
  {
    id: 'ARN-015',
    agentId: 'AGT-A2',
    subjectEntity: 'Competitor',
    subjectId: 'CPT-003',
    status: 'succeeded',
    startedAt: at(-10, '06:00'),
    finishedAt: at(-10, '06:04'),
    outcomeSummary: 'Detected a gigabit speed campaign on UK retail media; raised for review against GRD-04 rather than as a prompt to match it.',
    confidence: 0.7,
    ruleSetVersion: 'market-signals-2026.09',
    createdAt: at(-10, '06:00'),
    updatedAt: at(-10, '06:04'),
  },
  {
    id: 'ARN-016',
    agentId: 'AGT-A3',
    subjectEntity: 'Campaign',
    subjectId: 'CMP-010',
    status: 'succeeded',
    startedAt: at(-11, '07:00'),
    finishedAt: at(-11, '07:03'),
    outcomeSummary: 'Proposed a three-step relaunch: consent per brand and channel first, then the email, then retention offers. The plan is attached to the campaign and has not been accepted.',
    confidence: 0.6,
    ruleSetVersion: 'planning-2026.09',
    triggeredByStakeholderId: 'STK-007',
    createdAt: at(-11, '07:00'),
    updatedAt: at(-11, '07:03'),
  },
  {
    id: 'ARN-017',
    agentId: 'AGT-A5',
    subjectEntity: 'CrisisIncident',
    subjectId: 'CRI-002',
    status: 'succeeded',
    startedAt: at(-9, '08:52'),
    finishedAt: at(-9, '08:58'),
    outcomeSummary: 'Found four UK Tidemark email sends due inside the consent review and one campaign (CMP-005) whose send list conflicts with the consent records. Recommendations went to the crisis lead, who made the freeze decision.',
    confidence: 0.9,
    ruleSetVersion: 'crisis-conflict-2026.10',
    triggeredByStakeholderId: 'STK-004',
    createdAt: at(-9, '08:52'),
    updatedAt: at(-9, '08:58'),
  },
  {
    id: 'ARN-018',
    agentId: 'AGT-A6',
    subjectEntity: 'Communication',
    subjectId: 'COM-021',
    status: 'failed',
    startedAt: on('2026-04-07', '08:05'),
    finishedAt: on('2026-04-07', '08:06'),
    error: 'The provider rejected the nl-NL batch: the suppression list resolved at build time did not match the list at send time.',
    ruleSetVersion: 'orchestration-2026.03',
    createdAt: on('2026-04-07', '08:05'),
    updatedAt: on('2026-04-07', '08:06'),
  },
  {
    id: 'ARN-019',
    agentId: 'AGT-A7',
    subjectEntity: 'Campaign',
    subjectId: 'CMP-005',
    status: 'succeeded',
    startedAt: at(-2, '06:00'),
    finishedAt: at(-2, '06:03'),
    outcomeSummary: 'Attributed the drop in winter offer upgrades after 27 October to the CRI-002 freeze rather than to offer fatigue; the freeze date and the inflection are the same week.',
    ruleSetVersion: 'analytics-2026.10',
    createdAt: at(-2, '06:00'),
    updatedAt: at(-2, '06:03'),
  },
  {
    id: 'ARN-020',
    agentId: 'AGT-A7',
    subjectEntity: 'Campaign',
    subjectId: 'CMP-003',
    status: 'running',
    startedAt: at(0, '06:00'),
    ruleSetVersion: 'analytics-2026.10',
    createdAt: at(0, '06:00'),
    updatedAt: at(0, '06:00'),
  },
  {
    id: 'ARN-021',
    agentId: 'AGT-A8',
    subjectEntity: 'Campaign',
    subjectId: 'CMP-002',
    status: 'queued',
    startedAt: at(0, '08:30'),
    ruleSetVersion: 'copilot-2026.10',
    triggeredByStakeholderId: 'STK-001',
    createdAt: at(0, '08:30'),
    updatedAt: at(0, '08:30'),
  },
];
