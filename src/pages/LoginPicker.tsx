// Seeded-identity login picker (BLUEPRINT.md Part 6 §4): the persona is
// chosen by signing in as a seeded person — choosing a person, not
// flipping a switch. Rendered full-screen outside AppLayout.

import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { safeNext } from "@/lib/viewAs";
import { Search, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { CompanyMenu } from "@/components/layout/CompanyMenu";
import { homeRouteOf, useRole } from "@/lib/rbac";
import { getSeedDB } from "@/data/seed";
import type { Stakeholder } from "@/data/types";
import { accessPeople, seededHeldScope } from "@/data/enterprise/access";
import { PERSON_GROUPS, functionOf, isOverlayId, personTitleOf } from "@/data/enterprise/accessUsers";
import { heldScopeLabelOf } from "@/data/enterprise/scopeLabel";

const { brands: seedBrands } = getSeedDB();
/* The roster plus the people the access overlay adds. */
const seedStakeholders = accessPeople();

const brandNameById = new Map(seedBrands.map((b) => [b.id, b.name]));

/**
 * What a person's card reads, and what the search box looks through. XC-007: the card
 * names the scope the person's grants give them, the same scope the page header reads
 * once they are signed in, for everyone on the roster and the overlay alike. (It read
 * the roster record's home unit and region before, so the CMO's card said "Home Care · GB"
 * while every page then showed the whole company.)
 */
function cardOf(person: Stakeholder) {
  const held = seededHeldScope(person.id);
  const brandIds = held.brandIds ?? [];
  const brandNames = brandIds.map((id) => brandNameById.get(id) ?? id);
  /* The brand part is the badges below; the line names the business units and regions. */
  const where = held.removed ? "Access removed" : heldScopeLabelOf(held).split(" · ").slice(1).join(" · ");
  return { brandNames, enterprise: !held.removed && held.brandIds === null, where, title: personTitleOf(person) };
}

/** Name, title, function, brand or region: whatever someone remembers a person by. */
function pickerMatches(person: Stakeholder, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const { brandNames, where, title } = cardOf(person);
  return [person.name, person.role, title, functionOf(person.role), where, ...brandNames].some((text) => text.toLowerCase().includes(needle));
}

export default function LoginPicker() {
  const { role, setRole, userId, signedIn: hasSignedIn } = useRole();
  const [query, setQuery] = useState("");
  /* LOGIN-003: a visitor sent here from a link returns to it after choosing. */
  const [params] = useSearchParams();
  const next = params.get("next");
  const navigate = useNavigate();

  const groups = useMemo(
    () =>
      PERSON_GROUPS.map((group) => ({
        group,
        people: seedStakeholders.filter((person) => functionOf(person.role) === group && pickerMatches(person, query)),
      })).filter(({ people }) => people.length > 0),
    [query],
  );

  return (
    <div className="min-h-screen bg-background px-6 py-12">
      <div className="mx-auto w-full max-w-4xl">
        <header className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">MarCom</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Brand to Demand · Enterprise Singularity Platform
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Choose an identity to sign in as — the role drives your home
            screen, navigation, and data access
          </p>
          {/* The same company choice as the top bar. It reloads here, so the people
              below are the chosen company's. */}
          <div className="mt-4 flex justify-center">
            <CompanyMenu to="/login" wide />
          </div>
        </header>

        {seedStakeholders.length === 0 && (
          <EmptyState
            icon={Users}
            title="No identities available"
            hint="No seeded people were found to sign in as."
          />
        )}

        {seedStakeholders.length > 0 && (
          <div className="relative mx-auto mb-8 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              className="pl-9"
              placeholder="Search by name, title, function or brand"
              aria-label="Search identities"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        )}

        {seedStakeholders.length > 0 && groups.length === 0 && (
          <EmptyState icon={Search} title="No identity matches" hint="Search by a person's name, their title, their function or a brand." />
        )}

        <div className="space-y-8">
          {groups.map(({ group, people }) => (
            <section key={group} aria-label={group}>
              <h2 className="mb-3 text-sm font-medium">
                {group} <span className="font-normal text-muted-foreground">({people.length})</span>
              </h2>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {people.map((person) => {
                  const isCurrent = hasSignedIn && person.role === role && person.id === userId;
                  const { brandNames, enterprise, where, title } = cardOf(person);
                  return (
                    <li key={person.id}>
                      <button
                        type="button"
                        onClick={() => {
                          /* A second person on a role needs naming. The first is the role's default. */
                          setRole(person.role, isOverlayId(person.id) ? person.id : undefined);
                          navigate(safeNext(next, homeRouteOf(person.role)));
                        }}
                        aria-label={`Sign in as ${person.name}, ${person.role}`}
                        className={
                          "flex h-full w-full flex-col gap-3 rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
                          (isCurrent ? "border-primary" : "border-border")
                        }
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-medium text-primary-foreground">
                            {person.avatar}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-medium">
                                {person.name}
                              </span>
                              {isCurrent && (
                                <Badge variant="outline" className="shrink-0 text-[11px]">
                                  Signed in
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {title}
                            </div>
                          </div>
                        </div>

                        <div className="text-xs text-muted-foreground">{where}</div>

                        <div className="flex flex-wrap gap-1">
                          {enterprise && (
                            <Badge variant="secondary" className="text-[11px] font-normal">Enterprise</Badge>
                          )}
                          {brandNames.map((name) => (
                            <Badge key={name} variant="secondary" className="text-[11px] font-normal">
                              {name}
                            </Badge>
                          ))}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
