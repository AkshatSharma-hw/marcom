/**
 * ADMIN-003, the rules. A workflow edit is a proposal that the CMO or a VP decides; a
 * stage SLA under an hour never publishes; a new version keeps the lineage's id.
 */

import { describe, expect, it } from 'vitest';

import { CONFIG_APPROVER_ROLES, OWN_DECISION_REFUSAL } from '@/data/enterprise/orgApproval';
import {
  STAGE_SLA_REFUSAL, canApproveWorkflowChange, decideWorkflowChange, lineageIdOf, proposalMessage,
  proposeWorkflowChange, stageSlaProblem, versionLabel, type WorkflowChange,
} from '@/data/enterprise/workflowChange';
import { getPackDB } from '@/data/seed';
import type { Workflow, WorkflowStage } from '@/data/types';

const db = getPackDB('cpg');
const NOW = '2026-11-30T23:59:59Z';
const ADMIN = db.stakeholders.find((s) => s.role === 'Platform Admin');
const CMO = db.stakeholders.find((s) => s.role === 'CMO');

const lineage = (name: string) => db.workflows.filter((w) => w.name === name);
const stagesOf = (wf: Workflow): WorkflowStage[] =>
  wf.stageIds.map((id) => db.workflowStages.find((s) => s.id === id) as WorkflowStage).sort((a, b) => a.order - b.order);
const draftsOf = (stages: readonly WorkflowStage[]) =>
  Object.fromEntries(stages.map((s) => [s.id, { assigneeRole: s.assigneeRole, slaHours: s.slaHours, automation: s.automation ?? null }]));

const scr = lineage('Standard Content Review');
const scrStages = stagesOf(scr[0]);
const brand = scrStages.find((s) => s.name === 'Brand approval') as WorkflowStage;

function proposeBrandToExecutive(slaHours = 1): ReturnType<typeof proposeWorkflowChange> {
  const drafts = draftsOf(scrStages);
  drafts[brand.id] = { ...drafts[brand.id], assigneeRole: 'Executive', slaHours };
  return proposeWorkflowChange({ versions: scr, stages: scrStages, drafts, changes: [], raisedBy: ADMIN?.id ?? '', at: NOW });
}

const proposed = (): WorkflowChange => {
  const outcome = proposeBrandToExecutive();
  if (outcome.ok === false) throw new Error(outcome.error);
  return { id: 'WFC-001', ...outcome.change };
};

const ctx = { versions: scr, stagesOf, allStages: db.workflowStages };

describe('ADMIN-003 rules on the cpg pack', () => {
  it('stores Publish as a waiting proposal that names the change', () => {
    expect(ADMIN?.name).toBe('Marketing Technology Admin, Meridian');
    const change = proposed();
    expect(change).toMatchObject({ status: 'Waiting', lineageId: 'WF-001', fromVersion: 1, toVersion: 2, raisedBy: ADMIN?.id });
    expect(change.summary).toBe('Standard Content Review v2: Brand approval → Executive, SLA 1 h');
    expect(proposalMessage('Marketing Technology Admin', change)).toBe(
      'Marketing Technology Admin proposed Standard Content Review v2: Brand approval → Executive, SLA 1 h. Approve or reject.',
    );
  });

  it('refuses a stage SLA below 1 hour, and a second proposal while one waits', () => {
    expect(proposeBrandToExecutive(0)).toEqual({ ok: false, error: STAGE_SLA_REFUSAL });
    expect(STAGE_SLA_REFUSAL).toBe('Each stage needs an SLA of at least 1 hour.');
    expect(stageSlaProblem(scrStages, { [brand.id]: { slaHours: Number.NaN } })).toBe(STAGE_SLA_REFUSAL);

    const drafts = draftsOf(scrStages);
    drafts[brand.id] = { ...drafts[brand.id], slaHours: 12 };
    const again = proposeWorkflowChange({ versions: scr, stages: scrStages, drafts, changes: [proposed()], raisedBy: ADMIN?.id ?? '', at: NOW });
    expect(again).toMatchObject({ ok: false, error: 'v2 is already awaiting approval by the CMO or a VP.' });
  });

  it('leaves the crisis clearances on their half hour when another field changes', () => {
    const crisis = lineage('Crisis response clearance');
    const stages = stagesOf(crisis[0]);
    expect(stages.every((s) => s.slaHours === 0.5)).toBe(true);
    const drafts = draftsOf(stages);
    drafts[stages[0].id] = { ...drafts[stages[0].id], automation: 'compliance-ai' };
    expect(proposeWorkflowChange({ versions: crisis, stages, drafts, changes: [], raisedBy: ADMIN?.id ?? '', at: NOW }).ok).toBe(true);
  });

  it('lets only the CMO or a VP decide, never the person who proposed it', () => {
    const change = proposed();
    expect(canApproveWorkflowChange('CMO')).toBe(true);
    for (const role of CONFIG_APPROVER_ROLES) expect(canApproveWorkflowChange(role)).toBe(true);
    expect(canApproveWorkflowChange('Platform Admin')).toBe(false);
    expect(decideWorkflowChange(change, 'Approved', { id: ADMIN?.id ?? '', role: 'Platform Admin' }, '', NOW, ctx)).toMatchObject({ ok: false });
    expect(decideWorkflowChange(change, 'Approved', { id: ADMIN?.id ?? '', role: 'CMO' }, '', NOW, ctx)).toEqual({ ok: false, error: OWN_DECISION_REFUSAL });
    expect(decideWorkflowChange(change, 'Rejected', { id: CMO?.id ?? '', role: 'CMO' }, ' ', NOW, ctx)).toMatchObject({ ok: false });
  });

  it('publishes v2 under the lineage id when the CMO approves, and leaves v1 untouched', () => {
    const change = proposed();
    const outcome = decideWorkflowChange(change, 'Approved', { id: CMO?.id ?? '', role: 'CMO' }, '', NOW, ctx);
    if (!outcome.ok || !outcome.published) throw new Error('not published');
    const { workflow, stages } = outcome.published;
    expect(workflow).toMatchObject({ id: 'WF-001-v2', name: 'Standard Content Review', version: 2, slaHours: 2 + 24 + 1 });
    expect(lineageIdOf([...scr, workflow])).toBe('WF-001');
    expect(versionLabel('WF-001', workflow.version)).toBe('WF-001 v2');
    expect(stages.find((s) => s.name === 'Brand approval')).toMatchObject({ assigneeRole: 'Executive', slaHours: 1, workflowId: 'WF-001-v2' });
    expect(stages.every((s) => !db.workflowStages.some((d) => d.id === s.id))).toBe(true);
    expect(outcome.patch).toMatchObject({ status: 'Approved', decidedBy: CMO?.id, publishedId: 'WF-001-v2' });
  });

  it('refuses a stored change whose SLA is under an hour, and one overtaken by a newer version', () => {
    const zero: WorkflowChange = { ...proposed(), edits: proposed().edits.map((e) => (e.stageId === brand.id ? { ...e, slaHours: 0 } : e)) };
    expect(decideWorkflowChange(zero, 'Approved', { id: CMO?.id ?? '', role: 'CMO' }, '', NOW, ctx)).toEqual({ ok: false, error: STAGE_SLA_REFUSAL });
    const moved = { ...ctx, versions: [...scr, { ...scr[0], id: 'WF-001-v2', version: 2 }] };
    expect(decideWorkflowChange(proposed(), 'Approved', { id: CMO?.id ?? '', role: 'CMO' }, '', NOW, moved)).toMatchObject({ ok: false });
  });
});
