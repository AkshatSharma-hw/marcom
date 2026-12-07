/** FR-X6.05 Role ladders: the levels and the skills each one requires. */

import { useMemo } from "react";

import { DataList, type Column } from "@/components/programs/DataList";
import { laddersForBrands, levelLabel, skillName, type LadderLevel } from "@/data/enterprise/people";
import { ScopeEmpty } from "./shared";
import type { PeopleEnv } from "./usePeopleEnv";

interface Rung extends LadderLevel {
  id: string;
  ladder: string;
  people: number;
}

const skillsText = (rung: Rung) => rung.requires.map((r) => `${skillName(r.skillId)} at level ${levelLabel(r.level)}`).join("; ");

export function CareerTab({ env }: { env: PeopleEnv }) {
  const rows = useMemo<Rung[]>(
    () =>
      laddersForBrands(env.brandIds, env.modelOf).flatMap((ladder) =>
        ladder.levels.map((level) => ({
          ...level,
          id: `${ladder.id}-${level.level}`,
          ladder: ladder.name,
          people: env.people.filter((p) => p.disciplineId === ladder.disciplineId && p.level === level.level).length,
        })),
      ),
    [env.brandIds, env.modelOf, env.people],
  );

  const columns: Column<Rung>[] = [
    { key: "ladder", label: "Ladder", cell: (r) => r.ladder, sort: (r) => r.ladder, csv: (r) => r.ladder },
    { key: "level", label: "Level", right: true, cell: (r) => r.level, sort: (r) => r.level, csv: (r) => r.level },
    { key: "title", label: "Title", cell: (r) => r.title, sort: (r) => r.title, csv: (r) => r.title },
    {
      key: "skills", label: "Skills required",
      cell: (r) => (
        <ul className="space-y-0.5">
          {r.requires.map((need) => <li key={need.skillId}>{skillName(need.skillId)}: level {levelLabel(need.level)}</li>)}
        </ul>
      ),
      csv: skillsText,
    },
    { key: "people", label: "People here", right: true, cell: (r) => r.people, sort: (r) => r.people, csv: (r) => r.people },
  ];

  return (
    <div className="space-y-2 pt-2">
      <p className="text-sm text-muted-foreground">Each person's next level, with what they hold today, is on their profile.</p>
      <DataList
        id="people-ladders"
        rows={rows}
        columns={columns}
        text={(r) => `${r.ladder} ${r.title} ${skillsText(r)}`}
        statusOf={(r) => r.ladder}
        statusLabel="ladders"
        empty={<ScopeEmpty title="Role ladders show the levels on each discipline used in scope. None are in this scope." onClear={env.clearScope} />}
      />
    </div>
  );
}
