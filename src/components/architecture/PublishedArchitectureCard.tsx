/**
 * FR-4.1.05. An approved architecture version is published to the Rulebook, so
 * the Rulebook shows it. The version itself lives in Brand architecture.
 */

import { Link } from "react-router-dom";

import { Card, CardContent } from "@/components/ui/card";
import {
  ARCHITECTURE_COLLECTIONS,
  getArchitectureSeed,
  publishedCoverage,
  publishedVersion,
  type ArchitectureVersion,
} from "@/data/enterprise/architecture";
import { fmtDate } from "@/lib/format";
import { canReachPath, useRole } from "@/lib/rbac";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";

export function PublishedArchitectureCard() {
  const { role } = useRole();
  const db = useLiveDB();
  const { records } = useHeldCollection<ArchitectureVersion>(
    ARCHITECTURE_COLLECTIONS.versions,
    getArchitectureSeed().versions,
  );
  const version = publishedVersion(records);
  if (!version) return null;
  /* RULE-001: the brands on the published map, not the cards approved in it. */
  const { coverage, summary } = publishedCoverage(version, db.brands);
  return (
    <Card data-testid="published-architecture">
      <CardContent className="flex flex-wrap items-baseline justify-between gap-2 p-4 text-sm">
        <div>
          <span className="font-medium">Brand architecture version {version.version}</span>{" "}
          <span className="text-muted-foreground">
            published{version.approvedOn ? ` ${fmtDate(version.approvedOn)}` : ""}, {coverage}.
          </span>
          {summary && <div className="text-muted-foreground">{summary}</div>}
        </div>
        {canReachPath(role, "/architecture") && (
          <Link to="/architecture" className="text-info hover:underline">
            Open brand architecture
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
