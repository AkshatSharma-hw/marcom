/** The module's shared reads and rights, built once and handed to each tab. */

import { useCallback, useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { canSeePii } from "@/data/enterprise/customerData";
import {
  PEOPLE_COLLECTIONS, capabilityInScope, gapReport, getPeopleSeed, peopleBrandIds, peopleTiles, personInScope,
  readPlan, readablePlans, roleInScope,
  type CapabilityRow, type DevelopmentPlan, type OpenRole, type PeopleActor, type PeopleScope, type Person, type PersonSkill,
} from "@/data/enterprise/people";
import { scopeText } from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";

export function usePeopleEnv() {
  const seed = getPeopleSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId, setScope } = useScope();
  const scope = useMemo<PeopleScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const capability = useHeldCollection<CapabilityRow>(PEOPLE_COLLECTIONS.capability, seed.capability);
  const personSkills = useHeldCollection<PersonSkill>(PEOPLE_COLLECTIONS.personSkills, seed.personSkills);
  const roles = useHeldCollection<OpenRole>(PEOPLE_COLLECTIONS.roles, seed.roles);
  const plans = useHeldCollection<DevelopmentPlan>(PEOPLE_COLLECTIONS.plans, seed.plans);

  const { lineManagers } = seed;
  /* PEOPLE-002. The signed-in person, not the first one seeded with their role: three
     people hold Brand Manager, and only the Head of Brand manages the brand teams. Someone
     outside the roster (a brand's own Brand Manager) is nobody's line manager here, and
     holds the brands their grants give them. */
  const me = seed.people.find((p) => p.id === userId && p.appRole === role) ?? null;
  const signedIn = db.stakeholders.find((s) => s.id === userId && s.role === role);
  const heldBrandIds = me?.brandIds ?? signedIn?.brandIds;
  const actor = useMemo<PeopleActor>(
    () => ({ role, personId: me?.id ?? null, brandIds: heldBrandIds ?? [] }),
    [role, me, heldBrandIds],
  );

  /* SC-04: who this person may see at all. The scope switcher narrows it further. */
  const reachable = useMemo(
    () => seed.people.filter((p) => p.brandIds.some((id) => actor.brandIds.includes(id))),
    [seed.people, actor.brandIds],
  );
  const brandIds = useMemo(() => peopleBrandIds(actor.brandIds, scope, db), [actor.brandIds, scope, db]);
  const people = useMemo(() => reachable.filter((p) => personInScope(p, brandIds, scope)), [reachable, brandIds, scope]);

  const views = useMemo(
    () => capabilityInScope({ rows: capability.records, skills: personSkills.records, people: seed.people, brandIds, regionId }),
    [capability.records, personSkills.records, seed.people, brandIds, regionId],
  );
  /* Every brand and region, because a role's link is judged at brand level. */
  const allViews = useMemo(
    () => capabilityInScope({
      rows: capability.records, skills: personSkills.records, people: seed.people, brandIds: db.brands.map((b) => b.id),
    }),
    [capability.records, personSkills.records, seed.people, db.brands],
  );
  const scopedRoles = useMemo(
    () => roles.records.filter((r) => roleInScope(r, brandIds, scope)),
    [roles.records, brandIds, scope],
  );
  const report = useMemo(() => gapReport(views, scopedRoles, { allViews }), [views, scopedRoles, allViews]);
  const tiles = useMemo(() => peopleTiles({ report, roles: scopedRoles, allViews }), [report, scopedRoles, allViews]);

  /* The only two reads of a plan. A tab never holds a plan its viewer cannot open. */
  const openablePlans = useMemo(() => {
    const inView = new Set(people.map((p) => p.id));
    return readablePlans(plans.records, actor, lineManagers).filter((p) => inView.has(p.personId));
  }, [plans.records, actor, lineManagers, people]);
  const planFor = useCallback(
    (personId: string) => readPlan(plans.records.find((p) => p.personId === personId), actor, lineManagers),
    [plans.records, actor, lineManagers],
  );

  const modelOf = useCallback((id: string) => businessModelOf(id, edb), [edb]);
  const clearScope = useCallback(
    () => setScope({ brandId: undefined, businessUnitId: undefined, regionId: undefined }),
    [setScope],
  );

  return {
    seed, db, role, scope, me, actor, lineManagers, brandIds, regionId,
    reachable, people, views, allViews, report, tiles, scopedRoles, openablePlans, planFor, clearScope,
    capability, personSkills, roles, plans,
    showPii: canSeePii(role),
    scopeLabel: scopeText(scope, db),
    modelOf,
    personName: (id: string | null | undefined) => seed.people.find((p) => p.id === id)?.name ?? "Not set",
    brandName: (id: string) => brandLabel(db.brands, id),
    regionName: (id: string) => db.regions.find((r) => r.id === id)?.name ?? id,
    /* SC-04: a brand the viewer does not hold stays unnamed, even on a shared person. */
    heldBrandNames: (person: Person) =>
      person.brandIds.filter((id) => actor.brandIds.includes(id)).map((id) => brandLabel(db.brands, id)).join(", "),
  };
}

export type PeopleEnv = ReturnType<typeof usePeopleEnv>;
