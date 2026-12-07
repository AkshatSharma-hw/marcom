/**
 * One variant, opened from the list: what it serves, how it would look, and
 * what the brand rules found in its copy. Read only: pausing, activating and
 * editing stay on the list, behind their checks.
 */

import { Code, DetailSection, Fact, FactGrid } from "@/components/automation/detailKit";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { effectiveFields, rulesAppliedTo, variantHits, type Variant } from "@/data/enterprise/personalization";
import { plural } from "@/lib/format";
import { GuardrailBadge, VariantStatusBadge } from "./shared";
import { VariantPreview } from "./VariantPreview";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

export function VariantDetailSheet({ env, variant, onClose }: { env: PersonalizationEnv; variant: Variant; onClose: () => void }) {
  const rule = env.rules.records.find((r) => r.id === variant.ruleId);
  const entry = env.entryOf(variant.entryId);
  const fields = effectiveFields(variant, entry);
  const hits = variantHits(variant, env.ctx);
  const applied = rulesAppliedTo(variant, env.ctx);
  const own = (key: string): boolean => Boolean(variant.overrides[key]?.trim());
  const part = [
    ...(rule?.fallbackVariantId === variant.id ? ["Fallback"] : []),
    ...(rule?.controlVariantId === variant.id ? ["Control"] : []),
  ].join(" and ") || "Treatment";

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="variant-detail">
        <SheetHeader>
          <SheetTitle>{variant.name}</SheetTitle>
          <SheetDescription>
            <Code>{variant.id}</Code> · {part}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <VariantStatusBadge status={variant.status} />
            <GuardrailBadge blocked={hits.length > 0} />
          </div>

          <VariantPreview env={env} variant={variant} />

          <FactGrid>
            <Fact label="Decision rule">{env.ruleName(variant.ruleId)}</Fact>
            <Fact label="Brand">{rule ? env.brandName(rule.brandId) : "Rule missing"}</Fact>
            <Fact label="Surface">{rule?.surface ?? "Rule missing"}</Fact>
            <Fact label="Owner">{env.db.stakeholders.find((s) => s.id === variant.ownerStakeholderId)?.name ?? "Unassigned"}</Fact>
            <Fact label="Content entry">{entry ? entry.title : <span className="text-destructive">Entry missing</span>}</Fact>
            <Fact label="Entry state"><StatusBadge status={entry?.state ?? "Blocked"} /></Fact>
          </FactGrid>

          <DetailSection title="Copy that would go out" chip={own("title") || own("summary") ? "Variant copy on top" : "Entry copy"}>
            <FactGrid>
              <Fact label={own("title") ? "Headline (variant copy)" : "Headline (from the entry)"} wide>
                <span dir="auto">{fields.title || "None"}</span>
              </Fact>
              <Fact label={own("summary") ? "Summary (variant copy)" : "Summary (from the entry)"} wide>
                <span dir="auto">{fields.summary || "None"}</span>
              </Fact>
            </FactGrid>
          </DetailSection>

          <DetailSection title="Guardrails" chip={`${plural(applied.length, "rule")} applied`}>
            {hits.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nothing prohibited was found in this copy.</p>
            ) : (
              <ul className="space-y-0.5 text-xs text-destructive">
                {hits.map((hit) => <li key={`${hit.ruleId}${hit.fieldKey}`}>{hit.message}</li>)}
              </ul>
            )}
          </DetailSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}
