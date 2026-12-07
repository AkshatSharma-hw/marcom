/**
 * FR-9.1.05. Every variant against the brand rules that bind it. The scan reads the
 * live entry and the live rule list, so a change in M4.2 or M6.2 shows here at once.
 */

import { useState } from "react";
import { ShieldCheck } from "lucide-react";

import { FilteredEmpty } from "@/components/automation/detailKit";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { rulesAppliedTo, variantHits, type Variant } from "@/data/enterprise/personalization";
import { GuardrailBadge, VariantStatusBadge } from "./shared";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

type ResultFilter = "all" | "Blocked" | "Clear";

export function GuardrailsTab({ env }: { env: PersonalizationEnv }) {
  const [result, setResult] = useState<ResultFilter>("all");
  const hitsOf = (v: Variant) => variantHits(v, env.ctx);
  const resultOf = (v: Variant): "Blocked" | "Clear" => (hitsOf(v).length > 0 ? "Blocked" : "Clear");
  const variants = env.scopedVariants;
  const blocked = variants.filter((v) => resultOf(v) === "Blocked").length;
  const shown = result === "all" ? variants : variants.filter((v) => resultOf(v) === result);
  const brandOf = (v: Variant) => env.brandName(env.rules.records.find((r) => r.id === v.ruleId)?.brandId ?? "");
  const applied = (v: Variant) => rulesAppliedTo(v, env.ctx);
  const scanned = (v: Variant) => applied(v).filter((r) => r.type === "Prohibited claim").length;

  const columns: Column<Variant>[] = [
    { key: "variant", label: "Variant", cell: (v) => <span className="font-medium">{v.name}</span>, sort: (v) => v.name, csv: (v) => v.name },
    { key: "brand", label: "Brand", cell: brandOf, sort: brandOf, csv: brandOf },
    { key: "rule", label: "Decision rule", cell: (v) => env.ruleName(v.ruleId), sort: (v) => env.ruleName(v.ruleId), csv: (v) => env.ruleName(v.ruleId) },
    { key: "entry", label: "Content entry", cell: (v) => env.entryOf(v.entryId)?.title ?? "Entry missing", csv: (v) => env.entryOf(v.entryId)?.title ?? "Entry missing" },
    { key: "status", label: "Status", cell: (v) => <VariantStatusBadge status={v.status} />, sort: (v) => v.status, csv: (v) => v.status },
    {
      key: "rules", label: "Rules applied", right: true,
      cell: (v) => `${applied(v).length} (${scanned(v)} scanned)`,
      sort: (v) => applied(v).length, csv: (v) => applied(v).length,
    },
    {
      key: "result", label: "Result",
      cell: (v) => <GuardrailBadge blocked={hitsOf(v).length > 0} />,
      sort: (v) => hitsOf(v).length, csv: (v) => (hitsOf(v).length > 0 ? "Blocked" : "Clear"),
    },
    {
      key: "found", label: "What it found",
      cell: (v) => {
        const hits = hitsOf(v);
        if (hits.length === 0) return <span className="text-xs text-muted-foreground">Nothing prohibited</span>;
        return (
          <ul className="space-y-0.5 text-xs text-destructive">
            {hits.map((hit) => <li key={`${hit.ruleId}${hit.fieldKey}`}>{hit.message}</li>)}
          </ul>
        );
      },
      csv: (v) => hitsOf(v).map((hit) => hit.message).join(" "),
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Every corporate, brand and product rule binds these variants. Prohibited wording is scanned in the entry's fields and the variant's own copy, and a hit stops it being published or activated. An entry carries no claims, so wording alone decides. Allowed claim and usage rules have no text test here, and M4.2 checks them on the asset.
      </p>
      {variants.length > 0 && (
        <StatusFilterCards<ResultFilter>
          label="Filter variants by guardrail result"
          value={result}
          onChange={setResult}
          options={[
            { value: "all", label: "All variants", count: variants.length },
            { value: "Blocked", label: "Blocked", count: blocked, tone: "destructive" },
            { value: "Clear", label: "Clear", count: variants.length - blocked, tone: "success" },
          ]}
        />
      )}
      <DataList
        id="personalization-guardrails"
        rows={shown}
        outside={{ total: variants.length, active: result !== "all", onClear: () => setResult("all"), keepStatusFilter: true }}
        columns={columns}
        text={(v) => `${v.name} ${env.ruleName(v.ruleId)} ${brandOf(v)}`}
        statusOf={(v) => (hitsOf(v).length > 0 ? "Blocked" : "Clear")}
        statusLabel="results"
        defaultHidden={["brand"]}
        empty={
          variants.length > 0 ? (
            <FilteredEmpty onClear={() => setResult("all")}>No variant in this scope is {result.toLowerCase()}.</FilteredEmpty>
          ) : (
            <EmptyState icon={ShieldCheck} title="Guardrails read every variant in this scope, and there are none yet." />
          )
        }
      />
    </div>
  );
}
