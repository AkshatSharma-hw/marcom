/** FR-9.1.01. The rule list. Publishing runs the check and refuses with its reasons. */

import { useState } from "react";
import { Pencil, Plus, Split } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty, OpenRowButton } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { BlockNote, ConfirmDelete } from "@/components/guardrails/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  byPriority, offerLabel, rulePublishBlockers, runningTestOf, variantsOfRule, type DecisionRule, type RuleStatus,
} from "@/data/enterprise/personalization";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort } from "@/lib/format";
import { RuleDetailSheet } from "./RuleDetailSheet";
import { RuleDialog } from "./RuleDialog";
import { RuleStatusBadge } from "./shared";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

const STATUSES: readonly RuleStatus[] = ["Published", "Draft"];
type StatusFilter = "all" | RuleStatus;

export function RulesTab({ env }: { env: PersonalizationEnv }) {
  const [editing, setEditing] = useState<DecisionRule | "new" | null>(null);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [openId, setOpenId] = useState("");
  const rules = byPriority(env.scopedRules);
  const shown = status === "all" ? rules : rules.filter((r) => r.status === status);
  /* Read from the live list by id, so the sheet follows a publish or an edit made behind it. */
  const opened = rules.find((r) => r.id === openId);
  const [refused, setRefused] = useState<{ name: string; reasons: string[] } | null>(null);
  const [deleting, setDeleting] = useState<DecisionRule | null>(null);
  const canCreate = env.brandIds.some((id) => env.canEditRules(id));

  const publish = (rule: DecisionRule) => {
    const reasons = rulePublishBlockers(rule, env.ctx);
    if (reasons.length > 0) {
      setRefused({ name: rule.name, reasons });
      return;
    }
    setRefused(null);
    env.rules.updateIn(rule.id, { status: "Published", publishedOn: TODAY });
    toast.success(`${rule.name} is published`);
  };
  const unpublish = (rule: DecisionRule) => {
    setRefused(null);
    env.rules.updateIn(rule.id, { status: "Draft", publishedOn: "" });
    toast.success(`${rule.name} is back in draft. Its fallback and variants are unchanged.`);
  };
  const remove = (rule: DecisionRule) => {
    variantsOfRule(rule.id, env.variants.records).forEach((v) => env.variants.removeFrom(v.id));
    env.tests.records.filter((t) => t.ruleId === rule.id).forEach((t) => env.tests.removeFrom(t.id));
    env.rules.removeFrom(rule.id);
    setDeleting(null);
    toast.success(`${rule.name} deleted`);
  };

  const columns: Column<DecisionRule>[] = [
    { key: "priority", label: "Priority", right: true, cell: (r) => r.priority, sort: (r) => r.priority, csv: (r) => r.priority },
    {
      key: "name", label: "Rule",
      cell: (r) => (
        <div className="min-w-44">
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">{r.id}, {env.brandName(r.brandId)}</p>
        </div>
      ),
      sort: (r) => r.name, csv: (r) => r.name,
    },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "surface", label: "Surface", cell: (r) => <Badge variant="outline" className="font-normal">{r.surface}</Badge>, sort: (r) => r.surface, csv: (r) => r.surface },
    { key: "audience", label: "Audience", cell: (r) => <code className="break-words text-xs">{r.condition}</code>, csv: (r) => r.condition },
    { key: "persona", label: "Persona", cell: (r) => env.personaName(r.personaId), sort: (r) => env.personaName(r.personaId), csv: (r) => env.personaName(r.personaId) },
    { key: "region", label: "Region", cell: (r) => env.regionName(r.regionId), sort: (r) => env.regionName(r.regionId), csv: (r) => env.regionName(r.regionId) },
    {
      key: "offers", label: "Offers",
      cell: (r) => r.offerIds.map((id) => offerLabel(id, env.edb.offers, env.entries.records)).join(", "),
      csv: (r) => r.offerIds.map((id) => offerLabel(id, env.edb.offers, env.entries.records)).join("; "),
    },
    {
      key: "fallback", label: "Fallback",
      cell: (r) => (r.fallbackVariantId ? env.variantName(r.fallbackVariantId) : <span className="text-destructive">None set</span>),
      csv: (r) => (r.fallbackVariantId ? env.variantName(r.fallbackVariantId) : "None set"),
    },
    {
      key: "status", label: "Status",
      cell: (r) => (
        <div className="space-y-0.5">
          <RuleStatusBadge status={r.status} />
          {r.publishedOn && <p className="text-xs text-muted-foreground">{fmtDateShort(r.publishedOn)}</p>}
        </div>
      ),
      sort: (r) => r.status, csv: (r) => r.status,
    },
    {
      key: "actions", label: "Actions",
      cell: (r) => {
        if (!env.canEditRules(r.brandId)) return <span className="text-xs text-muted-foreground">Read only</span>;
        return (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>
              <Pencil className="mr-1 h-3 w-3" aria-hidden="true" /> Edit
            </Button>
            {r.status === "Draft" ? (
              <>
                <Button size="sm" onClick={() => publish(r)} aria-label={`Publish ${r.name}`}>Publish</Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleting(r)} aria-label={`Delete ${r.name}`}>Delete</Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => unpublish(r)} aria-label={`Unpublish ${r.name}`}>Unpublish</Button>
            )}
          </div>
        );
      },
    },
    {
      key: "details", label: "Details",
      cell: (r) => <OpenRowButton label={`Open details of ${r.name}`} onClick={() => setOpenId(r.id)} />,
    },
  ];

  const links = deleting
    ? [
        ...variantsOfRule(deleting.id, env.variants.records).map((v) => `Variant ${v.name}`),
        ...(runningTestOf(deleting.id, env.tests.records) ? ["A running bandit test"] : []),
      ]
    : [];

  return (
    <div className="space-y-3">
      {refused && (
        <BlockNote title={`${refused.name} cannot be published`} testId="publish-block">
          <ul className="list-disc pl-4">{refused.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </BlockNote>
      )}
      {rules.length > 0 && (
        <StatusFilterCards<StatusFilter>
          label="Filter decision rules by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All rules", count: rules.length },
            ...STATUSES.map((value) => ({
              value,
              label: value,
              count: rules.filter((r) => r.status === value).length,
              tone: filterTone(value),
            })),
          ]}
        />
      )}
      <DataList
        id="personalization-rules"
        rows={shown}
        outside={{ total: rules.length, active: status !== "all", onClear: () => setStatus("all") }}
        columns={columns}
        text={(r) => `${r.name} ${r.condition} ${r.surface} ${env.brandName(r.brandId)}`}
        statusOf={(r) => r.status}
        defaultHidden={["brand", "region"]}
        actions={canCreate ? (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New rule
          </Button>
        ) : undefined}
        empty={
          rules.length > 0 ? (
            <FilteredEmpty onClear={() => setStatus("all")}>No decision rule in this scope is {status.toLowerCase()}.</FilteredEmpty>
          ) : (
            <EmptyState
              icon={Split}
              title="Decision rules choose the next best content for each visitor."
              action={canCreate ? { label: "New rule", onClick: () => setEditing("new") } : undefined}
            />
          )
        }
      />
      {opened && <RuleDetailSheet env={env} rule={opened} onClose={() => setOpenId("")} />}
      {editing && (
        <RuleDialog
          key={editing === "new" ? "new" : editing.id}
          env={env}
          rule={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDelete
          name={deleting.name}
          title={`Delete ${deleting.name}?`}
          links={links}
          linkNote="These records go with the rule."
          onConfirm={() => remove(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
