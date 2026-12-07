/**
 * FR-4.2.05. The brand health index where leaders read it: the scorecard and the
 * executive dashboard. It follows the brand scope, and stays off an agency's view
 * because FR-8.3.04 keeps performance outside their campaigns from them.
 */

import { BrandHealthTile } from "@/components/guardrails/BrandHealthTile";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";

export function BrandHealthSummary({ className }: { className?: string }) {
  const { role } = useRole();
  const { brandId } = useScope();
  if (role === "Agency User") return null;
  return <BrandHealthTile brandId={brandId} className={className} />;
}
