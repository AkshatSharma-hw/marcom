/**
 * FR-4.2.05. The brand health index as a governed tile, for the scorecard and the
 * executive dashboard. It reads the live studies and weights, so a weight change
 * shows here at once. It needs the data and scope providers, as every page has.
 */

import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { useBrandHealth } from "./useBrandHealth";

export function BrandHealthTile(props: { brandId?: string; title?: string; className?: string }) {
  const { tile } = useBrandHealth(props.brandId);
  return <GovernedKpiTile {...tile} title={props.title} className={props.className} />;
}
