/** FR-4.2.01. The rules in scope, and any asset citing a rule that does not exist. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  LEGAL_REVIEWER_ROLE, assetsCitingRule, danglingCitations, ruleBlockedTags, ruleProofProblem, usageTagLabel, type RuleRecord,
} from "@/data/enterprise/guardrails";
import {
  isRetired, planRetirementApproval, planRetirementRequest, retirementApprovalBlock, retirementLine, retirementPending,
  retiresThroughLegal, ruleSummary,
} from "@/data/enterprise/ruleRetirement";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { RuleDialog } from "./RuleDialog";
import { BlockNote, ConfirmDelete } from "./shared";
import type { GuardrailsEnv } from "./useGuardrailsEnv";

type Editing = { rule?: RuleRecord } | null;

export function RulesTab({ env, assetLink }: { env: GuardrailsEnv; assetLink: (assetId: string) => string }) {
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<RuleRecord | null>(null);
  /* GRD-015: corporate and claim rules are retired through Claims Counsel, never deleted. */
  const [retiring, setRetiring] = useState<{ rule: RuleRecord; approve: boolean } | null>(null);
  const actor = env.me ? { id: env.me.id, name: env.me.name, role: env.me.role } : null;

  const retire = (rule: RuleRecord, reason: string) => {
    if (!actor) return;
    const plan = planRetirementRequest(rule, { actor, reason, at: DEMO_NOW_ISO, people: env.db.stakeholders });
    if (plan.ok === false) {
      toast.error(plan.error);
      return;
    }
    env.rules.updateIn(rule.id, plan.patch);
    env.notify(plan.notices);
    toast.success(`${rule.id}: retirement awaiting Claims Counsel`);
    setRetiring(null);
  };
  const approveRetirement = (rule: RuleRecord) => {
    if (!actor) return;
    const plan = planRetirementApproval(rule, { actor, at: DEMO_NOW_ISO });
    if (plan.ok === false) {
      toast.error(plan.error);
      return;
    }
    env.rules.updateIn(rule.id, plan.patch);
    env.notify(plan.notices);
    toast.success(`${rule.id} retired`);
    setRetiring(null);
  };

  const appliesTo = (r: RuleRecord) => {
    const brand = r.brandId ? env.brandName(r.brandId) : "Corporate, shared";
    return r.productId ? `${brand}, ${env.productName(r.productId)}` : brand;
  };
  const scopedAssetIds = new Set(env.scopedAssets.map((a) => a.id));
  const dangling = danglingCitations(env.assetClaims.records, env.rules.records).filter((d) => scopedAssetIds.has(d.assetId));
  const citedBy = (id: string) => assetsCitingRule(id, env.assetClaims.records);

  const columns: Column<RuleRecord>[] = [
    {
      key: "id",
      label: "Rule id",
      cell: (r) => (
        <span className="block">
          <span className="whitespace-nowrap font-mono text-xs">{r.id}</span>
          {retirementLine(r) && (
            <span className="block text-xs text-muted-foreground" data-testid="rule-retirement">{retirementLine(r)}</span>
          )}
        </span>
      ),
      sort: (r) => r.id,
      csv: (r) => r.id,
    },
    { key: "type", label: "Type", cell: (r) => r.type, sort: (r) => r.type, csv: (r) => r.type },
    { key: "applies", label: "Applies to", cell: appliesTo, sort: appliesTo, csv: appliesTo },
    { key: "wording", label: "Wording", cell: (r) => <span className="block max-w-sm">{r.wording}</span>, sort: (r) => r.wording, csv: (r) => r.wording },
    { key: "condition", label: "Condition", cell: (r) => r.condition, csv: (r) => r.condition },
    {
      key: "proof",
      label: "Approved proof",
      cell: (r) => {
        const problem = ruleProofProblem(r, env.claims.records);
        if (r.type !== "Allowed claim") return <span className="text-muted-foreground">Not needed</span>;
        return problem ? <span className="text-xs text-destructive">{problem}</span> : <span className="font-mono text-xs">{r.claimId}</span>;
      },
      csv: (r) => r.claimId ?? "",
    },
    {
      key: "tags",
      label: "Breaking tags",
      cell: (r) => ruleBlockedTags(r).map(usageTagLabel).join(", "),
      csv: (r) => ruleBlockedTags(r).map(usageTagLabel).join("; "),
    },
    { key: "cited", label: "Cited by", right: true, cell: (r) => citedBy(r.id).length, sort: (r) => citedBy(r.id).length, csv: (r) => citedBy(r.id).length },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => {
        if (isRetired(r)) return <span className="text-xs text-muted-foreground">Retired</span>;
        if (env.role === LEGAL_REVIEWER_ROLE && actor && retirementPending(r) && retirementApprovalBlock(r, actor) === null) {
          return <Button variant="ghost" size="sm" aria-label={`Approve retirement of ${r.id}`} onClick={() => setRetiring({ rule: r, approve: true })}>Approve retirement</Button>;
        }
        if (!env.canEditRuleFor(r.brandId)) return <span className="text-xs text-muted-foreground">View only</span>;
        return (
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" aria-label={`Edit ${r.id}`} onClick={() => setEditing({ rule: r })}>Edit</Button>
            {!retiresThroughLegal(r) ? (
              <Button variant="ghost" size="sm" aria-label={`Delete ${r.id}`} onClick={() => setRemoving(r)}>Delete</Button>
            ) : !retirementPending(r) ? (
              <Button variant="ghost" size="sm" aria-label={`Retire ${r.id}`} onClick={() => setRetiring({ rule: r, approve: false })}>Retire rule</Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  const add = env.canEditAnyRule ? (
    <Button size="sm" onClick={() => setEditing({})}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New rule</Button>
  ) : undefined;

  return (
    <div className="space-y-3">
      {dangling.length > 0 && (
        <BlockNote title={`${dangling.length === 1 ? "An asset cites" : `${dangling.length} assets cite`} a rule that does not exist`} testId="dangling-citations">
          <ul className="space-y-0.5">
            {dangling.map((d) => (
              <li key={`${d.assetId}-${d.ruleId}`}>
                <Link className="text-info underline" to={assetLink(d.assetId)}>{d.assetId}</Link> cites <span className="font-mono">{d.ruleId}</span>.
              </li>
            ))}
          </ul>
        </BlockNote>
      )}
      <DataList
        id="guardrails-rules"
        rows={env.scopedRules}
        columns={columns}
        text={(r) => `${r.id} ${r.wording} ${r.condition} ${appliesTo(r)}`}
        statusOf={(r) => r.type}
        statusLabel="rule types"
        defaultHidden={["tags"]}
        actions={add}
        empty={
          <EmptyState
            icon={ShieldCheck}
            title="Rules set what a brand may claim and how assets may use it."
            action={env.canEditAnyRule ? { label: "New rule", onClick: () => setEditing({}) } : undefined}
          />
        }
      />
      <p className="text-xs text-muted-foreground">Corporate rules are shared by every brand and stay in every scope. Only the CMO edits them.</p>
      {editing && <RuleDialog key={editing.rule?.id ?? "new"} env={env} rule={editing.rule} onClose={() => setEditing(null)} />}
      {retiring && (
        <DecisionConfirm
          open
          verb={retiring.approve ? "Approve retirement" : "Retire"}
          object={retiring.rule.id}
          title={retiring.approve ? `Approve retiring ${retiring.rule.id}?` : `Retire ${retiring.rule.id} '${retiring.rule.wording}'?`}
          consequence={
            retiring.approve
              ? `${ruleSummary(retiring.rule)} stops binding every brand. It stays listed as Retired, so assets that cite it still resolve.${retiring.rule.retirement ? ` Reason given: ${retiring.rule.retirement.reason}` : ""}`
              : `Claims Counsel, Enterprise Legal must approve. Until then the rule stays active. Assets that cite it: ${citedBy(retiring.rule.id).length}.`
          }
          reasonRequired={!retiring.approve}
          destructive={!retiring.approve}
          onCancel={() => setRetiring(null)}
          onConfirm={(reason) => (retiring.approve ? approveRetirement(retiring.rule) : retire(retiring.rule, reason))}
        />
      )}
      {removing && (
        <ConfirmDelete
          name={removing.id}
          title={`Delete ${removing.id}?`}
          links={citedBy(removing.id)}
          linkNote="These assets cite this rule and will be flagged once it is gone."
          onClose={() => setRemoving(null)}
          onConfirm={() => {
            env.rules.removeFrom(removing.id);
            toast.success(`${removing.id} deleted`);
            setRemoving(null);
          }}
        />
      )}
    </div>
  );
}
