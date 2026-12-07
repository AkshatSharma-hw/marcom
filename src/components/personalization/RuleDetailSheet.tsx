/**
 * One decision rule, opened from the list: who it decides for, where it lands
 * and the variants it chooses between, each drawn as it would be served.
 * Read only: editing and publishing stay on the list, behind their checks.
 */

import { Code, DetailSection, Fact, FactGrid } from "@/components/automation/detailKit";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  offerLabel, rulePublishBlockers, runningTestOf, variantsOfRule, type DecisionRule,
} from "@/data/enterprise/personalization";
import { fmtDateShort, plural } from "@/lib/format";
import { RuleStatusBadge, VariantStatusBadge } from "./shared";
import { VariantThumb } from "./VariantPreview";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

export function RuleDetailSheet({ env, rule, onClose }: { env: PersonalizationEnv; rule: DecisionRule; onClose: () => void }) {
  const variants = variantsOfRule(rule.id, env.variants.records);
  const test = runningTestOf(rule.id, env.tests.records);
  const blockers = rule.status === "Draft" ? rulePublishBlockers(rule, env.ctx) : [];
  const offers = rule.offerIds.map((id) => offerLabel(id, env.edb.offers, env.entries.records));
  const partOf = (variantId: string): string =>
    [
      ...(rule.fallbackVariantId === variantId ? ["Fallback"] : []),
      ...(rule.controlVariantId === variantId ? ["Control"] : []),
    ].join(" and ") || "Treatment";

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="rule-detail">
        <SheetHeader>
          <SheetTitle>{rule.name}</SheetTitle>
          <SheetDescription>
            <Code>{rule.id}</Code> · {env.brandName(rule.brandId)} · priority {rule.priority}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <RuleStatusBadge status={rule.status} />
            {rule.publishedOn && <span className="text-xs text-muted-foreground">Published {fmtDateShort(rule.publishedOn)}</span>}
          </div>

          <FactGrid>
            <Fact label="Surface">{rule.surface}</Fact>
            <Fact label="Placement">{rule.placementId ? <Code>{rule.placementId}</Code> : "Not placed"}</Fact>
            <Fact label="Persona">{env.personaName(rule.personaId)}</Fact>
            <Fact label="Region">{env.regionName(rule.regionId)}</Fact>
            <Fact label="Audience" wide><code className="break-words text-xs">{rule.condition}</code></Fact>
            <Fact label="Offers" wide>{offers.length > 0 ? offers.join(", ") : "None"}</Fact>
            <Fact label="Owner">{env.db.stakeholders.find((s) => s.id === rule.ownerStakeholderId)?.name ?? "Unassigned"}</Fact>
            <Fact label="Bandit test">{test ? `${test.name}, running` : "None running"}</Fact>
          </FactGrid>

          {blockers.length > 0 && (
            <DetailSection title="Before it can be published" chip={plural(blockers.length, "item")}>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-destructive">
                {blockers.map((reason) => <li key={reason}>{reason}</li>)}
              </ul>
            </DetailSection>
          )}

          <DetailSection title="Variants" chip={plural(variants.length, "variant")}>
            {variants.length === 0 ? (
              <p className="text-xs text-muted-foreground">No variant is linked to this rule yet.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {variants.map((variant) => (
                  <li key={variant.id} className="flex items-center gap-3 p-2.5">
                    <VariantThumb variant={variant} className="w-16 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{variant.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {partOf(variant.id)} · {env.entryOf(variant.entryId)?.title ?? "Entry missing"}
                      </p>
                    </div>
                    <VariantStatusBadge status={variant.status} />
                  </li>
                ))}
              </ul>
            )}
          </DetailSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}
