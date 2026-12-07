/**
 * FR-9.1.02 and FR-9.1.05. Pausing and activating write to the variant alone, so
 * the rule never changes, and each action goes through its check first.
 */

import { useState } from "react";
import { Layers, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty, OpenRowButton } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { BlockNote, ConfirmDelete } from "@/components/guardrails/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  activationBlockers, deleteBlock, pauseBlock, variantHits, variantLinks, type DecisionRule, type Variant, type VariantStatus,
} from "@/data/enterprise/personalization";
import { GuardrailBadge, VariantStatusBadge } from "./shared";
import { VARIANT_TONE } from "./tones";
import { VariantDetailSheet } from "./VariantDetailSheet";
import { VariantDialog } from "./VariantDialog";
import { VariantThumb } from "./VariantPreview";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

/** What this variant is to its rule, for the list. */
function partOf(variant: Variant, rule: DecisionRule | undefined): string {
  const parts = [
    ...(rule?.fallbackVariantId === variant.id ? ["Fallback"] : []),
    ...(rule?.controlVariantId === variant.id ? ["Control"] : []),
  ];
  return parts.length > 0 ? parts.join(" and ") : "Treatment";
}

const STATUSES: readonly VariantStatus[] = ["Active", "Draft", "Paused"];
type StatusFilter = "all" | VariantStatus;

export function VariantsTab({ env }: { env: PersonalizationEnv }) {
  const [editing, setEditing] = useState<Variant | "new" | null>(null);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [openId, setOpenId] = useState("");
  const variants = env.scopedVariants;
  const shown = status === "all" ? variants : variants.filter((v) => v.status === status);
  /* Read from the live list by id, so the sheet follows a pause or an edit made behind it. */
  const opened = variants.find((v) => v.id === openId);
  const [deleting, setDeleting] = useState<Variant | null>(null);
  const [notice, setNotice] = useState<{ title: string; reasons: string[] } | null>(null);
  const ruleOf = (v: Variant) => env.rules.records.find((r) => r.id === v.ruleId);
  const canCreate = env.scopedRules.some((r) => env.canSupply(r.brandId));

  const activate = (variant: Variant) => {
    const reasons = activationBlockers(variant, env.ctx);
    if (reasons.length > 0) {
      setNotice({ title: `${variant.name} cannot be activated`, reasons });
      return;
    }
    setNotice(null);
    env.variants.updateIn(variant.id, { status: "Active" });
    toast.success(`${variant.name} is active`);
  };
  const pause = (variant: Variant) => {
    const block = pauseBlock(variant, env.ctx);
    if (block) {
      setNotice({ title: `${variant.name} cannot be paused`, reasons: [block] });
      toast.warning(block);
      return;
    }
    setNotice(null);
    env.variants.updateIn(variant.id, { status: "Paused" });
    toast.success(`${variant.name} is paused. The rule is unchanged.`);
  };
  const askDelete = (variant: Variant) => {
    const block = deleteBlock(variant, env.ctx);
    if (block) {
      setNotice({ title: `${variant.name} cannot be deleted`, reasons: [block] });
      return;
    }
    setNotice(null);
    setDeleting(variant);
  };
  const remove = (variant: Variant) => {
    const rule = ruleOf(variant);
    if (rule?.fallbackVariantId === variant.id) env.rules.updateIn(rule.id, { fallbackVariantId: "" });
    if (rule?.controlVariantId === variant.id) env.rules.updateIn(rule.id, { controlVariantId: "" });
    env.variants.removeFrom(variant.id);
    setDeleting(null);
    toast.success(`${variant.name} deleted`);
  };

  const columns: Column<Variant>[] = [
    { key: "preview", label: "Preview", cell: (v) => <VariantThumb variant={v} className="w-16" /> },
    {
      key: "name", label: "Variant",
      cell: (v) => (
        <div className="min-w-40">
          <p className="font-medium">{v.name}</p>
          <p className="text-xs text-muted-foreground">{v.id}, {partOf(v, ruleOf(v))}</p>
        </div>
      ),
      sort: (v) => v.name, csv: (v) => v.name,
    },
    { key: "rule", label: "Decision rule", cell: (v) => env.ruleName(v.ruleId), sort: (v) => env.ruleName(v.ruleId), csv: (v) => env.ruleName(v.ruleId) },
    { key: "part", label: "Part", cell: (v) => partOf(v, ruleOf(v)), sort: (v) => partOf(v, ruleOf(v)), csv: (v) => partOf(v, ruleOf(v)) },
    {
      key: "entry", label: "Content entry",
      cell: (v) => env.entryOf(v.entryId)?.title ?? <span className="text-destructive">Entry missing</span>,
      sort: (v) => env.entryOf(v.entryId)?.title ?? "", csv: (v) => env.entryOf(v.entryId)?.title ?? "Entry missing",
    },
    {
      key: "entryState", label: "Entry state",
      cell: (v) => <StatusBadge status={env.entryOf(v.entryId)?.state ?? "Blocked"} />,
      sort: (v) => env.entryOf(v.entryId)?.state ?? "", csv: (v) => env.entryOf(v.entryId)?.state ?? "",
    },
    {
      key: "status", label: "Status",
      cell: (v) => <VariantStatusBadge status={v.status} />,
      sort: (v) => v.status, csv: (v) => v.status,
    },
    {
      key: "guardrails", label: "Guardrails",
      cell: (v) => <GuardrailBadge blocked={variantHits(v, env.ctx).length > 0} />,
      sort: (v) => variantHits(v, env.ctx).length,
      csv: (v) => (variantHits(v, env.ctx).length > 0 ? "Blocked" : "Clear"),
    },
    {
      key: "actions", label: "Actions",
      cell: (v) => {
        const brandId = ruleOf(v)?.brandId ?? "";
        const operate = env.canOperate(brandId);
        const supply = env.canSupply(brandId);
        if (!operate && !supply) return <span className="text-xs text-muted-foreground">Read only</span>;
        return (
          <div className="flex flex-wrap gap-1">
            {operate && v.status === "Active" && (
              <Button size="sm" variant="outline" onClick={() => pause(v)} aria-label={`Pause ${v.name}`}>Pause</Button>
            )}
            {operate && v.status !== "Active" && (
              <Button size="sm" onClick={() => activate(v)} aria-label={`${v.status === "Paused" ? "Resume" : "Activate"} ${v.name}`}>
                {v.status === "Paused" ? "Resume" : "Activate"}
              </Button>
            )}
            {supply && (
              <>
                <Button size="sm" variant="outline" onClick={() => setEditing(v)} aria-label={`Edit ${v.name}`}>
                  <Pencil className="mr-1 h-3 w-3" aria-hidden="true" /> Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => askDelete(v)} aria-label={`Delete ${v.name}`}>Delete</Button>
              </>
            )}
          </div>
        );
      },
    },
    {
      key: "details", label: "Details",
      cell: (v) => <OpenRowButton label={`Open details of ${v.name}`} onClick={() => setOpenId(v.id)} />,
    },
  ];

  return (
    <div className="space-y-3">
      {variants.length > 0 && (
        <StatusFilterCards<StatusFilter>
          label="Filter variants by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All variants", count: variants.length },
            ...STATUSES.map((value) => ({
              value,
              label: value,
              count: variants.filter((v) => v.status === value).length,
              // The card takes the colour of the status pill in the grid.
              tone: filterTone(VARIANT_TONE[value]),
            })),
          ]}
        />
      )}
      {notice && (
        <BlockNote title={notice.title} testId="variant-block">
          <ul className="list-disc pl-4">{notice.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </BlockNote>
      )}
      <DataList
        id="personalization-variants"
        rows={shown}
        outside={{ total: variants.length, active: status !== "all", onClear: () => setStatus("all") }}
        columns={columns}
        text={(v) => `${v.name} ${env.ruleName(v.ruleId)} ${env.entryOf(v.entryId)?.title ?? ""}`}
        statusOf={(v) => v.status}
        defaultHidden={["part"]}
        actions={canCreate ? (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New variant
          </Button>
        ) : undefined}
        empty={
          variants.length > 0 ? (
            <FilteredEmpty onClear={() => setStatus("all")}>No variant in this scope is {status.toLowerCase()}.</FilteredEmpty>
          ) : (
            <EmptyState
              icon={Layers}
              title="Variants link content entries to a decision rule."
              action={canCreate ? { label: "New variant", onClick: () => setEditing("new") } : undefined}
            />
          )
        }
      />
      {opened && <VariantDetailSheet env={env} variant={opened} onClose={() => setOpenId("")} />}
      {editing && (
        <VariantDialog
          key={editing === "new" ? "new" : editing.id}
          env={env}
          variant={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDelete
          name={deleting.name}
          title={`Delete ${deleting.name}?`}
          links={variantLinks(deleting, env.ctx)}
          linkNote="This variant is still linked to these records."
          onConfirm={() => remove(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
