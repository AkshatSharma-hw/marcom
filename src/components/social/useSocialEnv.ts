/** The module's shared reads and rights, built once and handed to each tab. */

import { useCallback, useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type Claim } from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ManagedAsset } from "@/data/enterprise/channelCreative";
import type { RuleRecord } from "@/data/enterprise/guardrails";
import {
  getListeningSeed, matchesScope, scopeLabel,
  type AlertDelivery, type Escalation, type ListeningScope,
} from "@/data/enterprise/listening";
import {
  ESCALATION_QUEUE, SOCIAL_COLLECTIONS, WORKING_HOURS_ID, getSocialSeed, postsVisibleTo,
  type InboxItem, type SocialAccount, type SocialActor, type SocialPost, type WorkingHours,
} from "@/data/enterprise/social";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useCollection } from "@/store/DataStore";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { socialAccountAssignees } from "@/data/enterprise/accessProfiles";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function useSocialEnv() {
  const seed = getSocialSeed();
  const listening = getListeningSeed();
  const creative = getChannelCreativeSeed();
  const market = getBrandMarketSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<ListeningScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const accounts = useHeldCollection<SocialAccount>(SOCIAL_COLLECTIONS.accounts, seed.accounts);
  const posts = useHeldCollection<SocialPost>(SOCIAL_COLLECTIONS.posts, seed.posts);
  const inbox = useHeldCollection<InboxItem>(SOCIAL_COLLECTIONS.inbox, seed.inbox);
  const workingHours = useHeldCollection<WorkingHours>(SOCIAL_COLLECTIONS.workingHours, seed.workingHours);
  const assets = useHeldCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, creative.assets);
  const rules = useHeldCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules);
  const escalations = useHeldCollection<Escalation>(ESCALATION_QUEUE.escalations, listening.escalations);
  const deliveries = useHeldCollection<AlertDelivery>(ESCALATION_QUEUE.deliveries, listening.alertDeliveries);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  /* SOC-004: the claim check reads the whole library, so another brand's or a paused claim is caught. */
  const claims = useCollection<Claim>(BRAND_COLLECTIONS.claims, market.claims);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  /* SOC-001: who the directory assigns to each account, read by the Accounts tab and the composer. */
  const assignees = useMemo(() => socialAccountAssignees(), []);
  const actor = useMemo<SocialActor>(
    () => ({
      id: me?.id ?? "",
      name: me?.name,
      role,
      brandIds: me?.brandIds ?? [],
      accountIds: [...assignees].filter(([, ids]) => ids.includes(me?.id ?? "")).map(([accountId]) => accountId),
    }),
    [me, role, assignees],
  );
  const agency = useMemo(() => agencyScopeForRole(db, role), [db, role]);

  const scopedAccounts = useMemo(() => accounts.records.filter((a) => matchesScope(a, scope)), [accounts.records, scope]);
  const scopedPosts = useMemo(
    () => postsVisibleTo(posts.records, agency).filter((p) => matchesScope(p, scope)),
    [posts.records, agency, scope],
  );
  const scopedInbox = useMemo(() => inbox.records.filter((i) => matchesScope(i, scope)), [inbox.records, scope]);
  const hours = workingHours.records.find((h) => h.id === WORKING_HOURS_ID) ?? seed.workingHours[0];

  const brandName = useCallback((id: string) => brandLabel(db.brands, id), [db.brands]);
  const personName = useCallback((id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id, [db.stakeholders]);
  const personaName = useCallback((id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id, [db.customerPersonas]);
  const regionName = useCallback((id: string) => db.regions.find((r) => r.id === id)?.name ?? id, [db.regions]);
  const modelOf = useCallback((id: string) => businessModelOf(id, edb), [edb]);
  /* R08: what the crisis freeze rule reads posts against, from the live store. */
  const freeze = useMemo(() => ({ incidents: db.crisisIncidents, campaigns: db.campaigns }), [db.crisisIncidents, db.campaigns]);

  return {
    seed, edb, db, role, scope, me, actor, agency, assignees,
    accounts, posts, inbox, workingHours, assets, rules, claims, escalations, deliveries, notifications,
    scopedAccounts, scopedPosts, scopedInbox, hours,
    scopeLabel: scopeLabel(scope, db),
    brandName, personName, personaName, regionName, modelOf, freeze,
  };
}

export type SocialEnv = ReturnType<typeof useSocialEnv>;
