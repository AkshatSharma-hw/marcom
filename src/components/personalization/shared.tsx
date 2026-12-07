/** Small pieces every personalization tab uses. */

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import type { RuleStatus, VariantStatus } from "@/data/enterprise/personalization";
import { VARIANT_TONE } from "./tones";

export function VariantStatusBadge({ status }: { status: VariantStatus }) {
  return <StatusBadge status={VARIANT_TONE[status]}>{status}</StatusBadge>;
}

export function RuleStatusBadge({ status }: { status: RuleStatus }) {
  return <StatusBadge status={status} />;
}

export function GuardrailBadge({ blocked }: { blocked: boolean }) {
  return blocked ? <StatusBadge status="Blocked" /> : <StatusBadge status="On track">Clear</StatusBadge>;
}
