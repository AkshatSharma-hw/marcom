/** Accounts per brand under shared governance, and community segments per persona. */

import { useMemo } from "react";
import { Users } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CardHeading } from "@/components/platform/CardHeading";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { Card, CardContent } from "@/components/ui/card";
import { fmtShare } from "@/data/enterprise/listening";
import {
  COMMUNITY_MANAGER_ROLES, accountManagers, brandHolders, channelOf, timeOf, workingHoursLabel,
  type CommunitySegment, type SocialAccount,
} from "@/data/enterprise/social";
import type { AppRole } from "@/lib/rbac";
import { fmtCompact, fmtDateShort, plural } from "@/lib/format";
import type { SocialEnv } from "./useSocialEnv";

export function AccountsTab({ env, onOpenCalendar }: { env: SocialEnv; onOpenCalendar: () => void }) {
  const names = (brandId: string, roles: readonly AppRole[]) =>
    brandHolders(env.db.stakeholders, brandId, roles).map((s) => s.name).join(", ");
  const person = (brandId: string, roles: readonly AppRole[]) =>
    names(brandId, roles) || <StatusBadge status="At risk">Vacant</StatusBadge>;
  /* SOC-001: the manager named on an account is the one the directory assigns to it. */
  const managers = (a: SocialAccount) => accountManagers(a, env.db.stakeholders, env.assignees).map((s) => s.name).join(", ");

  const brands = useMemo(() => new Set(env.scopedAccounts.map((a) => a.brandId)), [env.scopedAccounts]);
  const segments = env.seed.segments.filter((s) => brands.has(s.brandId));
  const corporateRules = env.rules.records.filter((r) => r.type === "Prohibited claim" && r.brandId === "").length;
  const channelNames = (s: CommunitySegment) => s.channelIds.map((id) => channelOf(id).short).join(", ");

  const accountColumns: Column<SocialAccount>[] = [
    { key: "brand", label: "Brand", cell: (a) => env.brandName(a.brandId), sort: (a) => env.brandName(a.brandId), csv: (a) => env.brandName(a.brandId) },
    { key: "model", label: "Business model", cell: (a) => env.modelOf(a.brandId), sort: (a) => env.modelOf(a.brandId), csv: (a) => env.modelOf(a.brandId) },
    { key: "channel", label: "Channel", cell: (a) => channelOf(a.channelId).label, sort: (a) => channelOf(a.channelId).label, csv: (a) => channelOf(a.channelId).label },
    { key: "handle", label: "Handle", cell: (a) => a.handle, sort: (a) => a.handle, csv: (a) => a.handle },
    { key: "followers", label: "Followers", cell: (a) => fmtCompact(a.followers), sort: (a) => a.followers, csv: (a) => a.followers, right: true },
    { key: "social", label: "Social media manager", cell: (a) => managers(a) || <StatusBadge status="At risk">Vacant</StatusBadge>, csv: managers },
    { key: "community", label: "Community manager", cell: (a) => person(a.brandId, COMMUNITY_MANAGER_ROLES), csv: (a) => names(a.brandId, COMMUNITY_MANAGER_ROLES) },
    { key: "sync", label: "Simulated sync, UTC", cell: (a) => <span className="whitespace-nowrap">{fmtDateShort(a.lastSyncAt)}, {timeOf(a.lastSyncAt)}</span>, sort: (a) => a.lastSyncAt, csv: (a) => a.lastSyncAt },
  ];

  const segmentColumns: Column<CommunitySegment>[] = [
    { key: "persona", label: "Segment, by persona", cell: (s) => env.personaName(s.personaId), sort: (s) => env.personaName(s.personaId), csv: (s) => env.personaName(s.personaId) },
    { key: "brand", label: "Brand", cell: (s) => env.brandName(s.brandId), sort: (s) => env.brandName(s.brandId), csv: (s) => env.brandName(s.brandId) },
    { key: "channels", label: "Channels", cell: channelNames, csv: channelNames },
    { key: "members", label: "Members", cell: (s) => fmtCompact(s.members), sort: (s) => s.members, csv: (s) => s.members, right: true },
    { key: "active", label: "Active in 30 days", cell: (s) => fmtShare(s.activeShare), sort: (s) => s.activeShare, csv: (s) => fmtShare(s.activeShare), right: true },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading title="Shared governance" className="pb-2" />
        <CardContent>
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            <li>Each brand runs its own accounts. Rights are held per brand, so nobody acts on a brand they do not hold, and a vacant role leaves that work read only.</li>
            <li>{corporateRules} corporate prohibited wording rules bind every account, and each brand can add its own.</li>
            <li>Paid and creator posts carry a disclosure tag, which legal reviews.</li>
            <li>Escalations go to the one corporate communications queue. Working hours: {workingHoursLabel(env.hours)}.</li>
          </ul>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium">Brand accounts</h3>
        <ExternalDataLabel feed="m7.4-account-followers" />
      </div>
      <DataList
        id="social-accounts"
        rows={env.scopedAccounts}
        columns={accountColumns}
        text={(a) => `${a.handle} ${env.brandName(a.brandId)} ${channelOf(a.channelId).label}`}
        statusOf={(a) => channelOf(a.channelId).label}
        statusLabel="channels"
        empty={
          <EmptyState
            icon={Users}
            title="No accounts in this scope"
            hint="This list holds the social accounts each brand runs."
            action={{ label: "Back to the calendar", onClick: onOpenCalendar }}
          />
        }
      />

      <div className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-medium">Community segments</h3>
            <p className="text-xs text-muted-foreground">Defined once per persona and measured separately for each brand.</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ExternalDataLabel feed="m7.4-community-members" />
            <CountChip>{plural(segments.length, "segment")}</CountChip>
          </div>
        </div>
        <DataList
          id="social-segments"
          rows={segments}
          columns={segmentColumns}
          text={(s) => `${env.personaName(s.personaId)} ${env.brandName(s.brandId)}`}
          empty={<p className="text-sm text-muted-foreground">No community segments in this scope.</p>}
        />
      </div>
    </div>
  );
}
