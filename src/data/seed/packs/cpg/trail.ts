/**
 * CPG pack, part 7: notifications, the audit trail and the agent execution ledger.
 *
 * The CRI-002 trail runs in the order it could have happened: declared at 15:10, the
 * agent's conflict scan at 15:20, the holding statement out at 16:05, the four sends
 * frozen from 16:20, the campaign paused at 16:25.
 */

import type { AgentRun, AuditRecord, EntityName, Notification } from '../../../types';
import { at } from './base';

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

function note(
  id: string,
  recipient: string,
  notifKind: Notification['notifKind'],
  subjectEntity: EntityName,
  subjectId: string,
  message: string,
  read: boolean,
  when: string,
): Notification {
  return { id, recipientStakeholderId: recipient, notifKind, subjectEntity, subjectId, message, read, at: when, createdAt: when, updatedAt: when };
}

/** WF-006. The war-room line for CRI-002, in the chain's words. */
const WAR_ROOM_LINE =
  'CRI-002 declared: Hearth Tea label claim complaints, US. Severity High. Holding statement CNT-026 is live. You are in the war room.';

/** WF-006. A frozen send's owner line, as crisis.ts `frozenSendMessage` words it. */
const frozenLine = (subject: string, id: string): string =>
  `Your send '${subject}' (${id}) was frozen under CRI-002: it leads with the claim under complaint.`;

export const notifications: Notification[] = [
  note('NTF-001', 'STK-G08', 'asset-expiry', 'Asset', 'AST-010', 'Salon and stylist releases on silk-hair-salon-routine.mp4 end in 45 days. Five versions carry it, two of them live.', false, at(-3, '09:05')),
  note('NTF-002', 'STK-003', 'asset-expiry', 'Asset', 'AST-012', 'glow-pure-model-portrait-brazil.jpg expired 26 days ago and is still on the live Brazil cream page (CV-039).', false, at(-26, '00:05')),
  /* WF-006: every war-room member has the same line, sent once the holding statement is live. */
  note('NTF-003', 'STK-004', 'crisis', 'CrisisIncident', 'CRI-002', WAR_ROOM_LINE, true, at(-4, '16:06')),
  note('NTF-004', 'STK-001', 'crisis', 'CrisisIncident', 'CRI-002', 'CRI-002: Hearth Tea Zero Added Sugar is paused. Its core claim is the one the complaints contradict, and the club email repeating it is held too.', true, at(-4, '16:25')),
  /* WF-006: each frozen send's owner, in the same words (frozenSendMessage). */
  note('NTF-005', 'STK-008', 'crisis', 'Communication', 'COM-010', frozenLine('Zero added sugar social burst', 'COM-010'), true, at(-4, '16:20')),
  note('NTF-006', 'STK-007', 'crisis', 'Communication', 'COM-011', frozenLine('Zero added sugar email', 'COM-011'), false, at(-4, '16:21')),
  note('NTF-007', 'STK-009', 'crisis', 'Content', 'CNT-029', 'The employee note on the Hearth Tea label questions is approved for tomorrow morning.', true, at(-2, '10:05')),
  note('NTF-008', 'STK-002', 'approval-due', 'Approval', 'APR-010', 'Changes requested on the Glow Pure serum launch page: the price is an illustrative proposal and has to come off.', false, at(-6, '10:05')),
  note('NTF-009', 'STK-002', 'sla-breach', 'Approval', 'APR-010', 'APR-010 is past its SLA by 3 days. The serum launch page is still in Rework.', false, at(-3, '10:05')),
  note('NTF-010', 'STK-001', 'sla-breach', 'Approval', 'APR-011', 'CMP-002 go-live was escalated to Chief Executive, Meridian Consumer Group after the SLA.', false, at(-1, '12:05')),
  note('NTF-011', 'STK-001', 'sla-breach', 'Approval', 'APR-002', 'APR-002 is past SLA: the serum brief waits on the launch page clearing Legal.', true, at(-5, '10:05')),
  note('NTF-012', 'STK-G08', 'approval-due', 'Approval', 'APR-024', 'Salon partners social (pt-BR) is awaiting your review; due tomorrow.', false, at(-1, '10:05')),
  note('NTF-013', 'STK-011', 'sla-breach', 'ChannelExecution', 'CHX-020', 'Execution CHX-020 failed: the India list was not re-checked under the DPDP consent rule before the send.', true, at(-7, '07:02')),
  note('NTF-014', 'STK-007', 'assignment', 'Brief', 'BRF-008', 'You own the December price-off brief for Sparkle Dish UK; sign-off is due tomorrow.', false, at(-1, '10:10')),
  note('NTF-015', 'STK-002', 'approval-due', 'Approval', 'APR-023', 'APR-023 expired unactioned. The refill pre-launch email needs a fresh request with the 2027-Q1 date.', true, at(-26, '11:05')),
  note('NTF-016', 'STK-003', 'crisis', 'Communication', 'COM-026', 'The Hearth Tea holding statement is live on the press channel and the brand website.', true, at(-4, '16:06')),
  /* WF-006 step 2: the rest of the war room, the other two frozen sends, Claims Counsel,
     the mentions watcher (LIST-003) and the PR Lead's crisis alert (GOV-003). */
  ...['STK-001', 'STK-003', 'STK-006', 'STK-008', 'STK-009', 'STK-007'].map((id, i) =>
    note(`NTF-${String(17 + i).padStart(3, '0')}`, id, 'crisis', 'CrisisIncident', 'CRI-002', WAR_ROOM_LINE, false, at(-4, '16:06')),
  ),
  note('NTF-023', 'STK-008', 'crisis', 'Communication', 'COM-009', frozenLine('Zero added sugar product page', 'COM-009'), false, at(-4, '16:22')),
  note('NTF-024', 'STK-008', 'crisis', 'Communication', 'COM-006', frozenLine('Autumn at the club: zero added sugar', 'COM-006'), false, at(-4, '16:24')),
  note('NTF-025', 'STK-003', 'crisis', 'CrisisIncident', 'CRI-002', '4 Hearth Tea sends are frozen under CRI-002; legal clearance is needed before any can be released.', false, at(-4, '16:25')),
  note('NTF-WCH-CRI-002-STK-O28', 'STK-O28', 'crisis', 'CrisisIncident', 'CRI-002', 'CRI-002 is active: watch Hearth Tea mentions and escalate any new label claim posts.', false, at(-4, '15:15')),
  note('NTF-027', 'STK-O33', 'crisis', 'CrisisIncident', 'CRI-002', 'CRI-002 declared: Hearth Tea label claim complaints, US. Severity High. Holding statement CNT-026 is live.', false, at(-4, '16:06')),
];

/* ------------------------------------------------------------------ */
/* Audit trail                                                         */
/* ------------------------------------------------------------------ */

function audit(id: string, actor: string, action: string, entityType: EntityName, entityId: string, when: string, detail: string): AuditRecord {
  return { id, actorStakeholderId: actor, action, entityType, entityId, at: when, detail, createdAt: when, updatedAt: when };
}

export const auditRecords: AuditRecord[] = [
  audit('ADT-001', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-001', at(-93, '10:00'), 'Sparkle Dish Multi-buy Season approved: two multi-buys at Bazaar Square, uplift to stay above 15%.'),
  audit('ADT-002', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-003', at(-154, '11:00'), 'Hearth Tea Club Pack Value approved, measured on trade intensity toward the 25% target.'),
  audit('ADT-003', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-005', at(-49, '14:00'), 'Hearth Tea Zero Added Sugar approved on condition the copy matches the label word for word (POL-002).'),
  audit('ADT-004', 'STK-001', 'campaign.cancelled', 'Campaign', 'CMP-012', at(-150, '12:05'), 'Refill pilot cancelled: the pouch launch moved past 2026-Q2 (RD-2026-002 now targets 2027-Q1). Approval withdrawn in APR-022.'),
  audit('ADT-005', 'STK-003', 'approval.rejected', 'Approval', 'APR-009', at(-9, '16:30'), 'Serum launch page V1 rejected under POL-005 and POL-001: "dermatologist tested" while CL-2026-012 is pending.'),
  audit('ADT-006', 'STK-002', 'content.reworked', 'Content', 'CNT-003', at(-8, '10:05'), 'V2 produced with the rejected claim removed and LGL-007 added.'),
  audit('ADT-007', 'STK-003', 'approval.changes-requested', 'Approval', 'APR-010', at(-6, '10:00'), 'POL-005 block resolved. Remaining: the illustrative serum price comes off the page (POL-003).'),
  audit('ADT-008', 'STK-001', 'approval.escalated', 'Approval', 'APR-011', at(-4, '12:00'), 'CMP-002 go-live sign-off escalated: launch page rejected, stability test ST-2026-034 runs to 2026-12-18, antioxidant contract CT-2026-0104 expired.'),
  audit('ADT-009', 'STK-002', 'activity.blocked', 'CampaignActivity', 'ACT-005', at(-9, '16:35'), 'Blocked by the rejection in APR-009.'),
  audit('ADT-010', 'STK-006', 'asset.expiry-flagged', 'Asset', 'AST-010', at(-3, '09:00'), 'Salon and stylist releases end in 45 days; renewal requested in APR-028. Five versions carry the film.'),
  audit('ADT-011', 'STK-011', 'asset.expired', 'Asset', 'AST-012', at(-26, '00:05'), 'Model release closed. Still embedded in CV-039 (live Brazil cream page), CV-025 and CV-026.'),
  audit('ADT-012', 'STK-006', 'asset.rejected', 'Asset', 'AST-017', at(-55, '11:00'), 'glow-pure-before-after-comparison.jpg rejected under POL-005: a before-and-after with no substantiated claim behind it.'),
  audit('ADT-013', 'STK-004', 'crisis.declared', 'CrisisIncident', 'CRI-002', at(-4, '15:10'), 'Hearth Tea label claim complaints declared at severity High: 88 October complaints, 36 on label claim accuracy; CS-2026-0412 is linked to LT-2026-006 and CL-2026-013. War room assembled.'),
  audit('ADT-014', 'STK-004', 'communication.published', 'Communication', 'COM-026', at(-4, '16:05'), 'Holding statement published 55 minutes after CRI-002 was declared, cleared through APR-013 and APR-014.'),
  audit('ADT-015', 'STK-004', 'communication.paused', 'Communication', 'COM-010', at(-4, '16:20'), 'Frozen under CRI-002. The burst leads with "Zero added sugar", the claim the complaints contradict.'),
  audit('ADT-016', 'STK-004', 'communication.paused', 'Communication', 'COM-011', at(-4, '16:21'), 'Frozen under CRI-002. The same claim, to the ingredient-conscious list.'),
  audit('ADT-017', 'STK-004', 'communication.paused', 'Communication', 'COM-009', at(-4, '16:22'), 'Frozen under CRI-002. Campaign traffic to the product page that leads with the claim is stopped.'),
  audit('ADT-018', 'STK-004', 'communication.paused', 'Communication', 'COM-006', at(-4, '16:24'), 'Frozen under CRI-002. The club email in Hearth Tea Club Pack Value repeats the zero added sugar line.'),
  audit('ADT-019', 'STK-001', 'campaign.paused', 'Campaign', 'CMP-005', at(-4, '16:25'), 'Hearth Tea Zero Added Sugar paused for the duration of CRI-002. Its core claim, CL-2026-013 "Zero added sugar", is the one the complaints contradict; it stays paused until Legal clears the claim again.'),
  audit('ADT-020', 'STK-004', 'crisis.resolved', 'CrisisIncident', 'CRI-001', at(-239, '16:00'), 'Pump closure complaints closed: affected closures replaced and case CS-2026-0431 closed.'),
  audit('ADT-021', 'STK-011', 'execution.failed', 'ChannelExecution', 'CHX-020', at(-7, '07:02'), 'Repair routine email rejected at the provider: the India list had not been re-checked under the DPDP consent rule (POL-006).'),
  audit('ADT-022', 'STK-003', 'suppression.added', 'SuppressionEntry', 'SUP-001', at(-40, '11:40'), 'Added on a legal complaint: the consumer behind CS-2026-0412, now matter LT-2026-006. Scoped to AUD-001.'),
  audit('ADT-023', 'STK-006', 'brand.policy-updated', 'Brand', 'BRD-002', at(-10, '11:00'), 'POL-005 restated on Glow Pure: "dermatologist tested" only once the study is reported and the claim substantiated.'),
  audit('ADT-024', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-015', at(-28, '10:00'), 'Sparkle Dish Festive Price-off approved as the first test of shallower price-offs under SI-2026-002.'),
  /* COMM-005: the employee note's approval is on its record. */
  audit('ADT-025', 'STK-004', 'communication.approved', 'Communication', 'COM-029', at(-2, '10:00'), 'Approved by Corporate Communications Lead, Meridian: the note answers staff questions under CRI-002 and comments on nothing in LT-2026-006.'),
];

/* ------------------------------------------------------------------ */
/* Agent execution ledger                                              */
/* ------------------------------------------------------------------ */

function run(
  id: string,
  agentId: string,
  subjectEntity: EntityName,
  subjectId: string,
  status: AgentRun['status'],
  startedAt: string,
  extra: Partial<Omit<AgentRun, 'id' | 'agentId' | 'subjectEntity' | 'subjectId' | 'status' | 'startedAt' | 'createdAt' | 'updatedAt'>> = {},
): AgentRun {
  return { id, agentId, subjectEntity, subjectId, status, startedAt, ...extra, createdAt: startedAt, updatedAt: extra.finishedAt ?? startedAt };
}

const A4 = 'content-studio-2026.10';

/**
 * A4 produced eight versions. Four were accepted by a person (CV-003, CV-014, CV-023,
 * CV-032); four await review (CV-005, CV-006, CV-022, CV-034).
 */
export const agentRuns: AgentRun[] = [
  run('ARN-001', 'AGT-A4', 'Content', 'CNT-002', 'succeeded', at(-46, '10:00'), { finishedAt: at(-46, '10:03'), outcomeSummary: 'Drafted the festive recipe email with the multi-buy dates and retailer from PR-IN-2026-023.', confidence: 0.81, ruleSetVersion: A4, producedEntity: 'ContentVersion', producedId: 'CV-003', triggeredByStakeholderId: 'STK-002' }),
  run('ARN-002', 'AGT-A4', 'Content', 'CNT-003', 'succeeded', at(-8, '10:00'), { finishedAt: at(-8, '10:04'), outcomeSummary: 'Removed the "dermatologist tested" claim rejected in APR-009 and added the India skin care clause LGL-007.', confidence: 0.67, ruleSetVersion: A4, producedEntity: 'ContentVersion', producedId: 'CV-005', triggeredByStakeholderId: 'STK-002' }),
  run('ARN-003', 'AGT-A4', 'Content', 'CNT-004', 'succeeded', at(-14, '10:00'), { finishedAt: at(-14, '10:03'), outcomeSummary: 'Drafted the serum pre-launch email for routine builders with no claim beyond the register.', confidence: 0.72, ruleSetVersion: A4, producedEntity: 'ContentVersion', producedId: 'CV-006', triggeredByStakeholderId: 'STK-002' }),
  run('ARN-004', 'AGT-A4', 'Content', 'CNT-009', 'succeeded', at(-35, '10:00'), { finishedAt: at(-35, '10:05'), outcomeSummary: 'Added LGL-004 verbatim and tied the zero added sugar line to the label wording.', confidence: 0.84, ruleSetVersion: A4, producedEntity: 'ContentVersion', producedId: 'CV-014', triggeredByStakeholderId: 'STK-008' }),
  run('ARN-005', 'AGT-A4', 'Content', 'CNT-015', 'succeeded', at(-10, '10:00'), { finishedAt: at(-10, '10:06'), outcomeSummary: 'Localised the salon partners post into pt-BR with the disclosure first.', confidence: 0.7, ruleSetVersion: A4, producedEntity: 'ContentVersion', producedId: 'CV-022', triggeredByStakeholderId: 'STK-007' }),
  run('ARN-006', 'AGT-A4', 'Content', 'CNT-016', 'succeeded', at(-16, '10:00'), { finishedAt: at(-16, '10:04'), outcomeSummary: 'Wrote the salon partner launch invitation in pt-BR.', confidence: 0.76, ruleSetVersion: A4, producedEntity: 'ContentVersion', producedId: 'CV-023', triggeredByStakeholderId: 'STK-007' }),
  run('ARN-007', 'AGT-A4', 'Content', 'CNT-023', 'succeeded', at(-8, '10:00'), { finishedAt: at(-8, '10:02'), outcomeSummary: 'Produced a household purchaser variant of the festive post with no price claim after the price-off ended.', confidence: 0.79, ruleSetVersion: A4, producedEntity: 'ContentVersion', producedId: 'CV-032', triggeredByStakeholderId: 'STK-007' }),
  run('ARN-008', 'AGT-A4', 'Content', 'CNT-025', 'succeeded', at(-3, '10:00'), { finishedAt: at(-3, '10:03'), outcomeSummary: 'Drafted the scalp-care concept test invitation without the scalp-safe claim.', confidence: 0.63, ruleSetVersion: A4, producedEntity: 'ContentVersion', producedId: 'CV-034', triggeredByStakeholderId: 'STK-002' }),
  run('ARN-009', 'AGT-A1', 'ContentVersion', 'CV-004', 'succeeded', at(-12, '08:40'), { finishedAt: at(-12, '08:41'), outcomeSummary: 'Flagged one blocking finding: "dermatologist tested" while CL-2026-012 is pending (POL-005, POL-001).', confidence: 0.96, ruleSetVersion: 'brand-guardrails-2026.10', triggeredByStakeholderId: 'STK-002' }),
  run('ARN-010', 'AGT-A1', 'ContentVersion', 'CV-020', 'succeeded', at(-30, '09:00'), { finishedAt: at(-30, '09:01'), outcomeSummary: 'Flagged one warning: the gift-with-purchase post needs the partnership disclosure first (POL-008); fixed before approval.', confidence: 0.88, ruleSetVersion: 'brand-guardrails-2026.10', triggeredByStakeholderId: 'STK-008' }),
  run('ARN-011', 'AGT-A2', 'Competitor', 'CPT-002', 'succeeded', at(-3, '06:00'), { finishedAt: at(-3, '06:04'), outcomeSummary: 'Detected a clean-label campaign by Verdant Leaf Tea Co. starting the week the Hearth Tea complaints were reported.', confidence: 0.7, ruleSetVersion: 'market-signals-2026.10' }),
  run('ARN-012', 'AGT-A3', 'Campaign', 'CMP-016', 'succeeded', at(-5, '07:00'), { finishedAt: at(-5, '07:02'), outcomeSummary: 'Proposed a two-stage concept test for the scalp-care shampoo that does not depend on the scalp-safe claim.', confidence: 0.6, ruleSetVersion: 'planning-2026.09', triggeredByStakeholderId: 'STK-002' }),
  run('ARN-013', 'AGT-A5', 'CrisisIncident', 'CRI-002', 'succeeded', at(-4, '15:20'), { finishedAt: at(-4, '15:27'), outcomeSummary: 'Found four scheduled or live sends whose copy leads with "Zero added sugar", in conflict with the complaints in CRI-002, and recommended holding them for the crisis lead to decide.', confidence: 0.9, ruleSetVersion: 'crisis-conflict-2026.10', triggeredByStakeholderId: 'STK-004' }),
  run('ARN-014', 'AGT-A6', 'Communication', 'COM-013', 'failed', at(-7, '07:00'), { finishedAt: at(-7, '07:02'), ruleSetVersion: 'orchestration-2026.09', error: 'The India list resolved at build time had not been re-checked under the DPDP consent rule; the provider rejected the batch.' }),
  run('ARN-015', 'AGT-A7', 'Campaign', 'CMP-005', 'succeeded', at(0, '06:00'), { finishedAt: at(0, '06:03'), outcomeSummary: 'Attributed the last-week collapse in zero added sugar page views to the CRI-002 freeze, not to demand.', ruleSetVersion: 'analytics-2026.10' }),
  run('ARN-016', 'AGT-A7', 'Campaign', 'CMP-015', 'succeeded', at(-5, '06:00'), { finishedAt: at(-5, '06:02'), outcomeSummary: 'Measured the October price-off: 12.6% uplift for EUR 88K against a EUR 95K plan.', ruleSetVersion: 'analytics-2026.10' }),
  run('ARN-017', 'AGT-A7', 'Campaign', 'CMP-006', 'running', at(0, '06:00'), { ruleSetVersion: 'analytics-2026.10' }),
  run('ARN-018', 'AGT-A8', 'Campaign', 'CMP-002', 'queued', at(0, '08:30'), { ruleSetVersion: 'copilot-2026.10', triggeredByStakeholderId: 'STK-001' }),
  run('ARN-019', 'AGT-A1', 'ContentVersion', 'CV-022', 'succeeded', at(-10, '10:10'), { finishedAt: at(-10, '10:11'), outcomeSummary: 'pt-BR check passed: Portuguese throughout (POL-011) and the disclosure first (POL-008).', confidence: 0.93, ruleSetVersion: 'brand-guardrails-2026.10', triggeredByStakeholderId: 'STK-007' }),
  run('ARN-020', 'AGT-A2', 'Competitor', 'CPT-001', 'succeeded', at(-12, '06:00'), { finishedAt: at(-12, '06:03'), outcomeSummary: 'Detected an own-label colour care launch in 1 L, the Brightwash Colour Care pack size.', confidence: 0.66, ruleSetVersion: 'market-signals-2026.10' }),
];
