/** The people list. Each name opens that person's profile. */

import { ChevronRight } from "lucide-react";

import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { displayEmail } from "@/data/enterprise/customers";
import { disciplineName, type Person } from "@/data/enterprise/people";
import { PersonEmail, ScopeEmpty } from "./shared";
import type { PeopleEnv } from "./usePeopleEnv";

/** First and last initial, for the circle beside a name. */
const initialsOf = (name: string): string => {
  const words = name.split(/\s+/).filter(Boolean);
  return [words[0], words.length > 1 ? words[words.length - 1] : ""].map((w) => w?.charAt(0) ?? "").join("").toUpperCase();
};

export function PeopleTab({ env, onOpen }: { env: PeopleEnv; onOpen: (personId: string) => void }) {
  const brands = env.heldBrandNames;
  const email = (p: Person) => displayEmail(p.email, env.showPii);
  const manager = (p: Person) => (env.lineManagers[p.id] ? env.personName(env.lineManagers[p.id]) : "None");

  const columns: Column<Person>[] = [
    {
      key: "name", label: "Name",
      cell: (p) => (
        <span className="flex items-center gap-2">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground"
            aria-hidden="true"
          >
            {initialsOf(p.name)}
          </span>
          <button
            type="button"
            className="rounded-sm text-left text-info underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onOpen(p.id)}
          >
            {p.name}
          </button>
        </span>
      ),
      sort: (p) => p.name,
      csv: (p) => p.name,
    },
    { key: "title", label: "Title", cell: (p) => p.title, sort: (p) => p.title, csv: (p) => p.title },
    { key: "discipline", label: "Discipline", cell: (p) => disciplineName(p.disciplineId), sort: (p) => disciplineName(p.disciplineId), csv: (p) => disciplineName(p.disciplineId) },
    { key: "level", label: "Level", right: true, cell: (p) => p.level, sort: (p) => p.level, csv: (p) => p.level },
    { key: "brands", label: "Brands", cell: brands, sort: brands, csv: brands },
    { key: "region", label: "Region", cell: (p) => env.regionName(p.regionId), sort: (p) => env.regionName(p.regionId), csv: (p) => env.regionName(p.regionId) },
    { key: "manager", label: "Line manager", cell: manager, sort: manager, csv: manager },
    { key: "email", label: "Email", cell: (p) => <PersonEmail email={p.email} showPii={env.showPii} />, sort: email, csv: email },
    {
      key: "open", label: "Open",
      cell: (p) => (
        <button
          type="button"
          aria-label={`Open the profile of ${p.name}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onOpen(p.id)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="x6-people-directory" />
      </div>
      <DataList
        id="people-directory"
        rows={env.people}
        columns={columns}
        /* The displayed email only, so a search cannot confirm a masked address. */
        text={(p) => `${p.name} ${p.title} ${disciplineName(p.disciplineId)} ${email(p)}`}
        statusOf={(p) => disciplineName(p.disciplineId)}
        statusLabel="disciplines"
        defaultHidden={["region"]}
        empty={<ScopeEmpty title="This list shows the people on the brands in scope. Nobody is in this scope." onClear={env.clearScope} />}
      />
    </div>
  );
}
