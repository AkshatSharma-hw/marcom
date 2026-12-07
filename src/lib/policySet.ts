/**
 * CONT-003: the one rule for which policies a brand and compliance review runs. A brand
 * runs its own guardrail set plus every block-enforced policy that applies company-wide;
 * a block policy written for named brands (`brandIds`) runs only for those brands, so a
 * dish liquid is never blocked by the skin and hair rule.
 */
import type { Brand, Policy } from '@/data/types';

export function appliesToBrand(policy: Pick<Policy, 'brandIds'>, brandId: string | undefined): boolean {
  return !policy.brandIds || (brandId !== undefined && policy.brandIds.includes(brandId));
}

export function reviewPoliciesFor(
  brand: Pick<Brand, 'id' | 'guardrailPolicyIds'> | undefined,
  policies: readonly Policy[],
): Policy[] {
  const ids = new Set<string>(brand?.guardrailPolicyIds ?? []);
  for (const p of policies) if (p.enforcement === 'block' && appliesToBrand(p, brand?.id)) ids.add(p.id);
  return policies.filter((p) => ids.has(p.id));
}
