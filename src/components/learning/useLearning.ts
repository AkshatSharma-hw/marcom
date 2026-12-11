import { useMemo } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import {
  LEARNING_COLLECTIONS, getLearningSeed, learningAccess, tagOptions,
  type LearningReview, type LearningScope, type Playbook, type StopContext,
} from "@/data/enterprise/learning";
import { LOOP_COLLECTIONS, getLoopSeed, type Program, type ProgramDecision, type StopRecord } from "@/data/enterprise/loop";
import type { FocusArea } from "@/data/enterprise/types";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

/** The module's shared reads. Each tab takes what it needs from here. */
export function useLearning() {
  const seed = getLearningSeed();
  const loop = getLoopSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<LearningScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );
  const reviews = useHeldCollection<LearningReview>(LEARNING_COLLECTIONS.reviews, seed.reviews);
  const playbooks = useHeldCollection<Playbook>(LEARNING_COLLECTIONS.playbooks, seed.playbooks);
  const stopRecords = useHeldCollection<StopRecord>(LOOP_COLLECTIONS.stopRecords, loop.stopRecords);
  const decisions = useHeldCollection<ProgramDecision>(LOOP_COLLECTIONS.decisions, loop.decisions).records;
  const programs = useHeldCollection<Program>(LOOP_COLLECTIONS.programs, loop.programs).records;
  const focusAreas = useHeldCollection<FocusArea>("strategy.focusAreas", edb.focusAreas).records;
  const options = useMemo(() => tagOptions(db, edb, focusAreas), [db, edb, focusAreas]);
  const stopContext: StopContext = { programs, decisions, stopRecords: stopRecords.records };
  /* The signed-in person, so one of several in a role files and approves as themselves (LRN-003). */
  const me = signedInPersonIn(db.stakeholders, role, userId);
  /* Not held: bell items reach people whatever they hold. */
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const access = learningAccess(db, role);
  const labelOf = (ref: string): string => options.find((o) => o.ref === ref)?.label ?? ref.slice(ref.indexOf(":") + 1);
  const brandName = (id: string): string => (id ? brandLabel(db.brands, id) : "Enterprise-wide");
  const personName = (id: string): string => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  return {
    edb, db, role, scope, reviews, playbooks, stopRecords, decisions, programs, options,
    stopContext, me, access, labelOf, brandName, personName, notifications,
  };
}

export type Learning = ReturnType<typeof useLearning>;
