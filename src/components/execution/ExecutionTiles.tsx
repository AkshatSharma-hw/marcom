/** The page's KPI tiles. The blueprint gives an agency no KPI view, so its tiles are masked. */

import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { executionTiles } from "@/data/enterprise/execution";
import type { ExecutionEnv } from "./useExecutionEnv";

export function ExecutionTiles({ env }: { env: ExecutionEnv }) {
  const tiles = executionTiles({
    health: env.rows.map((r) => r.health),
    pendingApprovals: env.pendingApprovals.length,
    overdueApprovals: env.overdueApprovals.length,
    waitingTasks: env.waitingTasks.length,
    overdueTasks: env.overdueTasks.length,
  });
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} masked={env.agency !== null} />)}
    </div>
  );
}
