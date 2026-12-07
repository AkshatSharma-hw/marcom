import { BookOpenCheck, CircleStop, Hourglass, LibraryBig } from "lucide-react";

import { KpiTile, type KpiTone } from "@/components/marcomm/KpiTile";
import {
  decisionsAwaitingRecord, learningKpis, visiblePlaybooks, visiblePrograms, visibleReviews,
} from "@/data/enterprise/learning";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort } from "@/lib/format";
import type { Learning } from "./useLearning";

const SOURCE = `To ${fmtDateShort(TODAY)}, seeded and local records`;

export function LearningTiles({ l }: { l: Learning }) {
  const programIds = new Set(visiblePrograms(l.programs, l.access, l.scope, l.db.campaigns).map((p) => p.id));
  const awaiting = decisionsAwaitingRecord(l.decisions, l.stopRecords.records).filter((d) => programIds.has(d.programId));
  const kpis = learningKpis(
    visibleReviews(l.reviews.records, l.access, l.scope),
    visiblePlaybooks(l.playbooks.records, l.access, l.scope),
    awaiting,
  );
  /* A count that waits on a person is amber, the tone its rows wear in the lists below. */
  const waiting = (count: number): KpiTone => (count > 0 ? "warning" : "neutral");
  const tiles = [
    { label: "Published reviews", value: kpis.published, icon: <BookOpenCheck />, tone: "neutral" as KpiTone, definition: "Approved reviews in the active scope. Drafts and submitted reviews are left out." },
    { label: "Awaiting approval", value: kpis.awaitingApproval, icon: <Hourglass />, tone: waiting(kpis.awaitingApproval), definition: "Submitted reviews their approver has not decided yet. A playbook needs approved reviews." },
    { label: "Stop records needed", value: kpis.stopRecordsNeeded, icon: <CircleStop />, tone: waiting(kpis.stopRecordsNeeded), definition: "Stop decisions with no stop record. These programs cannot close." },
    { label: "Playbooks to review", value: kpis.playbooksDue, icon: <LibraryBig />, tone: waiting(kpis.playbooksDue), definition: "Playbooks whose current version is more than 12 months old." },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((tile) => (
        <div key={tile.label} title={tile.definition}>
          <KpiTile label={tile.label} value={tile.value} tone={tile.tone} icon={tile.icon} sub={SOURCE} />
        </div>
      ))}
    </div>
  );
}
