/** FR-3.3.05. Rule sets, approval records, and what a later wave would apply. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Scale } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { MQL_SCORE_THRESHOLD } from "@/data/enterprise/automation";
import {
  ROLE_NOTE, approvalFor, fmtCount, previewRuleSet, ruleSetApplying,
  type ApplyingRow, type ScoringApproval, type ScoringRuleSet,
} from "@/data/enterprise/personas";
import { fmtDate } from "@/lib/format";
import { RuleSetDialog } from "./RuleSetDialog";
import { RuleSetSheet } from "./RuleSetSheet";
import { RuleSetBadge } from "./shared";
import type { PersonasEnv } from "./usePersonasEnv";

type Editor = { editing?: ScoringRuleSet; base?: ScoringRuleSet };

export function ScoringTab({ env }: { env: PersonasEnv }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const open = env.ruleSets.records.find((r) => r.id === openId);

  const crossing = (r: ScoringRuleSet) => previewRuleSet(r, env.scoring).crossing;
  const hasApproval = (r: ScoringRuleSet) => Boolean(approvalFor(r, env.approvals.records));
  /* Whether a brand in scope has leads does not change what is published. */
  const applies = (r: ScoringRuleSet) => r.status === "Published";

  const columns: Column<ScoringRuleSet>[] = [
    {
      key: "name",
      label: "Rule set",
      cell: (r) => <button type="button" className="text-left text-info underline" onClick={() => setOpenId(r.id)}>{r.name}</button>,
      sort: (r) => r.name,
      csv: (r) => r.name,
    },
    { key: "brand", label: "Brands", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "status", label: "Status", cell: (r) => <RuleSetBadge status={r.status} />, sort: (r) => r.status, csv: (r) => r.status },
    { key: "revision", label: "Revision", right: true, cell: (r) => r.revision, sort: (r) => r.revision, csv: (r) => r.revision },
    { key: "cap", label: "Score cap", right: true, cell: (r) => r.scoreCap, sort: (r) => r.scoreCap, csv: (r) => r.scoreCap },
    { key: "decay", label: "Half-life", right: true, cell: (r) => `${r.halfLifeDays} days`, sort: (r) => r.halfLifeDays, csv: (r) => r.halfLifeDays },
    { key: "crossing", label: "Would cross MQL", right: true, cell: crossing, sort: crossing, csv: crossing },
    {
      key: "approval",
      label: "Approval record",
      cell: (r) => (hasApproval(r) ? `Revision ${r.revision}` : "None"),
      sort: (r) => (hasApproval(r) ? 1 : 0),
      csv: (r) => (hasApproval(r) ? `Revision ${r.revision}` : "None"),
    },
    {
      key: "applies",
      label: "Later wave applies",
      cell: (r) => (applies(r) ? "Yes" : "No"),
      sort: (r) => (applies(r) ? 1 : 0),
      csv: (r) => (applies(r) ? "Yes" : "No"),
    },
    { key: "updated", label: "Updated", cell: (r) => fmtDate(r.updatedAt), sort: (r) => r.updatedAt, csv: (r) => fmtDate(r.updatedAt) },
  ];

  const applyColumns: Column<ApplyingRow>[] = [
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "set", label: "Rule set a later wave would apply", cell: (r) => `${r.ruleSet.name}, revision ${r.ruleSet.revision}`, sort: (r) => r.ruleSet.name, csv: (r) => `${r.ruleSet.name}, revision ${r.ruleSet.revision}` },
    { key: "leads", label: "Leads", right: true, cell: (r) => fmtCount(r.leads), sort: (r) => r.leads, csv: (r) => r.leads },
    { key: "above", label: `At ${MQL_SCORE_THRESHOLD} or more`, right: true, cell: (r) => fmtCount(r.atOrAbove), sort: (r) => r.atOrAbove, csv: (r) => r.atOrAbove },
  ];

  const ruleSetName = (id: string) => env.ruleSets.records.find((r) => r.id === id)?.name ?? id;
  const approvalColumns: Column<ScoringApproval>[] = [
    { key: "set", label: "Rule set", cell: (a) => ruleSetName(a.ruleSetId), sort: (a) => ruleSetName(a.ruleSetId), csv: (a) => ruleSetName(a.ruleSetId) },
    { key: "revision", label: "Revision", right: true, cell: (a) => a.revision, sort: (a) => a.revision, csv: (a) => a.revision },
    { key: "decision", label: "Decision", cell: (a) => a.decision, sort: (a) => a.decision, csv: (a) => a.decision },
    { key: "approver", label: "Approver", cell: (a) => env.personName(a.approverStakeholderId), sort: (a) => env.personName(a.approverStakeholderId), csv: (a) => env.personName(a.approverStakeholderId) },
    { key: "at", label: "Date", cell: (a) => fmtDate(a.at), sort: (a) => a.at, csv: (a) => fmtDate(a.at) },
    { key: "crossing", label: "Would cross when decided", right: true, cell: (a) => a.preview.crossing, sort: (a) => a.preview.crossing, csv: (a) => a.preview.crossing },
    { key: "note", label: "Note", cell: (a) => a.note || "None", csv: (a) => a.note },
  ];

  const shownSets = new Set(env.scopedRuleSets.map((r) => r.id));
  const scopedApprovals = env.approvals.records.filter((a) => shownSets.has(a.ruleSetId));
  const scopeBrand = env.scope.brandId ?? "";

  return (
    <div className="space-y-6">
      <section className="space-y-2" data-testid="applying-panel">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium">What a later wave would apply</h3>
          <ExternalDataLabel feed="m3.3-lead-activity" />
        </div>
        <p className="text-xs text-muted-foreground">
          Publishing does not change how <Link to="/automation" className="text-info underline">lifecycle automation</Link> scores a lead. It keeps its own scores and its MQL threshold of {MQL_SCORE_THRESHOLD} for now.
          The rule set named here is the one a later wave would apply to that brand&apos;s leads.
        </p>
        <DataList
          id="personas-applying"
          rows={env.position.rows}
          columns={applyColumns}
          text={(r) => `${env.brandName(r.brandId)} ${r.ruleSet.name}`}
          empty={
            <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              {ruleSetApplying(env.ruleSets.records, scopeBrand) ? "No lead in this scope." : "No rule set is published yet, so nothing is waiting for a later wave."}
            </p>
          }
        />
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Rule sets</h3>
        <p className="text-xs text-muted-foreground">{ROLE_NOTE}</p>
        <DataList
          id="personas-rulesets"
          rows={env.scopedRuleSets}
          columns={columns}
          text={(r) => `${r.name} ${env.brandName(r.brandId)}`}
          statusOf={(r) => r.status}
          defaultHidden={["cap", "decay"]}
          empty={
            <EmptyState
              icon={Scale}
              title="A rule set says how a lead earns its score. None covers this scope."
              action={env.canEditScoring ? { label: "New rule set", onClick: () => setEditor({}) } : undefined}
            />
          }
          actions={
            env.canEditScoring ? (
              <Button size="sm" onClick={() => setEditor({})}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New rule set
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">A marketing analyst edits rule sets.</span>
            )
          }
        />
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Approval records</h3>
        <DataList
          id="personas-approvals"
          rows={scopedApprovals}
          columns={approvalColumns}
          text={(a) => `${ruleSetName(a.ruleSetId)} ${a.note}`}
          statusOf={(a) => a.decision}
          statusLabel="decisions"
          empty={<EmptyState icon={Scale} title="Approval records show who cleared each rule set. None is in this scope yet." />}
        />
      </section>

      {open && (
        <RuleSetSheet
          env={env}
          set={open}
          onClose={() => setOpenId(null)}
          onEdit={(set) => { setOpenId(null); setEditor({ editing: set }); }}
          onRevise={(set) => { setOpenId(null); setEditor({ base: set }); }}
        />
      )}
      {editor && <RuleSetDialog env={env} editing={editor.editing} base={editor.base} onClose={() => setEditor(null)} />}
    </div>
  );
}
