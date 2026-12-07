/**
 * How a variant would look where its rule serves it. The words are the ones
 * that would go out: the content entry's fields with the variant's own copy on
 * top, read through the same function the guardrail scan uses.
 */

import { DesignPreview, DesignThumb } from "@/components/platform/DesignPreview";
import { effectiveFields, type Variant } from "@/data/enterprise/personalization";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

/** Every surface a rule can fill is a slot on a web page. */
const FORMAT = "web" as const;

export function VariantThumb({ variant, className }: { variant: Variant; className?: string }) {
  return <DesignThumb format={FORMAT} seed={variant.id} label={variant.name} className={className} />;
}

export function VariantPreview({ env, variant }: { env: PersonalizationEnv; variant: Variant }) {
  const rule = env.rules.records.find((r) => r.id === variant.ruleId);
  const entry = env.entryOf(variant.entryId);
  const fields = effectiveFields(variant, entry);
  return (
    <DesignPreview
      format={FORMAT}
      seed={variant.id}
      brand={rule ? env.brandName(rule.brandId) : undefined}
      headline={fields.title}
      body={fields.summary}
      meta={rule?.surface}
      caption={`${rule?.surface ?? "No surface"} · ${entry ? entry.title : "Entry missing"} · layout mock-up`}
    />
  );
}
